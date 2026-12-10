import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { HTTPEnv } from "../httpx/types";
import { json } from "../httpx/validation";
import { Fault, notFound } from "../fault";
import { canAccessInstance, hasScope } from "../modules/identity/policy";
import { validateName } from "../modules/file/policy";
import { fileDTO } from "../modules/file/dto";
import type { Files } from "../modules/file/service";
import type { Instances } from "../modules/storage/service";
import type { ProviderObjects } from "../infra/providers/store";
import { readUpload } from "../infra/providers/stream";

export const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MiB default per chunk

const initUploadSchema = z.strictObject({
  instance_id: z.string().uuid(),
  file_name: z.string().min(1).max(255),
  content_type: z.string().min(1).default("application/octet-stream"),
  total_size: z.number().int().nonnegative(),
  total_chunks: z.number().int().min(1).max(10000),
  chunk_size: z.number().int().positive().optional(),
  visibility: z.enum(["public", "private"]).default("private"),
  folder_id: z.string().nullable().optional(),
});

const urlUploadSchema = z.strictObject({
  url: z
    .string()
    .trim()
    .url()
    .refine((raw) => ["http:", "https:"].includes(new URL(raw).protocol)),
  instance_id: z.string().uuid(),
  file_name: z.string().max(255).optional(),
  visibility: z.enum(["public", "private"]).default("private"),
  folder_id: z.string().nullable().optional(),
});

function filenameFromDisposition(header: string | null): string {
  if (!header) return "";
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (utf8) {
    try {
      return decodeURIComponent(utf8.trim());
    } catch {
      /* ignore malformed encoding */
    }
  }
  const quoted = /filename="([^"]+)"/i.exec(header)?.[1];
  if (quoted) return quoted.trim();
  const bare = /filename=([^;]+)/i.exec(header)?.[1];
  return bare ? bare.trim() : "";
}

interface UploadSession {
  id: string;
  instanceId: string;
  fileName: string;
  contentType: string;
  visibility: "public" | "private";
  folderId: string | null;
  ownerUserId: string | null;
  totalSize: number;
  totalChunks: number;
  createdAt: string;
}

interface UploadChunkRow {
  chunk_index: number;
  remote_key: string;
  size: number;
}

interface SessionRow {
  id: string;
  instance_id: string;
  file_name: string;
  content_type: string;
  visibility: "public" | "private";
  folder_id: string | null;
  owner_user_id: string | null;
  total_size: number;
  total_chunks: number;
  created_at: string;
}

