export interface ApiConnection {
  admin: string;
  public: string;
}

export interface ApiNode extends ApiConnection {
  id: string;
  name: string;
  builtin?: boolean;
}

export interface NodesState {
  nodes: ApiNode[];
  activeId: string;
}

export interface NodeSession {
  token: string;
  expiresAt: number;
}

const legacyStorageKey = "fluxvault.api-connection";
const nodesStorageKey = "fluxvault.api-nodes";
const activeNodeStorageKey = "fluxvault.active-node-id";

interface RuntimeConfig extends Partial<ApiConnection> {
  nodes?: Array<{
    id?: string;
    name?: string;
    admin: string;
    public?: string;
  }>;
}

const runtime = (
  globalThis as typeof globalThis & {
    FLUXVAULT_CONFIG?: RuntimeConfig;
  }
).FLUXVAULT_CONFIG;

export function apiOrigin(input: string): string {
  const url = new URL(input.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.href !== `${url.origin}/`
  )
    throw new Error("请输入完整的 HTTP 或 HTTPS 地址，仅包含主机和端口");
  if (
    location.protocol === "https:" &&
    url.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    throw new Error("通过 HTTPS 打开面板时，请填写 HTTPS API 地址");
  return url.origin;
}

function resolveConfiguredOrigin(value: string | undefined): string {
  try {
    if (value === "same-origin") return apiOrigin(location.origin);
    if (value?.startsWith("same-host:")) {
      const port = value.slice("same-host:".length);
      return apiOrigin(`${location.protocol}//${location.hostname}:${port}`);
    }
    return value ? apiOrigin(value) : "";
  } catch {
    return "";
  }
}

export function getRuntimeDefaultConnection(): ApiConnection {
  return {
    admin: resolveConfiguredOrigin(
      runtime?.admin ??
        (import.meta.env.VITE_ADMIN_API_URL ||
          (import.meta.env.DEV ? "http://127.0.0.1:18081" : "")),
    ),
    public: resolveConfiguredOrigin(
      runtime?.public ?? import.meta.env.VITE_PUBLIC_API_URL,
    ),
  };
}

function normalizeStoredNode(raw: unknown): ApiNode | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id.trim()) return null;
  if (typeof record.admin !== "string" || !record.admin.trim()) return null;
  try {
    return {
      id: record.id.trim(),
      name:
        typeof record.name === "string" && record.name.trim()
          ? record.name.trim()
          : "API 节点",
      admin: apiOrigin(record.admin),
      public:
        typeof record.public === "string" && record.public.trim()
          ? apiOrigin(record.public)
          : "",
      builtin: record.builtin === true,
    };
  } catch {
    return null;
  }
}

export function getRuntimeBuiltinNodes(): ApiNode[] {
  const configured = runtime?.nodes;
  if (Array.isArray(configured) && configured.length > 0) {
    const result: ApiNode[] = [];
    configured.forEach((item, index) => {
      const admin = resolveConfiguredOrigin(item.admin);
      if (!admin) return;
      result.push({
        id:
          item.id?.trim() || (index === 0 ? "default" : `builtin-${index + 1}`),
        name:
          item.name?.trim() || (index === 0 ? "默认节点" : `节点 ${index + 1}`),
        admin,
        public: resolveConfiguredOrigin(item.public),
        builtin: true,
      });
    });
    if (result.length > 0) return result;
  }
  const fallback = getRuntimeDefaultConnection();
  if (!fallback.admin) return [];
  return [
    {
      id: "default",
      name: "默认节点",
      admin: fallback.admin,
      public: fallback.public,
      builtin: true,
    },
  ];
}

