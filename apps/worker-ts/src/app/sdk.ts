import type { ObjectStore } from "../modules/storage/repo";
import { decryptCredentials } from "../modules/storage/crypto";
import { ProviderObjects } from "../infra/providers/store";

/** 按实例加密内联凭据或 Secret 引用解析配置，不在此处启用真实服务 */
export function createSDKObjects(
  env: Record<string, unknown>,
  secretKey = "",
): ObjectStore {
  return new ProviderObjects(
    (name) => (typeof env[name] === "string" ? env[name] : undefined),
    globalThis.fetch,
    secretKey ? (enc) => decryptCredentials(secretKey, enc) : undefined,
  );
}
