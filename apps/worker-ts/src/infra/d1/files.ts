import { Fault, notFound } from "../../fault";
import type { Folder, VaultFile } from "../../modules/file/model";
import type { FileRepository } from "../../modules/file/repo";
import { acceptUpload } from "../../modules/storage/policy";
import { instancesRepository } from "./instances";
import { Database, databaseFailure } from "./client";
type Row = Omit<VaultFile, "locator"> & { locatorJSON: string | null };
const columns = `id,name,content_type AS contentType,size,instance_id AS instanceID,COALESCE('user:' || owner_user_id,owner_key_id,'system') AS ownerID,visibility,state,locator_json AS locatorJSON,last_error AS lastError,folder_id AS folderID,created_at AS createdAt,updated_at AS updatedAt`;
const folderColumns = `id,name,parent_id AS parentID,COALESCE('user:' || owner_user_id,'system') AS ownerID,created_at AS createdAt,updated_at AS updatedAt`;
function decode(r: Row): VaultFile {
  try {
    const { locatorJSON, ...file } = r;
    return {
      ...file,
      locator: locatorJSON === null ? null : JSON.parse(locatorJSON),
    };
  } catch {
    throw databaseFailure();
  }
}
/** 条件 SQL 保证实例能力、状态流转及删除幂等；计数与分页共用事务快照 */
export function filesRepository(db: Database): FileRepository {
  async function find(id: string) {
    const rows = await db.query<Row>(
      `SELECT ${columns} FROM files WHERE id=?`,
      id,
    );
    if (!rows[0]) throw notFound();
    return decode(rows[0]);
  }
  async function transition(
    id: string,
    sql: string,
    params: (string | number | null)[],
    message: string,
  ) {
    const rows = await db.query<Row>(sql, ...params);
    if (rows[0]) return decode(rows[0]);
    await find(id);
    throw new Fault("conflict", message);
  }
  return {
    async createFile(f) {
      const user = f.ownerID.startsWith("user:") ? f.ownerID.slice(5) : null;
      const key = user || f.ownerID === "system" ? null : f.ownerID;
      const rows = await db.query<Row>(
        `INSERT INTO files(id,name,name_search,content_type,size,instance_id,owner_key_id,owner_user_id,owner_kind,visibility,state,folder_id,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM storage_instances WHERE id=? AND enabled=1 AND (? <> 'private' OR (private_supported=1 AND provider <> 'github')) AND (? IS NULL OR EXISTS(SELECT 1 FROM console_users WHERE id=? AND deleted_at IS NULL)) ON CONFLICT(id) DO NOTHING RETURNING ${columns}`,
        f.id,
        f.name,
        f.name.toLowerCase(),
        f.contentType,
        f.size,
        f.instanceID,
        key,
        user,
        key ? "api_key" : "system",
        f.visibility,
        f.state,
        f.folderID,
        f.createdAt,
        f.updatedAt,
        f.instanceID,
        f.visibility,
        user,
        user,
      );
      if (rows.length) return;
      acceptUpload(
        await instancesRepository(db).findInstance(f.instanceID),
        f.visibility,
      );
      throw new Fault("conflict", "文件已存在");
    },
    findFile: find,
    async listFiles(f) {
      const clauses = ["instr(name_search,?) > 0"];
      const params: (string | number | null)[] = [f.q.toLowerCase()];
      for (const [column, value] of [
        ["state", f.state],
        ["visibility", f.visibility],
        ["instance_id", f.instanceID],
        [
          "owner_key_id",
          f.ownerID?.startsWith("user:") ? undefined : f.ownerID,
        ],
        [
          "owner_user_id",
          f.ownerID?.startsWith("user:") ? f.ownerID.slice(5) : undefined,
        ],
      ]) {
        if (value) {
          clauses.push(`${column}=?`);
          params.push(value);
        }
      }
      if (f.folderID === "root") {
        clauses.push("folder_id IS NULL");
      } else if (f.folderID) {
        clauses.push("folder_id=?");
        params.push(f.folderID);
      }
      const where = ` FROM files WHERE ${clauses.join(" AND ")}`;
      const orderBy =
        {
          created_desc: "created_at DESC,id DESC",
          created_asc: "created_at ASC,id ASC",
          name_asc: "name COLLATE NOCASE ASC,id ASC",
          name_desc: "name COLLATE NOCASE DESC,id DESC",
          size_desc: "size DESC,id DESC",
          size_asc: "size ASC,id ASC",
        }[f.sort ?? "created_desc"] ?? "created_at DESC,id DESC";
      const results = await db.batch([
        { sql: `SELECT count(*) AS total${where}`, params },
        {
          sql: `SELECT ${columns}${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
          params: [...params, f.limit, f.offset],
        },
      ]);
      const count = results[0]?.results as { total: number }[];
      const data = results[1]?.results as Row[];
      if (!count[0] || !data) throw databaseFailure();
      return {
        items: data.map(decode),
        total: count[0].total,
        limit: f.limit,
        offset: f.offset,
      };
    },
    async completeFile(id, locator, size) {
      return transition(
        id,
        `UPDATE files SET locator_json=?,size=?,state='ready',last_error='',updated_at=? WHERE id=? AND state='pending' RETURNING ${columns}`,
        [JSON.stringify(locator), size, new Date().toISOString(), id],
        "只有待完成文件可以确认上传",
      );
    },
    async recordFailure(id, code) {
      const rows = await db.query<Row>(
        `UPDATE files SET last_error=?,updated_at=? WHERE id=? RETURNING ${columns}`,
        code,
        new Date().toISOString(),
        id,
      );
      if (!rows.length) throw notFound();
    },
    async beginDelete(id) {
      return transition(
        id,
        `UPDATE files SET state='deleting',updated_at=? WHERE id=? AND state IN ('pending','ready','deleting') RETURNING ${columns}`,
        [new Date().toISOString(), id],
        "当前文件状态不支持删除",
      );
    },
    async removeFile(id) {
      const rows = await db.query<Row>(
        `DELETE FROM files WHERE id=? AND state='deleting' RETURNING ${columns}`,
        id,
      );
      if (rows.length) return;
      try {
        await find(id);
      } catch (error) {
        if (error instanceof Fault && error.code === "not_found") return;
        throw error;
      }
      throw new Fault("conflict", "文件尚未进入删除状态");
    },
    async updateFile(id, patch) {
      const sets = ["updated_at=?"];
      const params: (string | number | null)[] = [new Date().toISOString()];
      if (patch.name !== undefined) {
        sets.push("name=?");
        params.push(patch.name);
      }
      if (patch.setFolder) {
        sets.push("folder_id=?");
        params.push(patch.folderID ?? null);
      }
      if (patch.visibility !== undefined) {
        sets.push("visibility=?");
        params.push(patch.visibility);
      }
      params.push(id);
      const rows = await db.query<Row>(
        `UPDATE files SET ${sets.join(",")} WHERE id=? RETURNING ${columns}`,
        ...params,
      );
      if (!rows[0]) throw notFound();
      return decode(rows[0]);
    },
    async listFolders(parentFilter, ownerID) {
      const clauses = ["1=1"];
      const params: (string | number | null)[] = [];
      if (parentFilter === "root") {
        clauses.push("parent_id IS NULL");
      } else if (parentFilter) {
        clauses.push("parent_id=?");
        params.push(parentFilter);
      }
      if (ownerID) {
        if (ownerID.startsWith("user:")) {
          clauses.push("owner_user_id=?");
          params.push(ownerID.slice(5));
        } else {
          clauses.push("owner_user_id IS NULL");
        }
      }
      return db.query<Folder>(
        `SELECT ${folderColumns} FROM folders WHERE ${clauses.join(" AND ")} ORDER BY lower(name) ASC,id ASC`,
        ...params,
      );
    },
    async findFolder(id) {
      const rows = await db.query<Folder>(
        `SELECT ${folderColumns} FROM folders WHERE id=?`,
        id,
      );
      if (!rows[0]) throw notFound();
      return rows[0];
    },
    async createFolder(folder) {
      const user = folder.ownerID.startsWith("user:")
        ? folder.ownerID.slice(5)
        : null;
      const rows = await db.query<Folder>(
        `INSERT INTO folders(id,name,parent_id,owner_user_id,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING ${folderColumns}`,
        folder.id,
        folder.name,
        folder.parentID,
        user,
        folder.createdAt,
        folder.updatedAt,
      );
      if (!rows.length) throw new Fault("conflict", "同目录下已存在同名文件夹");
    },
    async updateFolder(id, patch) {
      const sets = ["updated_at=?"];
      const params: (string | number | null)[] = [new Date().toISOString()];
      if (patch.name !== undefined) {
        sets.push("name=?");
        params.push(patch.name);
      }
      if (patch.setParent) {
        sets.push("parent_id=?");
        params.push(patch.parentID ?? null);
      }
      params.push(id);
      try {
        const rows = await db.query<Folder>(
          `UPDATE folders SET ${sets.join(",")} WHERE id=? RETURNING ${folderColumns}`,
          ...params,
        );
        if (!rows[0]) throw notFound();
        return rows[0];
      } catch (error) {
        if (
          error instanceof Error &&
          /UNIQUE|constraint/i.test(error.message)
        ) {
          throw new Fault("conflict", "同目录下已存在同名文件夹");
        }
        throw error;
      }
    },
    async deleteFolder(id) {
      const results = await db.batch([
        {
          sql: "SELECT count(*) AS total FROM folders WHERE parent_id=?",
          params: [id],
        },
        {
          sql: "SELECT count(*) AS total FROM files WHERE folder_id=?",
          params: [id],
        },
      ]);
      const sub = results[0]?.results as { total: number }[];
      const files = results[1]?.results as { total: number }[];
      if (!sub[0] || !files[0]) throw databaseFailure();
      if (sub[0].total > 0 || files[0].total > 0) {
        throw new Fault("conflict", "文件夹非空，无法删除");
      }
      const rows = await db.query<Folder>(
        `DELETE FROM folders WHERE id=? RETURNING ${folderColumns}`,
        id,
      );
      if (!rows[0]) throw notFound();
    },
    async listShares(ownerID) {
      const clauses = ["1=1"];
      const params: (string | number | null)[] = [];
      if (ownerID) {
        if (ownerID.startsWith("user:")) {
          clauses.push("owner_user_id=?");
          params.push(ownerID.slice(5));
        } else {
          clauses.push("owner_user_id IS NULL");
        }
      }
      const rows = await db.query<{
        id: string;
        code: string;
        title: string;
        file_ids_json: string;
        owner_id: string;
        allow_video_play: number;
        expires_at: string | null;
        revoked_at: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id,code,title,file_ids_json,COALESCE('user:' || owner_user_id,'system') AS owner_id,allow_video_play,expires_at,revoked_at,created_at,updated_at FROM shares WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC, id DESC`,
        ...params,
      );
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        fileIDs: JSON.parse(r.file_ids_json) as string[],
        ownerID: r.owner_id,
        allowVideoPlay: r.allow_video_play !== 0,
        expiresAt: r.expires_at,
        revokedAt: r.revoked_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    },
    async findShare(id) {
      const rows = await db.query<{
        id: string;
        code: string;
        title: string;
        file_ids_json: string;
        owner_id: string;
        allow_video_play: number;
        expires_at: string | null;
        revoked_at: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id,code,title,file_ids_json,COALESCE('user:' || owner_user_id,'system') AS owner_id,allow_video_play,expires_at,revoked_at,created_at,updated_at FROM shares WHERE id=?`,
        id,
      );
      const r = rows[0];
      if (!r) throw notFound();
      return {
        id: r.id,
        code: r.code,
        title: r.title,
        fileIDs: JSON.parse(r.file_ids_json) as string[],
        ownerID: r.owner_id,
        allowVideoPlay: r.allow_video_play !== 0,
        expiresAt: r.expires_at,
        revokedAt: r.revoked_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    async findShareByCode(code) {
      const rows = await db.query<{
        id: string;
        code: string;
        title: string;
        file_ids_json: string;
        owner_id: string;
        allow_video_play: number;
        expires_at: string | null;
        revoked_at: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id,code,title,file_ids_json,COALESCE('user:' || owner_user_id,'system') AS owner_id,allow_video_play,expires_at,revoked_at,created_at,updated_at FROM shares WHERE code=?`,
        code,
      );
      const r = rows[0];
      if (!r) throw notFound();
      return {
        id: r.id,
        code: r.code,
        title: r.title,
        fileIDs: JSON.parse(r.file_ids_json) as string[],
        ownerID: r.owner_id,
        allowVideoPlay: r.allow_video_play !== 0,
        expiresAt: r.expires_at,
        revokedAt: r.revoked_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    async createShare(share) {
      const ownerUserID = share.ownerID.startsWith("user:")
        ? share.ownerID.slice(5)
        : null;
      await db.query(
        `INSERT INTO shares(id,code,title,file_ids_json,owner_user_id,allow_video_play,expires_at,revoked_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        share.id,
        share.code,
        share.title,
        JSON.stringify(share.fileIDs),
        ownerUserID,
        share.allowVideoPlay ? 1 : 0,
        share.expiresAt,
        share.revokedAt,
        share.createdAt,
        share.updatedAt,
      );
    },
    async updateShare(id, patch) {
      const sets = ["updated_at=?"];
      const params: (string | number | null)[] = [new Date().toISOString()];
      if (patch.title !== undefined) {
        sets.push("title=?");
        params.push(patch.title);
      }
      if (patch.setExpires) {
        sets.push("expires_at=?");
        params.push(patch.expiresAt ?? null);
      }
      if (patch.allowVideoPlay !== undefined) {
        sets.push("allow_video_play=?");
        params.push(patch.allowVideoPlay ? 1 : 0);
      }
      if (patch.revoked !== undefined) {
        sets.push("revoked_at=?");
        params.push(patch.revoked ? new Date().toISOString() : null);
      }
      params.push(id);
      const rows = await db.query<{
        id: string;
        code: string;
        title: string;
        file_ids_json: string;
        owner_id: string;
        allow_video_play: number;
        expires_at: string | null;
        revoked_at: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `UPDATE shares SET ${sets.join(",")} WHERE id=? RETURNING id,code,title,file_ids_json,COALESCE('user:' || owner_user_id,'system') AS owner_id,allow_video_play,expires_at,revoked_at,created_at,updated_at`,
        ...params,
      );
      const r = rows[0];
      if (!r) throw notFound();
      return {
        id: r.id,
        code: r.code,
        title: r.title,
        fileIDs: JSON.parse(r.file_ids_json) as string[],
        ownerID: r.owner_id,
        allowVideoPlay: r.allow_video_play !== 0,
        expiresAt: r.expires_at,
        revokedAt: r.revoked_at,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    async deleteShare(id) {
      const rows = await db.query<{ id: string }>(
        `DELETE FROM shares WHERE id=? RETURNING id`,
        id,
      );
      if (!rows[0]) throw notFound();
    },
  };
}
