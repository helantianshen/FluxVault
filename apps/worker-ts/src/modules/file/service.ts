import { Fault, notFound } from "../../fault";
import {
  canDelete,
  canRead,
  downloadable,
  validateFolderName,
  validateName,
} from "./policy";
import type { FileFilter, Folder, Share, VaultFile } from "./model";
import type { Principal } from "../identity/model";
import {
  canAccessInstance,
  hasInstanceScope,
  hasScope,
  owner,
} from "../identity/policy";
import { acceptUpload, metadataOnlyDelete } from "../storage/policy";
import type { Upload } from "./model";
import type { FileRepository } from "./repo";
import type { ObjectStore } from "../storage/repo";
import type { Instances } from "../storage/service";
export class Files {
  /** 注入文件仓储、实例服务与正文存储，不向协议层公开依赖 */
  constructor(
    private readonly fileRepo: FileRepository,
    private readonly instances: Pick<Instances, "get" | "getForUpload">,
    private readonly objectStore: ObjectStore,
  ) {}
  /** 先保存 pending，再上传正文并确认 ready；失败保留可排查记录 */
  async upload(p: Principal, input: Upload) {
    if (!hasInstanceScope(p, input.instanceID, "upload"))
      throw new Fault("forbidden", "无权向该存储实例上传文件");
    validateName(input.name);
    const instance = await this.instances.getForUpload(
      input.instanceID,
      input.visibility,
    );
    const folderID =
      input.folderID && input.folderID !== "root" ? input.folderID : null;
    if (folderID) {
      await this.getFolder(p, folderID);
    }
    const now = new Date().toISOString();
    const file: VaultFile = {
      id: crypto.randomUUID(),
      name: input.name,
      contentType: input.contentType,
      size: 0,
      instanceID: instance.id,
      ownerID: owner(p),
      visibility: input.visibility,
      state: "pending",
      locator: null,
      lastError: "",
      folderID,
      createdAt: now,
      updatedAt: now,
    };
    // 上传前保存记录，使远端失败仍有可定位的文件 ID
    await this.fileRepo.createFile(file);
    let sharePath = `/api/v1/files/${file.id}/content`;
    if (
      [
        "image/jpeg",
        "image/png",
        "image/gif",
        "image/webp",
        "image/bmp",
        "image/avif",
      ].includes(file.contentType)
    ) {
      const hex = file.id.replaceAll("-", "");
      if (/^[0-9a-f]{32}$/i.test(hex)) {
        const bytes = new Uint8Array(16);
        for (let i = 0; i < 16; i++)
          bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        const code = btoa(String.fromCharCode(...bytes))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replaceAll("=", "");
        sharePath = `/i/${code}`;
      }
    }
    const base = (input.baseURL ?? "").replace(/\/+$/, "");
    let result;
    try {
      result = await this.objectStore.upload(instance, file.id, input.body, {
        name: file.name,
        shareURL: base + sharePath,
        createdAt: file.createdAt,
      });
    } catch (error) {
      const code = error instanceof Fault ? error.code : "storage_failure";
      await this.fileRepo.recordFailure(file.id, code).catch(() => {});
      throw new Fault(code, "上传未完成，文件记录已保留供排查", file.id);
    }
    // 远端成功后再确认元数据，确认失败不能返回 ready
    try {
      return await this.fileRepo.completeFile(
        file.id,
        result.locator,
        result.size,
      );
    } catch {
      await this.fileRepo
        .recordFailure(file.id, "metadata_failure")
        .catch(() => {});
      throw new Fault(
        "metadata_failure",
        "远端内容已写入，但元数据确认失败，请排查待完成记录",
        file.id,
      );
    }
  }
  /** 分片上传全部写入远端后，原子登记 ready 文件记录 */
  async registerReadyFile(
    p: Principal,
    input: {
      id: string;
      name: string;
      contentType: string;
      instanceID: string;
      visibility: "public" | "private";
      folderID?: string | null;
      locator: { objectKey: string };
      size: number;
    },
  ) {
    if (!hasInstanceScope(p, input.instanceID, "upload"))
      throw new Fault("forbidden", "无权向该存储实例上传文件");
    validateName(input.name);
    const instance = await this.instances.getForUpload(
      input.instanceID,
      input.visibility,
    );
    const folderID =
      input.folderID && input.folderID !== "root" ? input.folderID : null;
    if (folderID) {
      await this.getFolder(p, folderID);
    }
    const now = new Date().toISOString();
    const file: VaultFile = {
      id: input.id,
      name: input.name,
      contentType: input.contentType,
      size: 0,
      instanceID: instance.id,
      ownerID: owner(p),
      visibility: input.visibility,
      state: "pending",
      locator: null,
      lastError: "",
      folderID,
      createdAt: now,
      updatedAt: now,
    };
    await this.fileRepo.createFile(file);
    return this.fileRepo.completeFile(file.id, input.locator, input.size);
  }
  /** 按读取权限收紧文件归属条件，再执行分页查询 */
  async list(p: Principal, filter: FileFilter) {
    if (!hasScope(p, "read")) throw new Fault("forbidden", "需要 read 权限");
    if (
      !p.admin &&
      p.allowedInstances &&
      filter.instanceID &&
      !p.allowedInstances.includes(filter.instanceID)
    ) {
      return {
        items: [],
        total: 0,
        limit: filter.limit,
        offset: filter.offset,
      };
    }
    const page = await this.fileRepo.listFiles({
      ...filter,
      ownerID: p.admin ? undefined : owner(p),
    });
    if (!p.admin && p.allowedInstances) {
      const allowed = new Set(p.allowedInstances);
      const items = page.items.filter(
        (f) =>
          allowed.has(f.instanceID) &&
          hasInstanceScope(p, f.instanceID, "read"),
      );
      return { ...page, items, total: items.length };
    }
    if (!p.admin && p.instanceScopes) {
      const items = page.items.filter((f) =>
        hasInstanceScope(p, f.instanceID, "read"),
      );
      return { ...page, items, total: items.length };
    }
    return page;
  }
  /** 返回有权读取的文件，无权限时隐藏资源是否存在 */
  async get(p: Principal, id: string) {
    const file = await this.fileRepo.findFile(id);
    if (
      (!p.admin &&
        (!hasInstanceScope(p, file.instanceID, "read") ||
          file.ownerID !== owner(p))) ||
      !canAccessInstance(p, file.instanceID)
    )
      throw notFound();
    return file;
  }
  /** 验证下载权限和状态，正文按需读取以允许协议层复用缓存 */
  async download(p: Principal, id: string, mode: string) {
    const file = await this.fileRepo.findFile(id);
    if (
      !canAccessInstance(p, file.instanceID) ||
      (!p.admin && p.userID && !hasInstanceScope(p, file.instanceID, "read"))
    )
      throw notFound();
    downloadable(file, p);
    if (mode === "direct")
      throw new Fault(
        "direct_unavailable",
        "mock 存储不提供安全直链，请使用 auto 或 proxy",
      );
    const locator = file.locator;
    if (!locator) throw new Fault("storage_failure", "远端内容不可用");
    return {
      file,
      readBody: async () => {
        const instance = await this.instances.get(file.instanceID);
        return this.objectStore.download(instance, locator);
      },
    };
  }
  /** 先持久化 deleting，再按 Provider 语义删除正文和元数据 */
  async delete(p: Principal, id: string) {
    let file = await this.fileRepo.findFile(id);
    if (!canDelete(file, p) || !hasInstanceScope(p, file.instanceID, "delete"))
      throw notFound();
    const instance = await this.instances.get(file.instanceID);
    file = await this.fileRepo.beginDelete(id);
    // Telegram 或尚未落盘的 pending 记录仅清理元数据；其他 Provider 在正文删除成功后清理记录
    if (!metadataOnlyDelete(instance) && file.locator) {
      try {
        await this.objectStore.delete(instance, file.locator);
      } catch {
        await this.fileRepo
          .recordFailure(id, "storage_failure")
          .catch(() => {});
        throw new Fault(
          "storage_failure",
          "远端删除失败，已保留删除中记录，可重试",
          id,
        );
      }
    }
    try {
      await this.fileRepo.removeFile(id);
    } catch {
      await this.fileRepo.recordFailure(id, "metadata_failure").catch(() => {});
      throw new Fault("metadata_failure", "清理文件记录失败，可重试删除", id);
    }
  }
  async getFolder(p: Principal, id: string) {
    const folder = await this.fileRepo.findFolder(id);
    if (!p.admin && folder.ownerID !== owner(p)) throw notFound();
    return folder;
  }
  async listFolders(p: Principal, parentFilter: string) {
    return this.fileRepo.listFolders(
      parentFilter,
      p.admin ? undefined : owner(p),
    );
  }
  async createFolder(p: Principal, name: string, parentID: string | null) {
    if (!hasScope(p, "upload"))
      throw new Fault("forbidden", "需要 upload 权限");
    validateFolderName(name);
    if (parentID) await this.getFolder(p, parentID);
    const now = new Date().toISOString();
    const folder: Folder = {
      id: crypto.randomUUID(),
      name,
      parentID,
      ownerID: owner(p),
      createdAt: now,
      updatedAt: now,
    };
    await this.fileRepo.createFolder(folder);
    return folder;
  }
  async updateFolder(
    p: Principal,
    id: string,
    patch: { name?: string; setParent?: boolean; parentID?: string | null },
  ) {
    await this.getFolder(p, id);
    if (patch.name !== undefined) validateFolderName(patch.name);
    if (patch.setParent && patch.parentID) {
      if (patch.parentID === id)
        throw new Fault(
          "invalid_request",
          "不能将文件夹移动到自身或子文件夹下",
        );
      await this.getFolder(p, patch.parentID);
      let cur: string | null = patch.parentID;
      while (cur) {
        if (cur === id)
          throw new Fault(
            "invalid_request",
            "不能将文件夹移动到自身或子文件夹下",
          );
        const ancestor = await this.fileRepo.findFolder(cur);
        cur = ancestor.parentID;
      }
    }
    return this.fileRepo.updateFolder(id, patch);
  }
  async deleteFolder(p: Principal, id: string) {
    await this.getFolder(p, id);
    await this.fileRepo.deleteFolder(id);
  }
  async updateFile(
    p: Principal,
    id: string,
    patch: {
      name?: string;
      setFolder?: boolean;
      folderID?: string | null;
      visibility?: "private" | "public";
    },
  ) {
    const file = await this.fileRepo.findFile(id);
    if (
      (!canRead(file, p) && !canDelete(file, p)) ||
      !canAccessInstance(p, file.instanceID)
    )
      throw notFound();
    if (!hasInstanceScope(p, file.instanceID, "delete"))
      throw new Fault("forbidden", "无权修改该存储实例中的文件");
    const nextPatch = { ...patch };
    if (nextPatch.name !== undefined) {
      const trimmed = nextPatch.name.trim();
      validateName(trimmed);
      nextPatch.name = trimmed;
    }
    if (nextPatch.visibility !== undefined) {
      const instance = await this.instances.get(file.instanceID);
      acceptUpload(instance, nextPatch.visibility);
    }
    if (nextPatch.setFolder && nextPatch.folderID) {
      await this.getFolder(p, nextPatch.folderID);
    }
    return this.fileRepo.updateFile(id, nextPatch);
  }
  async listShares(p: Principal) {
    if (!hasScope(p, "read") && !hasScope(p, "share"))
      throw new Fault("forbidden", "需要查看或分享权限");
    return this.fileRepo.listShares(p.admin ? undefined : owner(p));
  }
  async createShare(
    p: Principal,
    input: {
      title?: string;
      fileIDs: string[];
      expiresAt?: string | null;
      allowVideoPlay?: boolean;
    },
  ) {
    if (!hasScope(p, "share")) throw new Fault("forbidden", "需要 share 权限");
    const unique: string[] = [];
    const seen = new Set<string>();
    let firstName = "";
    for (const id of input.fileIDs) {
      if (seen.has(id)) continue;
      const file = await this.fileRepo.findFile(id);
      if (!canRead(file, p) && !canDelete(file, p)) throw notFound();
      if (!hasInstanceScope(p, file.instanceID, "share"))
        throw new Fault("forbidden", "无权分享该存储实例中的文件");
      if (file.state !== "ready" || file.visibility !== "public") {
        throw new Fault("invalid_request", "仅已就绪的公开文件可创建分享链接");
      }
      if (!firstName) firstName = file.name;
      seen.add(id);
      unique.push(id);
    }
    if (!unique.length || unique.length > 50) {
      throw new Fault("invalid_request", "请选择 1 至 50 个文件进行分享");
    }
    const cleanTitle = (
      input.title?.trim() ||
      (unique.length === 1
        ? firstName
        : `${firstName} 等 ${unique.length} 个文件`)
    ).slice(0, 200);
    const bytes = crypto.getRandomValues(new Uint8Array(7));
    const code = btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    const now = new Date().toISOString();
    const share: Share = {
      id: crypto.randomUUID(),
      code,
      title: cleanTitle,
      fileIDs: unique,
      ownerID: owner(p),
      allowVideoPlay: input.allowVideoPlay ?? true,
      expiresAt: input.expiresAt
        ? new Date(input.expiresAt).toISOString()
        : null,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.fileRepo.createShare(share);
    return share;
  }
  async getPublicShareByCode(code: string) {
    return this.fileRepo.findShareByCode(code);
  }
  async updateShare(
    p: Principal,
    id: string,
    patch: {
      title?: string;
      setExpires?: boolean;
      expiresAt?: string | null;
      allowVideoPlay?: boolean;
      revoked?: boolean;
    },
  ) {
    if (!hasScope(p, "share")) throw new Fault("forbidden", "需要 share 权限");
    const existing = await this.fileRepo.findShare(id);
    if (!p.admin && existing.ownerID !== owner(p)) throw notFound();
    const nextPatch = { ...patch };
    if (nextPatch.title !== undefined) {
      const trimmed = nextPatch.title.trim();
      if (!trimmed || trimmed.length > 200) {
        throw new Fault("invalid_request", "分享名称长度必须为 1 至 200 字符");
      }
      nextPatch.title = trimmed;
    }
    if (nextPatch.setExpires && nextPatch.expiresAt) {
      nextPatch.expiresAt = new Date(nextPatch.expiresAt).toISOString();
    }
    return this.fileRepo.updateShare(id, nextPatch);
  }
  async deleteShare(p: Principal, id: string) {
    if (!hasScope(p, "share")) throw new Fault("forbidden", "需要 share 权限");
    const existing = await this.fileRepo.findShare(id);
    if (!p.admin && existing.ownerID !== owner(p)) throw notFound();
    await this.fileRepo.deleteShare(id);
  }
}