export function loadNodesState(): NodesState {
  const builtinNodes = getRuntimeBuiltinNodes();
  let nodes: ApiNode[] = [];
  let activeId = "";

  try {
    const rawNodes = JSON.parse(
      localStorage.getItem(nodesStorageKey) ?? "null",
    );
    if (Array.isArray(rawNodes)) {
      nodes = rawNodes
        .map(normalizeStoredNode)
        .filter((item): item is ApiNode => item !== null);
    }
    const savedActive = localStorage.getItem(activeNodeStorageKey);
    if (typeof savedActive === "string" && savedActive.trim()) {
      activeId = savedActive.trim();
    }
  } catch {
    /* 存储不可用时回退默认节点 */
  }

  if (nodes.length === 0) {
    try {
      const legacy = JSON.parse(
        localStorage.getItem(legacyStorageKey) ?? "null",
      );
      if (typeof legacy?.admin === "string" && legacy.admin.trim()) {
        const admin = apiOrigin(legacy.admin);
        const pub =
          typeof legacy.public === "string" && legacy.public.trim()
            ? apiOrigin(legacy.public)
            : "";
        nodes = [
          {
            id: "default",
            name: "默认节点",
            admin,
            public: pub,
            builtin: builtinNodes.length > 0,
          },
        ];
        activeId = "default";
      }
    } catch {
      /* 忽略无效旧数据 */
    }
  }

  if (nodes.length === 0 && builtinNodes.length > 0) {
    nodes = builtinNodes;
    activeId = builtinNodes[0].id;
  } else if (builtinNodes.length > 0) {
    for (const b of builtinNodes) {
      if (!nodes.some((n) => n.id === b.id || n.admin === b.admin)) {
        nodes.push(b);
      }
    }
  }

  if (nodes.length > 0 && !nodes.some((item) => item.id === activeId)) {
    activeId = nodes[0].id;
  }

  return { nodes, activeId };
}

export function saveNodesState(state: NodesState): boolean {
  try {
    localStorage.setItem(nodesStorageKey, JSON.stringify(state.nodes));
    localStorage.setItem(activeNodeStorageKey, state.activeId);
    const active =
      state.nodes.find((item) => item.id === state.activeId) ?? state.nodes[0];
    if (active) {
      localStorage.setItem(
        legacyStorageKey,
        JSON.stringify({ admin: active.admin, public: active.public }),
      );
    } else {
      localStorage.removeItem(legacyStorageKey);
    }
    return true;
  } catch {
    return false;
  }
}

export function loadConnection(): ApiConnection {
  const state = loadNodesState();
  const active =
    state.nodes.find((item) => item.id === state.activeId) ?? state.nodes[0];
  return active
    ? { admin: active.admin, public: active.public }
    : { admin: "", public: "" };
}

export function saveConnection(connection: ApiConnection): boolean {
  const state = loadNodesState();
  const existing = state.nodes.find((item) => item.id === state.activeId);
  if (existing) {
    const nextNodes = state.nodes.map((item) =>
      item.id === existing.id
        ? { ...item, admin: connection.admin, public: connection.public }
        : item,
    );
    return saveNodesState({ nodes: nextNodes, activeId: existing.id });
  }
  const node: ApiNode = {
    id: "default",
    name: "默认节点",
    admin: connection.admin,
    public: connection.public,
  };
  return saveNodesState({ nodes: [node], activeId: node.id });
}

export function sessionStorageKey(adminOrigin: string): string {
  return `fluxvault.session:${adminOrigin}`;
}

export function restoreSessionForOrigin(
  adminOrigin: string,
): NodeSession | null {
  if (!adminOrigin) return null;
  const key = sessionStorageKey(adminOrigin);
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      typeof value?.token === "string" &&
      value.token &&
      typeof value.expiresAt === "number" &&
      Number.isFinite(value.expiresAt) &&
      value.expiresAt > Date.now()
    )
      return value;
    sessionStorage.removeItem(key);
  } catch {
    /* 浏览器禁止存储时仍允许内存会话 */
  }
  return null;
}

