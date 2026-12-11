import { Fault, notFound } from "../../fault";
import type { FileFilter, Folder, VaultFile } from "../../modules/file/model";
import type { Locator } from "../../modules/storage/model";
import { acceptUpload } from "../../modules/storage/policy";
import type { FileRepository } from "../../modules/file/repo";
import type { MemoryState } from "./model";
export function filesRepository(state: MemoryState): FileRepository {
  return {
    async createFile(file: VaultFile) {
      const instance = state.instances.get(file.instanceID);
      if (!instance) throw notFound();
      acceptUpload(instance, file.visibility);
      if (state.files.has(file.id)) throw new Fault("conflict", "文件已存在");
      state.files.set(file.id, structuredClone(file));
    },
    async findFile(id: string) {
      const file = state.files.get(id);
      if (!file) throw notFound();
      return structuredClone(file);
    },
    async listFiles(f: FileFilter) {
      const items = [...state.files.values()]
        .filter(
          (file) =>
            (!f.ownerID || file.ownerID === f.ownerID) &&
            (!f.state || file.state === f.state) &&
            (!f.visibility || file.visibility === f.visibility) &&
            (!f.instanceID || file.instanceID === f.instanceID) &&
            (f.folderID === "root"
              ? file.folderID === null
              : !f.folderID || file.folderID === f.folderID) &&
            file.name.toLowerCase().includes(f.q.toLowerCase()),
        )
        .sort((a, b) => {
          switch (f.sort) {
            case "created_asc":
              return (
                a.createdAt.localeCompare(b.createdAt) ||
                a.id.localeCompare(b.id)
              );
            case "name_asc":
              return (
                a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
                a.id.localeCompare(b.id)
              );
            case "name_desc":
              return (
                b.name.toLowerCase().localeCompare(a.name.toLowerCase()) ||
                b.id.localeCompare(a.id)
              );
            case "size_desc":
              return b.size - a.size || b.id.localeCompare(a.id);
            case "size_asc":
              return a.size - b.size || a.id.localeCompare(b.id);
            default:
              return (
                b.createdAt.localeCompare(a.createdAt) ||
                b.id.localeCompare(a.id)
              );
          }
        });
      return {
        items: structuredClone(items.slice(f.offset, f.offset + f.limit)),
        total: items.length,
        limit: f.limit,
        offset: f.offset,
      };
    },
    async completeFile(id: string, locator: Locator, size: number) {
      const f = state.files.get(id);
      if (!f) throw notFound();
      if (f.state !== "pending")
        throw new Fault("conflict", "只有待完成文件可以确认上传");
      Object.assign(f, {
        locator,
        size,
        state: "ready",
        lastError: "",
        updatedAt: new Date().toISOString(),
      });
      return structuredClone(f);
    },
    async recordFailure(id: string, code: string) {
      const f = state.files.get(id);
      if (!f) throw notFound();
      f.lastError = code;
      f.updatedAt = new Date().toISOString();
    },
    async beginDelete(id: string) {
      const f = state.files.get(id);
      if (!f) throw notFound();
      f.state = "deleting";
      f.updatedAt = new Date().toISOString();
      return structuredClone(f);
    },
    async removeFile(id: string) {
      const f = state.files.get(id);
      if (!f) return;
      if (f.state !== "deleting")
        throw new Fault("conflict", "文件尚未进入删除状态");
      state.files.delete(id);
    },
    async updateFile(id: string, patch) {
      const f = state.files.get(id);
      if (!f) throw notFound();
      if (patch.name !== undefined) {
        f.name = patch.name;
      }
      if (patch.setFolder) {
        if (patch.folderID && !state.folders.has(patch.folderID))
          throw notFound();
        f.folderID = patch.folderID ?? null;
      }
      if (patch.visibility !== undefined) {
        f.visibility = patch.visibility;
      }
      f.updatedAt = new Date().toISOString();
      return structuredClone(f);
    },
    async listFolders(parentFilter: string, ownerID?: string) {
      return [...state.folders.values()]
        .filter((folder) => {
          if (ownerID && folder.ownerID !== ownerID) return false;
          if (parentFilter === "root") return folder.parentID === null;
          if (parentFilter) return folder.parentID === parentFilter;
          return true;
        })
        .sort(
          (a, b) =>
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
            a.id.localeCompare(b.id),
        )
        .map((item) => structuredClone(item));
    },
    async findFolder(id: string) {
      const folder = state.folders.get(id);
      if (!folder) throw notFound();
      return structuredClone(folder);
    },
    async createFolder(folder: Folder) {
      for (const existing of state.folders.values()) {
        if (
          existing.parentID === folder.parentID &&
          existing.name === folder.name
        ) {
          throw new Fault("conflict", "同目录下已存在同名文件夹");
        }
      }
      state.folders.set(folder.id, structuredClone(folder));
    },
    async updateFolder(id: string, patch) {
      const folder = state.folders.get(id);
      if (!folder) throw notFound();
      const nextName = patch.name ?? folder.name;
      const nextParent = patch.setParent
        ? (patch.parentID ?? null)
        : folder.parentID;
      for (const existing of state.folders.values()) {
        if (existing.id === id) continue;
        if (existing.parentID === nextParent && existing.name === nextName) {
          throw new Fault("conflict", "同目录下已存在同名文件夹");
        }
      }
      folder.name = nextName;
      folder.parentID = nextParent;
      folder.updatedAt = new Date().toISOString();
      return structuredClone(folder);
    },
    async deleteFolder(id: string) {
      if (!state.folders.has(id)) throw notFound();
      for (const child of state.folders.values()) {
        if (child.parentID === id)
          throw new Fault("conflict", "文件夹非空，无法删除");
      }
      for (const file of state.files.values()) {
        if (file.folderID === id)
          throw new Fault("conflict", "文件夹非空，无法删除");
      }
      state.folders.delete(id);
    },
    async listShares(ownerID?: string) {
      return [...state.shares.values()]
        .filter((s) => !ownerID || s.ownerID === ownerID)
        .sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        )
        .map((s) => structuredClone(s));
    },
    async findShare(id: string) {
      const share = state.shares.get(id);
      if (!share) throw notFound();
      return structuredClone(share);
    },
    async findShareByCode(code: string) {
      const share = [...state.shares.values()].find((s) => s.code === code);
      if (!share) throw notFound();
      return structuredClone(share);
    },
    async createShare(share) {
      state.shares.set(share.id, structuredClone(share));
    },
    async updateShare(id: string, patch) {
      const share = state.shares.get(id);
      if (!share) throw notFound();
      if (patch.title !== undefined) share.title = patch.title;
      if (patch.setExpires) share.expiresAt = patch.expiresAt ?? null;
      if (patch.allowVideoPlay !== undefined)
        share.allowVideoPlay = patch.allowVideoPlay;
      if (patch.revoked !== undefined) {
        share.revokedAt = patch.revoked ? new Date().toISOString() : null;
      }
      share.updatedAt = new Date().toISOString();
      return structuredClone(share);
    },
    async deleteShare(id: string) {
      if (!state.shares.delete(id)) throw notFound();
    },
  };
}