export function uploadRoutes(
  files: Files,
  instances: Instances,
  objects: ProviderObjects | undefined,
  db: D1Database | undefined,
  auth: MiddlewareHandler<HTTPEnv>,
) {
  const app = new Hono<HTTPEnv>();
  const memSessions = new Map<
    string,
    {
      session: UploadSession;
      chunks: Map<number, { key: string; size: number }>;
    }
  >();

  async function saveSession(s: UploadSession) {
    if (db) {
      await db
        .prepare(
          `INSERT INTO upload_sessions
           (id, instance_id, file_name, content_type, visibility, folder_id, owner_user_id, total_size, total_chunks, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          s.id,
          s.instanceId,
          s.fileName,
          s.contentType,
          s.visibility,
          s.folderId,
          s.ownerUserId,
          s.totalSize,
          s.totalChunks,
          s.createdAt,
        )
        .run();
      return;
    }
    memSessions.set(s.id, { session: s, chunks: new Map() });
  }

  async function getSession(id: string): Promise<UploadSession | null> {
    if (db) {
      const row = await db
        .prepare("SELECT * FROM upload_sessions WHERE id = ?")
        .bind(id)
        .first<SessionRow>();
      if (!row) return null;
      return {
        id: row.id,
        instanceId: row.instance_id,
        fileName: row.file_name,
        contentType: row.content_type,
        visibility: row.visibility,
        folderId: row.folder_id,
        ownerUserId: row.owner_user_id,
        totalSize: row.total_size,
        totalChunks: row.total_chunks,
        createdAt: row.created_at,
      };
    }
    return memSessions.get(id)?.session ?? null;
  }

  async function saveChunk(
    uploadId: string,
    index: number,
    remoteKey: string,
    size: number,
  ) {
    if (db) {
      await db
        .prepare(
          `INSERT INTO upload_chunks (upload_id, chunk_index, remote_key, size)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(upload_id, chunk_index) DO UPDATE SET remote_key = excluded.remote_key, size = excluded.size`,
        )
        .bind(uploadId, index, remoteKey, size)
        .run();
      return;
    }
    memSessions.get(uploadId)?.chunks.set(index, { key: remoteKey, size });
  }

  async function listChunks(uploadId: string): Promise<UploadChunkRow[]> {
    if (db) {
      const res = await db
        .prepare(
          "SELECT chunk_index, remote_key, size FROM upload_chunks WHERE upload_id = ? ORDER BY chunk_index ASC",
        )
        .bind(uploadId)
        .all<UploadChunkRow>();
      return res.results ?? [];
    }
    const entry = memSessions.get(uploadId);
    if (!entry) return [];
    return Array.from(entry.chunks.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([chunk_index, c]) => ({
        chunk_index,
        remote_key: c.key,
        size: c.size,
      }));
  }

  async function deleteSession(uploadId: string) {
    if (db) {
      await db
        .prepare("DELETE FROM upload_sessions WHERE id = ?")
        .bind(uploadId)
        .run();
      return;
    }
    memSessions.delete(uploadId);
  }

  app.post("/init", auth, async (c) => {
    if (!objects) {
      throw new Fault("storage_failure", "当前运行模式不支持分片上传");
    }
    const p = c.get("principal");
    if (!hasScope(p, "upload"))
      throw new Fault("forbidden", "需要 upload 权限");
    const body = await json(c, initUploadSchema);
    if (!canAccessInstance(p, body.instance_id))
      throw new Fault("forbidden", "无权使用该存储实例");
    validateName(body.file_name);
    await instances.getForUpload(body.instance_id, body.visibility);
    const folderId =
      body.folder_id && body.folder_id !== "root" ? body.folder_id : null;
    if (folderId) {
      await files.getFolder(p, folderId);
    }
    const session: UploadSession = {
      id: crypto.randomUUID(),
      instanceId: body.instance_id,
      fileName: body.file_name,
      contentType: body.content_type,
      visibility: body.visibility,
      folderId,
      ownerUserId: p.admin ? null : p.userID || null,
      totalSize: body.total_size,
      totalChunks: body.total_chunks,
      createdAt: new Date().toISOString(),
    };
    const chunkSize = body.chunk_size ?? CHUNK_SIZE;
    await saveSession(session);
    return c.json({ upload_id: session.id, chunk_size: chunkSize }, 201);
  });

  app.put("/:id/chunks/:index", auth, async (c) => {
    if (!objects) {
      throw new Fault("storage_failure", "当前运行模式不支持分片上传");
    }
    const p = c.get("principal");
    if (!hasScope(p, "upload"))
      throw new Fault("forbidden", "需要 upload 权限");
    const session = await getSession(c.req.param("id"));
    if (!session) throw notFound();
    if (!p.admin && session.ownerUserId !== (p.userID || null)) {
      throw notFound();
    }
    const index = Number(c.req.param("index"));
    if (!Number.isInteger(index) || index < 0 || index >= session.totalChunks) {
      throw new Fault("invalid_request", "无效的分片索引");
    }
    const instance = await instances.getForUpload(
      session.instanceId,
      session.visibility,
    );
    const bodyStream = c.req.raw.body;
    if (!bodyStream) throw new Fault("invalid_request", "缺少分片数据");
    const bytes = await readUpload(bodyStream, Number.MAX_SAFE_INTEGER);
    const uploaded = await objects.uploadPart(
      instance,
      `${session.id}-p${index}`,
      bytes,
      {
        name: `${session.fileName}.part${index + 1}`,
        shareURL: `/api/v1/files/${session.id}/content`,
        createdAt: session.createdAt,
      },
    );
    await saveChunk(session.id, index, uploaded.key, uploaded.size);
    return c.json({ index, size: uploaded.size });
  });

  app.post("/:id/complete", auth, async (c) => {
    if (!objects) {
      throw new Fault("storage_failure", "当前运行模式不支持分片上传");
    }
    const p = c.get("principal");
    if (!hasScope(p, "upload"))
      throw new Fault("forbidden", "需要 upload 权限");
    const session = await getSession(c.req.param("id"));
    if (!session) throw notFound();
    if (!p.admin && session.ownerUserId !== (p.userID || null)) {
      throw notFound();
    }
    const chunks = await listChunks(session.id);
    if (chunks.length !== session.totalChunks) {
      throw new Fault("invalid_request", "分片尚未全部上传完成");
    }
    for (let i = 0; i < session.totalChunks; i++) {
      if (chunks[i]?.chunk_index !== i) {
        throw new Fault("invalid_request", `缺少第 ${i + 1} 个分片`);
      }
    }
    const instance = await instances.getForUpload(
      session.instanceId,
      session.visibility,
    );
    const parts = chunks.map((ch) => ({ key: ch.remote_key, size: ch.size }));
    const totalActual = parts.reduce((acc, item) => acc + item.size, 0);
    const locator = await objects.buildMultiPartLocator(instance, parts);
    const file = await files.registerReadyFile(p, {
      id: session.id,
      name: session.fileName,
      contentType: session.contentType,
      instanceID: session.instanceId,
      visibility: session.visibility,
      folderID: session.folderId,
      locator,
      size: totalActual,
    });
    await deleteSession(session.id);
    return c.json(fileDTO(file), 201);
  });

  app.delete("/:id", auth, async (c) => {
    const p = c.get("principal");
    const session = await getSession(c.req.param("id"));
    if (!session) return c.body(null, 204);
    if (!p.admin && session.ownerUserId !== (p.userID || null)) {
      throw notFound();
    }
    if (objects) {
      const chunks = await listChunks(session.id);
      if (chunks.length > 0) {
        const instance = await instances
          .get(session.instanceId)
          .catch(() => null);
        if (instance) {
          await objects.deleteRawKeys(
            instance,
            chunks.map((ch) => ch.remote_key),
          );
        }
      }
    }
    await deleteSession(session.id);
    return c.body(null, 204);
  });

  app.post("/url", auth, async (c) => {
    const p = c.get("principal");
    if (!hasScope(p, "upload"))
      throw new Fault("forbidden", "需要 upload 权限");
    const body = await json(c, urlUploadSchema);
    const parsedUrl = new URL(body.url);
    const res = await fetch(parsedUrl.toString(), { redirect: "follow" }).catch(
      () => null,
    );
    if (!res) {
      throw new Fault("storage_failure", "远程文件拉取失败");
    }
    if (!res.ok || !res.body) {
      throw new Fault("storage_failure", `远程服务器返回 HTTP ${res.status}`);
    }
    let name = body.file_name?.trim() ?? "";
    if (!name) {
      name = filenameFromDisposition(res.headers.get("content-disposition"));
    }
    if (!name) {
      const seg = parsedUrl.pathname.split("/").filter(Boolean).pop() ?? "";
      if (seg) {
        try {
          name = decodeURIComponent(seg);
        } catch {
          name = seg;
        }
      }
    }
    if (!name) name = "remote-file";
    const contentType =
      res.headers.get("content-type")?.split(";")[0]?.trim() ||
      "application/octet-stream";
    const folderID =
      body.folder_id && body.folder_id !== "root" ? body.folder_id : null;
    const file = await files.upload(p, {
      name,
      contentType,
      instanceID: body.instance_id,
      visibility: body.visibility,
      folderID,
      body: res.body,
      baseURL: new URL(c.req.url).origin,
    });
    return c.json(fileDTO(file), 201);
  });

  return app;
}
