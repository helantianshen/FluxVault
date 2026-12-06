export interface ApiConnection {
  admin: string;
  public: string;
}

const storageKey = "fluxvault.api-connection";
const runtime = (
  globalThis as typeof globalThis & {
    FLUXVAULT_CONFIG?: Partial<ApiConnection>;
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

export function loadConnection(): ApiConnection {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (typeof saved?.admin === "string" && typeof saved.public === "string")
      return {
        admin: apiOrigin(saved.admin),
        public: saved.public ? apiOrigin(saved.public) : "",
      };
  } catch {
    /* 已保存地址无效或存储不可用时使用部署默认值 */
  }
  function defaultOrigin(value: string | undefined) {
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
  return {
    admin: defaultOrigin(
      runtime?.admin ??
        (import.meta.env.VITE_ADMIN_API_URL ||
          (import.meta.env.DEV ? "http://127.0.0.1:18081" : "")),
    ),
    public: defaultOrigin(
      runtime?.public ?? import.meta.env.VITE_PUBLIC_API_URL,
    ),
  };
}

export function saveConnection(connection: ApiConnection): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(connection));
    return true;
  } catch {
    return false;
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
        `无法连接${label}，请检查地址、HTTPS 和后端允许的面板来源`,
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