export function saveSessionForOrigin(
  adminOrigin: string,
  token: string,
  expiresAt: string,
): NodeSession {
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= Date.now())
    throw new Error("登录会话已过期，请重新登录");
  const value: NodeSession = { token, expiresAt: expiry };
  try {
    sessionStorage.setItem(
      sessionStorageKey(adminOrigin),
      JSON.stringify(value),
    );
  } catch {
    /* 禁用存储时保留内存登录 */
  }
  return value;
}

export function clearSessionForOrigin(adminOrigin: string): void {
  if (!adminOrigin) return;
  try {
    sessionStorage.removeItem(sessionStorageKey(adminOrigin));
  } catch {
    /* 禁用存储时只清理内存 */
  }
}

/** 用无凭据请求验证实际入口，区分只响应 /healthz 的另一个监听端口。 */
export async function checkConnection(
  connection: ApiConnection,
  signal: AbortSignal,
) {
  async function check(origin: string, path: string, label: string) {
    let response: Response;
    try {
      response = await fetch(origin + path, {
        signal,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new Error(
        `无法连接${label}：请检查地址、HTTPS，或确认后端 allowed_origin 已允许当前面板来源（${location.origin}）`,
      );
    }
    const data = await response.json().catch(() => null);
    if (response.status !== 401 || data?.error?.code !== "unauthorized")
      throw new Error(`${label}未返回 FluxVault 的认证响应，请核对 API 入口`);
  }
  await Promise.all([
    check(connection.admin, "/admin/v1/system", "管理 API"),
    connection.public && check(connection.public, "/api/v1/files", "公开 API"),
  ]);
}

export async function loginNodeAccount(
  adminOrigin: string,
  credentials: { username: string; password: string },
  signal?: AbortSignal,
): Promise<NodeSession> {
  let response: Response;
  try {
    response = await fetch(`${adminOrigin}/admin/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
      credentials: "omit",
      redirect: "error",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new Error(
      `无法连接管理 API：请检查地址、HTTPS，或确认后端 allowed_origin 已允许当前面板来源（${location.origin}）`,
      { cause: error },
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error?.message ?? `登录失败（${response.status}）`);
  }
  if (
    typeof data?.access_token !== "string" ||
    typeof data?.expires_at !== "string"
  ) {
    throw new Error("管理 API 未返回有效的登录会话");
  }
  return saveSessionForOrigin(adminOrigin, data.access_token, data.expires_at);
}

export async function pairNodeStatus(
  adminOrigin: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<{ initialized: boolean; username?: string }> {
  let response: Response;
  try {
    response = await fetch(`${adminOrigin}/admin/v1/auth/pair/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: apiKey }),
      credentials: "omit",
      redirect: "error",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new Error(
      `无法连接管理 API：请检查地址、HTTPS，或确认后端 allowed_origin 已允许当前面板来源（${location.origin}）`,
      { cause: error },
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      data?.error?.message ?? `节点 API Key 校验失败（${response.status}）`,
    );
  }
  return {
    initialized: data?.initialized === true,
    username: typeof data?.username === "string" ? data.username : undefined,
  };
}

export async function pairNodeSync(
  adminOrigin: string,
  payload: {
    api_key: string;
    username: string;
    password: string;
    reset?: boolean;
  },
  signal?: AbortSignal,
): Promise<NodeSession> {
  let response: Response;
  try {
    response = await fetch(`${adminOrigin}/admin/v1/auth/pair/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "omit",
      redirect: "error",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new Error(
      `无法连接管理 API：请检查地址、HTTPS，或确认后端 allowed_origin 已允许当前面板来源（${location.origin}）`,
      { cause: error },
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const err = new Error(
      data?.error?.message ?? `节点同步失败（${response.status}）`,
    ) as Error & { code?: string };
    err.code = data?.error?.code;
    throw err;
  }
  if (
    typeof data?.access_token !== "string" ||
    typeof data?.expires_at !== "string"
  ) {
    throw new Error("管理 API 未返回有效的登录会话");
  }
  return saveSessionForOrigin(adminOrigin, data.access_token, data.expires_at);
}
