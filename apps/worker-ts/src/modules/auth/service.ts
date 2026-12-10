import { compare, hash, getRounds } from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { Fault } from "../../fault";
import {
  ALL_USER_SCOPES,
  type AdminAuthenticator,
  type AdministratorStore,
  type ConsoleUser,
  type UserPatch,
  type Users,
} from "./model";
import type { UserScope } from "../identity/model";
import { memoryUsers } from "./users";

function constantTimeEqual(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++)
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}

export class AdminAuth implements AdminAuthenticator {
  private attempts = 0;
  private window = 0;
  private nodeKey = "";
  private allowAnyKey = false;
  private constructor(
    private username: string,
    private passwordHash: string,
    private initialized: boolean,
    private secret: Uint8Array,
    private users: Users,
    private adminStore?: AdministratorStore,
  ) {}
  /** 对本地管理员密码计算 bcrypt 摘要，仅保留摘要与 JWT 签名材料 */
  static async create(username: string, password: string, secret: string) {
    return new AdminAuth(
      username,
      await hash(password, 12),
      true,
      new TextEncoder().encode(secret),
      memoryUsers(),
    );
  }
  /** 复用数据库中的 bcrypt 摘要，环境密码只用于首次初始化 */
  static fromHash(
    username: string,
    passwordHash: string,
    secret: string,
    users: Users,
    adminStore?: AdministratorStore,
  ) {
    const rounds = getRounds(passwordHash);
    if (
      !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(passwordHash) ||
      rounds < 4 ||
      rounds > 16
    )
      throw new Error("invalid administrator hash");
    return new AdminAuth(
      username,
      passwordHash,
      true,
      new TextEncoder().encode(secret),
      users,
      adminStore,
    );
  }

  static uninitialized(
    secret: string,
    users: Users,
    adminStore: AdministratorStore,
  ) {
    return new AdminAuth(
      "",
      "",
      false,
      new TextEncoder().encode(secret),
      users,
      adminStore,
    );
  }

  configurePairing(nodeKey: string, allowAnyKey = false) {
    this.nodeKey = nodeKey;
    this.allowAnyKey = allowAnyKey;
  }

  private checkRateLimit() {
    const now = Date.now();
    if (now - this.window >= 60_000) {
      this.window = now;
      this.attempts = 0;
    }
    if (++this.attempts > 10)
      throw new Fault("rate_limited", "登录尝试过多，请一分钟后重试");
    return now;
  }

  private verifyNodeKey(apiKey: string) {
    if (!this.nodeKey) {
      if (this.allowAnyKey && apiKey.trim().length > 0) return;
      throw new Fault(
        "forbidden",
        "该节点未配置 API Key（NODE_KEY），无法通过密钥配对",
      );
    }
    if (!constantTimeEqual(apiKey, this.nodeKey))
      throw new Fault("unauthorized", "节点 API Key 无效");
  }

  private async signToken(username: string, now: number, jti?: string) {
    const expiry = Math.floor(now / 1000) + 12 * 3600;
    const token = await new SignJWT(jti ? { jti } : {})
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("fluxvault-admin")
      .setAudience("fluxvault-console")
      .setSubject(username)
      .setIssuedAt()
      .setExpirationTime(expiry)
      .sign(this.secret);
    return { token, expiresAt: new Date(expiry * 1000).toISOString() };
  }

  async pairStatus(apiKey: string) {
    this.checkRateLimit();
    this.verifyNodeKey(apiKey);
    return this.initialized
      ? { initialized: true, username: this.username }
      : { initialized: false };
  }

  async pairSync(
    apiKey: string,
    username: string,
    password: string,
    reset: boolean,
  ) {
    const now = this.checkRateLimit();
    this.verifyNodeKey(apiKey);
    if (this.initialized && !reset)
      throw new Fault(
        "already_initialized",
        "该 API 节点已创建管理员账号，是否重置为当前面板的用户名和密码？",
      );
    const trimmed = username.trim();
    const passwordHash = await hash(password, 12);
    if (this.adminStore) {
      const saved = this.initialized
        ? await this.adminStore.resetAdministrator(trimmed, passwordHash)
        : await this.adminStore.initializeAdministrator(trimmed, passwordHash);
      this.username = saved.username;
      this.passwordHash = saved.password_hash;
    } else {
      this.username = trimmed;
      this.passwordHash = passwordHash;
    }
    this.initialized = true;
    return this.signToken(this.username, now);
  }

