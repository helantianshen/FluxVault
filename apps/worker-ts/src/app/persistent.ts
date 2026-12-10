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
    if (length >= 12 && length <= 72) {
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
    }),
  };
}
