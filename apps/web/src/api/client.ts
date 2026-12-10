export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly fileID?: string,
  ) {
    super(message);
  }
}
export class ApiClient {
  constructor(
    private token: string | null,
    private unauthorized: () => void,
    private baseURL: string,
  ) {}
  private async response(path: string, init?: RequestInit) {
    if (!this.baseURL)
      throw new ApiError("connection_required", "请先设置 API 连接");
    const headers = new Headers(init?.headers);
    if (this.token) headers.set("Authorization", `Bearer ${this.token}`);
    let response: Response;
    try {
      response = await fetch(`${this.baseURL}/admin/v1${path}`, {
        ...init,
        headers,
        credentials: "omit",
        redirect: "error",
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError")
        throw error;
      throw new ApiError(
        "network_error",
        `无法连接管理 API：请检查服务地址、运行状态，或确认后端 allowed_origin 已允许当前面板来源（${location.origin}）`,
      );
    }
    if (!response.ok) {
      if (response.status === 401 && this.token) this.unauthorized();
      const data = await response.json().catch(() => null);
      throw new ApiError(
        data?.error?.code ?? "request_failed",
        data?.error?.message ?? `请求失败（${response.status}）`,
        data?.error?.file_id,
      );
    }
    return response;
  }
  async request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await this.response(path, init);
    return response.status === 204 ? (undefined as T) : response.json();
  }
  json<T>(path: string, method: string, data?: unknown) {
    return this.request<T>(path, {
      method,
      ...(data === undefined
        ? {}
        : {
            body: JSON.stringify(data),
            headers: { "Content-Type": "application/json" },
          }),
    });
  }
  /** 使用 XHR 上传文件并实时回调上传进度 */
  uploadWithProgress<T>(
    path: string,
    body: Blob,
    contentType: string,
    onProgress?: (loaded: number, total: number) => void,
    method: "POST" | "PUT" = "POST",
  ): Promise<T> {
    if (!this.baseURL) {
      return Promise.reject(
        new ApiError("connection_required", "请先设置 API 连接"),
      );
    }
    return new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, `${this.baseURL}/admin/v1${path}`);
      if (this.token) {
        xhr.setRequestHeader("Authorization", `Bearer ${this.token}`);
      }
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress?.(event.loaded, event.total);
        }
      };
      xhr.onload = () => {
        let data: {
          error?: { code?: string; message?: string; file_id?: string };
        } | null = null;
        if (xhr.responseText) {
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            /* ignore non-JSON body */
          }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve((xhr.status === 204 ? undefined : data) as T);
          return;
        }
        if (xhr.status === 401 && this.token) this.unauthorized();
        reject(
          new ApiError(
            data?.error?.code ?? "request_failed",
            data?.error?.message ?? `请求失败（${xhr.status}）`,
            data?.error?.file_id,
          ),
        );
      };
      xhr.onerror = () => {
        reject(
          new ApiError(
            "network_error",
            `无法连接管理 API：请检查服务地址、运行状态，或确认后端 allowed_origin 已允许当前面板来源（${location.origin}）`,
          ),
        );
      };
      xhr.send(body);
    });
  }
  /** 获取按实际内容识别的图片预览，私有文件继续携带管理员凭据 */
  async preview(
    id: string,
    variant: "thumbnail" | "detail" | "original",
    signal?: AbortSignal,
  ) {
    return (
      await this.response(
        `/files/${encodeURIComponent(id)}/preview${variant === "original" ? "" : `/${variant}`}`,
        {
          signal,
        },
      )
    ).blob();
  }
  /** 获取鉴权文件正文，预览关闭时可取消仍在进行的请求 */
  async download(id: string, signal?: AbortSignal) {
    return (
      await this.response(`/files/${id}/content?mode=proxy`, { signal })
    ).blob();
  }
}
