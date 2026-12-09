import { Fault } from "../../fault";
import type { CreateInstance, Instance, Provider } from "./model";
import type { InstanceRepository } from "./repo";
import { acceptUpload } from "./policy";
import { encryptCredentials } from "./crypto";

export class Instances {
  private secretKey = "";
  private hasEnvSecret?: (secretRef: string) => boolean;
  private validateCreds?: (provider: Provider, value: unknown) => void;

  /** 注入实例仓储，实例管理入口由本应用对象提供 */
  constructor(private readonly instanceRepo: InstanceRepository) {}

  configureCredentials(
    secretKey: string,
    hasEnvSecret?: (secretRef: string) => boolean,
    validateCreds?: (provider: Provider, value: unknown) => void,
  ) {
    this.secretKey = secretKey;
    this.hasEnvSecret = hasEnvSecret;
    this.validateCreds = validateCreds;
  }

  isConfigured(instance: Instance) {
    if (instance.credentialsEnc) return true;
    return this.hasEnvSecret ? this.hasEnvSecret(instance.secretRef) : false;
  }

  private async encodeCredentials(
    provider: Provider,
    credentials: Record<string, unknown>,
  ) {
    try {
      this.validateCreds?.(provider, credentials);
    } catch {
      throw new Fault("invalid_request", "存储凭据缺少必填字段或格式无效");
    }
    return encryptCredentials(this.secretKey, JSON.stringify(credentials));
  }

  /** 读取已有文件关联的实例，禁用状态不阻止下载和删除 */
  get(id: string) {
    return this.instanceRepo.findInstance(id);
  }

  /** 读取上传目标并验证启用状态与私有文件支持能力 */
  async getForUpload(id: string, visibility: string) {
    const instance = await this.get(id);
    acceptUpload(instance, visibility);
    return instance;
  }

  /** 生成实例标识和时间，将规范化后的名称与配置保存 */
  async create(input: CreateInstance) {
    const id = crypto.randomUUID();
    let secretRef = input.secretRef?.trim() ?? "";
    let credentialsEnc = "";
    if (input.credentials && Object.keys(input.credentials).length > 0) {
      if (!secretRef) {
        secretRef = "INST_" + id.replaceAll("-", "").slice(0, 12).toUpperCase();
      }
      credentialsEnc = await this.encodeCredentials(
        input.provider,
        input.credentials,
      );
    }
    const instance: Instance = {
      id,
      name: input.name.trim(),
      provider: input.provider,
      privateSupported: input.privateSupported,
      secretRef,
      credentialsEnc,
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    await this.instanceRepo.createInstance(instance);
    return instance;
  }

  /** 列出管理员可管理的实例元数据 */
  list() {
    return this.instanceRepo.listInstances();
  }

  /** 更新经过协议层校验的名称、启用状态或内联凭据 */
  async update(
    id: string,
    changes: {
      name?: string;
      enabled?: boolean;
      credentials?: Record<string, unknown>;
    },
  ) {
    let credentialsEnc: string | undefined;
    if (changes.credentials && Object.keys(changes.credentials).length > 0) {
      const existing = await this.get(id);
      credentialsEnc = await this.encodeCredentials(
        existing.provider,
        changes.credentials,
      );
    }
    return this.instanceRepo.updateInstance(id, {
      name: changes.name,
      enabled: changes.enabled,
      credentialsEnc,
    });
  }

  /** 删除实例，由仓储检查仍被文件引用的情况 */
  delete(id: string) {
    return this.instanceRepo.removeInstance(id);
  }
}