  /** 在进程内限流后校验管理员凭据，签发有效期为 12 小时的 JWT */
  async login(username: string, password: string) {
    const now = this.checkRateLimit();
    if (!this.initialized)
      throw new Fault(
        "conflict",
        "该节点尚未初始化管理员账号，请先连接 API Key 并创建账号密码",
      );
    const root = username === this.username;
    const user = root ? undefined : await this.users.findUser(username, true);
    if (user?.disabled)
      throw new Fault("forbidden", "该账号已被禁用，请联系管理员");
    const valid = await compare(
      password,
      user?.password_hash ?? this.passwordHash,
    );
    if ((!root && !user) || !valid)
      throw new Fault("unauthorized", "用户名或密码错误");
    return this.signToken(username, now, user?.id);
  }
  /** 固定算法、签发者、受众和管理员身份，拒绝过期或不匹配的 JWT */
  async verify(token: string) {
    let identity;
    try {
      ({ payload: identity } = await jwtVerify(token, this.secret, {
        algorithms: ["HS256"],
        issuer: "fluxvault-admin",
        audience: "fluxvault-console",
        requiredClaims: ["exp"],
      }));
    } catch {
      throw new Fault("unauthorized", "管理员登录已失效");
    }
    if (!this.initialized) throw new Fault("unauthorized", "管理员登录已失效");
    if (identity.sub === this.username && identity.jti === undefined)
      return this.root();
    const user =
      identity.jti && (await this.users.findUser(identity.jti, false));
    if (!user || identity.sub !== user.username || user.disabled)
      throw new Fault("unauthorized", "登录已失效");
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      scopes: user.scopes ?? [...ALL_USER_SCOPES],
      allowed_instances: user.allowed_instances ?? null,
      instance_scopes: user.instance_scopes ?? null,
      disabled: Boolean(user.disabled),
    };
  }

  private root(): ConsoleUser {
    return {
      id: "root",
      username: this.username,
      role: "admin",
      scopes: [...ALL_USER_SCOPES],
      allowed_instances: null,
      instance_scopes: null,
      disabled: false,
    };
  }

  async listUsers() {
    return [this.root(), ...(await this.users.listUsers())];
  }

  async createUser(
    username: string,
    password: string,
    role: ConsoleUser["role"],
    options?: {
      scopes?: UserScope[];
      allowed_instances?: string[] | null;
      instance_scopes?: Record<string, UserScope[]> | null;
      disabled?: boolean;
    },
  ) {
    if (username === this.username)
      throw new Fault("conflict", "该用户名已存在");
    const user: ConsoleUser = {
      id: crypto.randomUUID(),
      username,
      role,
      scopes: options?.scopes?.length ? options.scopes : [...ALL_USER_SCOPES],
      allowed_instances: options?.allowed_instances ?? null,
      instance_scopes: options?.instance_scopes ?? null,
      disabled: Boolean(options?.disabled),
    };
    await this.users.createUser({
      ...user,
      password_hash: await hash(password, 12),
    });
    return user;
  }

  async updateUser(caller: string, id: string, patch: UserPatch) {
    if (id === "root") {
      if (
        patch.role !== undefined ||
        patch.scopes !== undefined ||
        patch.allowed_instances !== undefined ||
        patch.instance_scopes !== undefined ||
        patch.disabled !== undefined
      ) {
        throw new Fault("conflict", "初始管理员账号仅支持修改密码");
      }
      if (!patch.password) {
        throw new Fault("invalid_request", "请提供新密码");
      }
      const nextHash = await hash(patch.password, 12);
      if (this.adminStore) {
        await this.adminStore.resetAdministrator(this.username, nextHash);
      }
      this.passwordHash = nextHash;
      return this.root();
    }
    if (caller === id && (patch.disabled || patch.role === "member")) {
      throw new Fault("conflict", "不能禁用或降级当前登录的账号");
    }
    const password_hash = patch.password
      ? await hash(patch.password, 12)
      : undefined;
    return this.users.updateUser(id, {
      password_hash,
      role: patch.role,
      scopes: patch.scopes,
      allowed_instances: patch.allowed_instances,
      instance_scopes: patch.instance_scopes,
      disabled: patch.disabled,
    });
  }

  async changePassword(
    caller: string,
    currentPassword: string,
    newPassword: string,
  ) {
    if (caller === "root") {
      const valid = await compare(currentPassword, this.passwordHash);
      if (!valid) throw new Fault("unauthorized", "当前密码错误");
      const nextHash = await hash(newPassword, 12);
      if (this.adminStore) {
        await this.adminStore.resetAdministrator(this.username, nextHash);
      }
      this.passwordHash = nextHash;
      return;
    }
    const user = await this.users.findUser(caller, false);
    if (!user) throw new Fault("unauthorized", "登录已失效");
    const valid = await compare(currentPassword, user.password_hash);
    if (!valid) throw new Fault("unauthorized", "当前密码错误");
    await this.users.updateUser(caller, {
      password_hash: await hash(newPassword, 12),
    });
  }

  async deleteUser(caller: string, id: string) {
    if (id === "root" || caller === id)
      throw new Fault("conflict", "不能删除受保护账号或当前登录的账号");
    await this.users.deleteUser(id);
  }
}
