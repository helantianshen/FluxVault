import { Database, databaseFailure } from "./client";
import { Fault, notFound } from "../../fault";
import {
  ALL_USER_SCOPES,
  type ConsoleUser,
  type UserPatch,
  type UserRecord,
} from "../../modules/auth/model";
import type { UserScope } from "../../modules/identity/model";
import { filesRepository } from "./files";
import { instancesRepository } from "./instances";
import { keysRepository } from "./keys";

interface UserRow {
  id: string;
  username: string;
  role: "admin" | "member";
  scopes_json?: string | null;
  allowed_instances_json?: string | null;
  instance_scopes_json?: string | null;
  disabled?: number | null;
  password_hash?: string;
}

function decodeUser(row: UserRow): ConsoleUser {
  let scopes: UserScope[] = [...ALL_USER_SCOPES];
  if (row.scopes_json) {
    try {
      const parsed = JSON.parse(row.scopes_json);
      if (Array.isArray(parsed)) scopes = parsed as UserScope[];
    } catch {
      /* fallback to default */
    }
  }
  let allowed: string[] | null = null;
  if (row.allowed_instances_json) {
    try {
      const parsed = JSON.parse(row.allowed_instances_json);
      if (Array.isArray(parsed)) allowed = parsed as string[];
    } catch {
      /* fallback to null */
    }
  }
  let instanceScopes: Record<string, UserScope[]> | null = null;
  if (row.instance_scopes_json) {
    try {
      const parsed = JSON.parse(row.instance_scopes_json);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        instanceScopes = parsed as Record<string, UserScope[]>;
      }
    } catch {
      /* fallback to null */
    }
  }
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    scopes,
    allowed_instances: allowed,
    instance_scopes: instanceScopes,
    disabled: Boolean(row.disabled),
  };
}

export interface Administrator {
  username: string;
  password_hash: string;
}

/** 三个业务仓储共享同一个 D1 绑定；不创建演示数据 */
export function createD1Store(binding: D1Database) {
  const db = new Database(binding);
  return {
    ...filesRepository(db),
    ...instancesRepository(db),
    ...keysRepository(db),
    async listUsers() {
      const rows = await db.query<UserRow>(
        "SELECT id,username,role,scopes_json,allowed_instances_json,instance_scopes_json,disabled FROM console_users WHERE deleted_at IS NULL ORDER BY username,id",
      );
      return rows.map(decodeUser);
    },
    async findUser(value: string, byName: boolean) {
      const rows = await db.query<UserRow & { password_hash: string }>(
        `SELECT id,username,role,password_hash,scopes_json,allowed_instances_json,instance_scopes_json,disabled FROM console_users WHERE ${byName ? "username" : "id"}=? AND deleted_at IS NULL`,
        value,
      );
      if (!rows[0]) return undefined;
      return {
        ...decodeUser(rows[0]),
        password_hash: rows[0].password_hash,
      } satisfies UserRecord;
    },
    async createUser(user: UserRecord) {
      const rows = await db.query<{ id: string }>(
        "INSERT INTO console_users(id,username,role,password_hash,scopes_json,allowed_instances_json,instance_scopes_json,disabled) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM console_users WHERE deleted_at IS NULL) < 100 ON CONFLICT DO NOTHING RETURNING id",
        user.id,
        user.username,
        user.role,
        user.password_hash,
        JSON.stringify(user.scopes ?? ALL_USER_SCOPES),
        user.allowed_instances ? JSON.stringify(user.allowed_instances) : null,
        user.instance_scopes ? JSON.stringify(user.instance_scopes) : null,
        user.disabled ? 1 : 0,
      );
      if (!rows.length)
        throw new Fault("conflict", "用户名已存在或账号数量已达上限");
    },
    async updateUser(
      id: string,
      patch: Omit<UserPatch, "password"> & { password_hash?: string },
    ) {
      const sets: string[] = [];
      const params: Array<string | number | null> = [];
      if (patch.password_hash !== undefined) {
        sets.push("password_hash=?");
        params.push(patch.password_hash);
      }
      if (patch.role !== undefined) {
        sets.push("role=?");
        params.push(patch.role);
      }
      if (patch.scopes !== undefined) {
        sets.push("scopes_json=?");
        params.push(JSON.stringify(patch.scopes));
      }
      if (patch.allowed_instances !== undefined) {
        sets.push("allowed_instances_json=?");
        params.push(
          patch.allowed_instances
            ? JSON.stringify(patch.allowed_instances)
            : null,
        );
      }
      if (patch.instance_scopes !== undefined) {
        sets.push("instance_scopes_json=?");
        params.push(
          patch.instance_scopes ? JSON.stringify(patch.instance_scopes) : null,
        );
      }
      if (patch.disabled !== undefined) {
        sets.push("disabled=?");
        params.push(patch.disabled ? 1 : 0);
      }
      if (!sets.length) throw new Fault("invalid_request", "缺少更新字段");
      params.push(id);
      const rows = await db.query<UserRow>(
        `UPDATE console_users SET ${sets.join(",")} WHERE id=? AND deleted_at IS NULL RETURNING id,username,role,scopes_json,allowed_instances_json,instance_scopes_json,disabled`,
        ...params,
      );
      if (!rows[0]) throw notFound();
      return decodeUser(rows[0]);
    },
    async deleteUser(id: string) {
      const rows = await db.query<{ id: string }>(
        "UPDATE console_users SET deleted_at=?,password_hash='' WHERE id=? AND deleted_at IS NULL RETURNING id",
        new Date().toISOString(),
        id,
      );
      if (!rows.length) throw notFound();
    },
    async findAdministrator(): Promise<Administrator> {
      const unfilled = await db.query<{ id: string }>(
        "SELECT id FROM files WHERE name_search = '' LIMIT 1",
      );
      if (unfilled.length) throw databaseFailure();
      await db.query("SELECT id FROM console_users LIMIT 0");
      const rows = await db.query<Administrator>(
        "SELECT username,password_hash FROM administrators WHERE id=1",
      );
      if (!rows[0]) throw notFound();
      return rows[0];
    },
    /** 初始化竞争时保留先成功的记录，环境密码不覆盖已保存摘要 */
    async initializeAdministrator(username: string, passwordHash: string) {
      await db.query(
        "INSERT INTO administrators(id,username,password_hash,created_at) VALUES(1,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id",
        username,
        passwordHash,
        new Date().toISOString(),
      );
      return this.findAdministrator();
    },
    async resetAdministrator(username: string, passwordHash: string) {
      const rows = await db.query<Administrator>(
        "UPDATE administrators SET username=?,password_hash=? WHERE id=1 RETURNING username,password_hash",
        username,
        passwordHash,
      );
      if (rows[0]) return rows[0];
      return this.initializeAdministrator(username, passwordHash);
    },
  };
}
