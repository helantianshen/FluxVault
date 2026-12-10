import { Fault, notFound } from "../../fault";
import { ALL_USER_SCOPES, type UserRecord, type Users } from "./model";

export function memoryUsers(): Users {
  const users = new Map<string, UserRecord>();
  const toDTO = (u: UserRecord) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    scopes: u.scopes ?? [...ALL_USER_SCOPES],
    allowed_instances: u.allowed_instances ?? null,
    instance_scopes: u.instance_scopes ?? null,
    disabled: Boolean(u.disabled),
  });
  return {
    async listUsers() {
      return [...users.values()]
        .map(toDTO)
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
      users.set(user.id, {
        ...user,
        scopes: user.scopes ?? [...ALL_USER_SCOPES],
        allowed_instances: user.allowed_instances ?? null,
        instance_scopes: user.instance_scopes ?? null,
        disabled: Boolean(user.disabled),
      });
    },
    async updateUser(id, patch) {
      const existing = users.get(id);
      if (!existing) throw notFound();
      const updated: UserRecord = {
        ...existing,
        ...(patch.password_hash !== undefined
          ? { password_hash: patch.password_hash }
          : {}),
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        ...(patch.scopes !== undefined ? { scopes: patch.scopes } : {}),
        ...(patch.allowed_instances !== undefined
          ? { allowed_instances: patch.allowed_instances }
          : {}),
        ...(patch.instance_scopes !== undefined
          ? { instance_scopes: patch.instance_scopes }
          : {}),
        ...(patch.disabled !== undefined ? { disabled: patch.disabled } : {}),
      };
      users.set(id, updated);
      return toDTO(updated);
    },
    async deleteUser(id) {
      if (!users.delete(id)) throw notFound();
    },
  };
}
