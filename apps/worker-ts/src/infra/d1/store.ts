import { Database, databaseFailure } from "./client";
import { Fault, notFound } from "../../fault";
import type { ConsoleUser, UserRecord } from "../../modules/auth/model";
import { filesRepository } from "./files";
import { instancesRepository } from "./instances";
import { keysRepository } from "./keys";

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
    listUsers() {
      return db.query<ConsoleUser>(
        "SELECT id,username,role FROM console_users WHERE deleted_at IS NULL ORDER BY username,id",
      );
    },
    async findUser(value: string, byName: boolean) {
      const rows = await db.query<UserRecord>(
        `SELECT id,username,role,password_hash FROM console_users WHERE ${byName ? "username" : "id"}=? AND deleted_at IS NULL`,
        value,
      );
      return rows[0];
    },
    async createUser(user: UserRecord) {
      const rows = await db.query<{ id: string }>(
        "INSERT INTO console_users(id,username,role,password_hash) SELECT ?,?,?,? WHERE (SELECT count(*) FROM console_users WHERE deleted_at IS NULL) < 100 ON CONFLICT DO NOTHING RETURNING id",
        user.id,
        user.username,
        user.role,
        user.password_hash,
      );
      if (!rows.length)
        throw new Fault("conflict", "用户名已存在或账号数量已达上限");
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
