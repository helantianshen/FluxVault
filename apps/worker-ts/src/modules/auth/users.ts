import { Fault, notFound } from "../../fault";
import type { UserRecord, Users } from "./model";

export function memoryUsers(): Users {
  const users = new Map<string, UserRecord>();
  return {
    async listUsers() {
      return [...users.values()]
        .map(({ id, username, role }) => ({ id, username, role }))
        .sort((a, b) => a.username.localeCompare(b.username));
    },
    async findUser(value, byName) {
      return byName
        ? [...users.values()].find((user) => user.username === value)
        : users.get(value);
    },
    async createUser(user) {
      if (
        users.size >= 100 ||
        [...users.values()].some((u) => u.username === user.username)
      )
        throw new Fault("conflict", "用户名已存在或账号数量已达上限");
      users.set(user.id, user);
    },
    async deleteUser(id) {
      if (!users.delete(id)) throw notFound();
    },
  };
}
