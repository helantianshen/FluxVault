import { imagePreview } from "../infra/images/preview";
import { hash } from "bcryptjs";
import { Fault } from "../fault";
import { createD1Store } from "../infra/d1/store";
import { ensureD1Schema } from "../infra/d1/migrate";
import { AdminAuth } from "../modules/auth/service";
import { Files } from "../modules/file/service";
import { Instances } from "../modules/storage/service";
import { Keys } from "../modules/identity/service";
import { createApp } from "../server/app";
import { createSDKObjects } from "./sdk";
import { validateProviderConfig } from "../infra/providers/config";
import type { Bindings } from "./mock";
import type { Provider } from "../modules/storage/model";

const SYSTEM_ENV_KEYS = new Set([
  "RUNTIME_MODE",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
  "JWT_SECRET",
  "NODE_KEY",
  "ALLOWED_ORIGIN",
  "ADMIN_HOST",
  "PUBLIC_HOST",
  "MAX_UPLOAD_MIB",
  "MOCK_ADMIN_PASSWORD",
  "MOCK_NODE_KEY",
]);

function inferProviderFromJson(
  obj: Record<string, unknown>,
): { provider: Provider; label: string; privateSupported: boolean } | null {
  if ("bot_token" in obj && "chat_id" in obj) {
    return { provider: "telegram", label: "Telegram", privateSupported: true };
  }
  if ("endpoint" in obj && "bucket" in obj && "access_key" in obj) {
    return { provider: "s3", label: "S3 / R2", privateSupported: true };
  }
  if ("owner" in obj && "repo" in obj && "release_id" in obj) {
    return { provider: "github", label: "GitHub", privateSupported: false };
  }
  if ("webhook_url" in obj || ("bot_token" in obj && "channel_id" in obj)) {
    return { provider: "discord", label: "Discord", privateSupported: true };
  }
  if ("repo" in obj && "token" in obj) {
    return {
      provider: "huggingface",
      label: "HuggingFace",
      privateSupported: true,
    };
  }
  if ("base_url" in obj) {
    return { provider: "webdav", label: "WebDAV", privateSupported: true };
  }
  return null;
}

async function syncEnvInstances(
  env: Record<string, unknown>,
  instances: Instances,
) {
  const existing = await instances.list().catch(() => []);
  const existingRefs = new Set(existing.map((i) => i.secretRef));
  for (const [key, value] of Object.entries(env)) {
    if (
      SYSTEM_ENV_KEYS.has(key) ||
      !/^[A-Z][A-Z0-9_]{0,63}$/.test(key) ||
      typeof value !== "string" ||
      existingRefs.has(key)
    ) {
      continue;
    }
    const trimmed = value.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        continue;
      }
      const detected = inferProviderFromJson(parsed as Record<string, unknown>);
      if (!detected) continue;
      validateProviderConfig(detected.provider, parsed);
      await instances.create({
        name: `${detected.label} (${key})`,
        provider: detected.provider,
        secretRef: key,
        privateSupported: detected.privateSupported,
      });
      existingRefs.add(key);
    } catch {
      // Ignore non-storage JSON env vars or invalid credentials
    }
  }
}

/** 使用原生 D1 绑定与真实 Provider，自动初始化表结构并在空管理员表中写入初始化摘要 */
export async function createPersistent(env: Bindings) {
  const dualHost =
    Boolean(env.ADMIN_HOST?.trim()) &&
    Boolean(env.PUBLIC_HOST?.trim()) &&
    env.ADMIN_HOST?.trim() !== env.PUBLIC_HOST?.trim();
  if (
    env.RUNTIME_MODE !== "d1" ||
    !env.DB ||
    new TextEncoder().encode(env.JWT_SECRET ?? "").length < 32 ||
    !env.ADMIN_USERNAME ||
    env.ADMIN_USERNAME.length > 120 ||
    (dualHost && !env.ALLOWED_ORIGIN?.trim())
  )
    throw new Error("invalid D1 configuration");
  await ensureD1Schema(env.DB);
  const repo = createD1Store(env.DB);
  let auth: AdminAuth;
  try {
    const admin = await repo.findAdministrator();
    auth = AdminAuth.fromHash(
      admin.username,
      admin.password_hash,
      env.JWT_SECRET,
      repo,
      repo,
    );
  } catch (error) {
    if (!(error instanceof Fault) || error.code !== "not_found") throw error;
    const password = env.ADMIN_PASSWORD ?? "";
    const length = new TextEncoder().encode(password).length;
    if (length >= 8 && length <= 72) {
      const admin = await repo.initializeAdministrator(
        env.ADMIN_USERNAME,
        await hash(password, 12),
      );
      auth = AdminAuth.fromHash(
        admin.username,
        admin.password_hash,
        env.JWT_SECRET,
        repo,
        repo,
      );
    } else if ((env.NODE_KEY ?? "").trim().length > 0) {
      auth = AdminAuth.uninitialized(env.JWT_SECRET, repo, repo);
    } else {
      throw new Error("administrator bootstrap requires password or node_key", {
        cause: error,
      });
    }
  }
  auth.configurePairing(env.NODE_KEY ?? "", false);
  const instances = new Instances(repo);
  instances.configureCredentials(
    env.JWT_SECRET,
    (ref) => {
      const value = (env as unknown as Record<string, unknown>)[ref];
      return typeof value === "string" && value.length > 0;
    },
    validateProviderConfig,
  );
  await syncEnvInstances({ ...env }, instances);
  const rawMiB = env.MAX_UPLOAD_MIB?.trim();
  const parsedMiB =
    rawMiB !== undefined && rawMiB !== "" && /^\d+$/.test(rawMiB)
      ? Number(rawMiB)
      : 50;
  const maxFileBytes = parsedMiB <= 0 ? 0 : parsedMiB * 1024 * 1024;
  const objects = createSDKObjects({ ...env }, env.JWT_SECRET, maxFileBytes);
  return {
    app: createApp({
      preview: imagePreview,
      mode: "d1",
      db: env.DB,
      objects,
      maxFileBytes,
      files: new Files(repo, instances, objects),
      instances,
      keys: new Keys(repo),
      auth,
      allowedOrigin: env.ALLOWED_ORIGIN?.trim() ?? "",
      publicOrigin: env.PUBLIC_HOST?.trim()
        ? `https://${env.PUBLIC_HOST.trim()}`
        : undefined,
    }),
  };
}
