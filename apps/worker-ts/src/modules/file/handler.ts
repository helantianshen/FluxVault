import type { ImagePreviewer } from "./model";
import type { Files } from "./service";
import { Hono, type MiddlewareHandler } from "hono";
import type { HTTPEnv } from "../../httpx/types";
import { fileDTO, folderDTO, shareDTO } from "./dto";
import { json, query } from "../../httpx/validation";
import {
  createFolderSchema,
  createShareSchema,
  downloadQuery,
  fileFilterSchema,
  folderFilterSchema,
  moveFileSchema,
  updateFolderSchema,
  updateShareSchema,
  uploadQuery,
} from "./schema";
import { Fault } from "../../fault";
/** 注册文件生命周期接口，由调用方指定必需和可选的认证链 */
export function fileRoutes(
  files: Files,
  required: MiddlewareHandler<HTTPEnv>,
  optional: MiddlewareHandler<HTTPEnv>,
  publicCache = false,
  preview?: ImagePreviewer,
  publicOrigin?: string,
) {
  const app = new Hono<HTTPEnv>();
  const resized = new Map<
    string,
    { image: Awaited<ReturnType<ImagePreviewer>>; expires: number }
  >();
  let resizedBytes = 0;
  app.get("/files/:id/content", optional, async (c) => {
    const { mode } = query(c, downloadQuery);
    const { file, readBody } = await files.download(
      c.get("principal"),
      c.req.param("id"),
      mode,
    );
    // 每次先验证元数据，已删除或不可读的文件不能通过缓存继续访问
    const cache =
      publicCache &&
      file.visibility === "public" &&
      typeof caches !== "undefined"
        ? caches.default
        : undefined;
    const key = new URL(c.req.url);
    key.search = "";
    key.searchParams.set("version", file.updatedAt);
    const cached = await cache?.match(key.toString()).catch(() => undefined);
    const response = new Response(cached ? cached.body : await readBody(), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(file.name).replaceAll("'", "%27")}`,
        "Content-Security-Policy": "sandbox",
        "Cache-Control": "no-store",
      },
    });
    if (cache && !cached) {
      // 仅内部正文副本缓存一小时，对客户端仍禁止缓存以保留删除检查
      const stored = response.clone();
      stored.headers.set("Cache-Control", "public, max-age=3600");
      c.executionCtx.waitUntil(
        cache.put(key.toString(), stored).catch(() => {}),
      );
    }
    return response;
  });
  app.get("/files/:id/preview/:variant?", optional, async (c) => {
    const variant = c.req.param("variant");
    const edge = variant === "thumbnail" ? 160 : variant === "detail" ? 960 : 0;
    if (variant && !edge) throw new Fault("invalid_request", "无效的预览尺寸");
    const { file, readBody } = await files.download(
      c.get("principal"),
      c.req.param("id"),
      "proxy",
    );
    if (!preview)
      throw new Fault("preview_unavailable", "当前后端不支持图片预览");
    const cache = typeof caches !== "undefined" ? caches.default : undefined;
    const etag = `"${file.id}-${file.updatedAt}-${variant ?? "original"}"`;
    const cacheControl =
      publicCache && file.visibility === "public"
        ? "public, max-age=3600, must-revalidate"
        : "private, max-age=3600, must-revalidate";
    const ifNoneMatch = c.req.header("If-None-Match")?.trim();
    if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === `W/${etag}`)) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": cacheControl,
        },
      });
    }
    const reqUrl = new URL(c.req.url);
    const cacheKeyUrl = `https://${reqUrl.host}/__fv_preview_cache/${encodeURIComponent(file.id)}/${variant ?? "original"}?v=${encodeURIComponent(file.updatedAt)}`;
    const cached = await cache?.match(cacheKeyUrl).catch(() => undefined);
    let response: Response;
    if (cached) {
      response = new Response(cached.body, cached);
      response.headers.set("ETag", etag);
      response.headers.set("Cache-Control", cacheControl);
    } else {
      // 缩图缓存仍在身份、权限和文件状态检查之后，仅留在当前 isolate。
      const resizeKey = `${file.id}:${file.updatedAt}:${variant}`;
      let saved = edge ? resized.get(resizeKey) : undefined;
      if (saved && saved.expires <= Date.now()) {
        resized.delete(resizeKey);
        resizedBytes -= saved.image.bytes.byteLength;
        saved = undefined;
      }
      const image = saved?.image ?? (await preview(await readBody(), edge));
      if (
        edge &&
        !saved &&
        !resized.has(resizeKey) &&
        image.bytes.byteLength <= 8 << 20
      ) {
        while (
          resized.size >= 128 ||
          resizedBytes + image.bytes.byteLength > 8 << 20
        ) {
          const oldest = resized.keys().next().value!;
          resizedBytes -= resized.get(oldest)!.image.bytes.byteLength;
          resized.delete(oldest);
        }
        resized.set(resizeKey, { image, expires: Date.now() + 3600_000 });
        resizedBytes += image.bytes.byteLength;
      }
      response = new Response(new Uint8Array(image.bytes), {
        headers: {
          "Content-Type": image.type,
          "Content-Disposition": "inline",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "cross-origin",
          ETag: etag,
          "Cache-Control": cacheControl,
        },
      });
      if (cache) {
        const stored = response.clone();
        stored.headers.set("Cache-Control", "public, max-age=3600");
        c.executionCtx.waitUntil(
          cache.put(cacheKeyUrl, stored).catch(() => {}),
        );
      }
    }
    return response;
  });
  app.get("/files", required, async (c) => {
    const f = query(c, fileFilterSchema);
    const page = await files.list(c.get("principal"), {
      q: f.q,
      state: f.state,
      visibility: f.visibility,
      instanceID: f.instance_id,
      folderID: f.folder_id,
      sort: f.sort,
      limit: f.limit,
      offset: f.offset,
    });
    return c.json({ ...page, items: page.items.map(fileDTO) });
  });
  app.post("/files", required, async (c) => {
    const input = query(c, uploadQuery);
    const contentType = c.req
      .header("Content-Type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase();
    if (
      !contentType ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(contentType)
    )
      throw new Fault("invalid_request", "必须提供有效 Content-Type");
    const body =
      c.req.raw.body ??
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.close();
        },
      });
    const file = await files.upload(c.get("principal"), {
      name: input.name,
      instanceID: input.instance_id,
      visibility: input.visibility,
      contentType,
      baseURL: publicOrigin || new URL(c.req.url).origin,
      folderID:
        input.folder_id && input.folder_id !== "root" ? input.folder_id : null,
      body,
    });
    return c.json(fileDTO(file), 201);
  });
  app.get("/files/:id", required, async (c) =>
    c.json(fileDTO(await files.get(c.get("principal"), c.req.param("id")))),
  );
  app.delete("/files/:id", required, async (c) => {
    await files.delete(c.get("principal"), c.req.param("id"));
    return c.body(null, 204);
  });
  app.patch("/files/:id", required, async (c) => {
    const body = await json(c, moveFileSchema);
    const updated = await files.updateFile(
      c.get("principal"),
      c.req.param("id"),
      {
        name: body.name,
        setFolder: "folder_id" in body,
        folderID: body.folder_id ?? null,
        visibility: body.visibility,
      },
    );
    return c.json(fileDTO(updated));
  });
  app.get("/folders", required, async (c) => {
    const { parent_id } = query(c, folderFilterSchema);
    const items = await files.listFolders(c.get("principal"), parent_id ?? "");
    return c.json({ items: items.map(folderDTO) });
  });
  app.post("/folders", required, async (c) => {
    const body = await json(c, createFolderSchema);
    const folder = await files.createFolder(
      c.get("principal"),
      body.name,
      body.parent_id ?? null,
    );
    return c.json(folderDTO(folder), 201);
  });
  app.patch("/folders/:id", required, async (c) => {
    const body = await json(c, updateFolderSchema);
    const folder = await files.updateFolder(
      c.get("principal"),
      c.req.param("id"),
      {
        name: body.name,
        setParent: "parent_id" in body,
        parentID: body.parent_id ?? null,
      },
    );
    return c.json(folderDTO(folder));
  });
  app.delete("/folders/:id", required, async (c) => {
    await files.deleteFolder(c.get("principal"), c.req.param("id"));
    return c.body(null, 204);
  });
  app.get("/shares", required, async (c) => {
    const items = await files.listShares(c.get("principal"));
    return c.json({ items: items.map(shareDTO) });
  });
  app.post("/shares", required, async (c) => {
    const body = await json(c, createShareSchema);
    const share = await files.createShare(c.get("principal"), {
      title: body.title,
      fileIDs: body.file_ids,
      expiresAt: body.expires_at ?? null,
      allowVideoPlay: body.allow_video_play,
    });
    return c.json(shareDTO(share), 201);
  });
  app.patch("/shares/:id", required, async (c) => {
    const body = await json(c, updateShareSchema);
    const share = await files.updateShare(
      c.get("principal"),
      c.req.param("id"),
      {
        title: body.title,
        setExpires: "expires_at" in body,
        expiresAt: body.expires_at ?? null,
        allowVideoPlay: body.allow_video_play,
        revoked: body.revoked,
      },
    );
    return c.json(shareDTO(share));
  });
  app.delete("/shares/:id", required, async (c) => {
    await files.deleteShare(c.get("principal"), c.req.param("id"));
    return c.body(null, 204);
  });
  return app;
}
