import type { Adapter, Fetch, WebDavConfig } from "./model";
import { safeBody, storageError } from "./stream";

function encodePath(path: string): string {
  return path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
}

export class WebDavAdapter implements Adapter {
  constructor(
    private config: WebDavConfig,
    private fetcher: Fetch,
  ) {}

  private authHeaders(): Record<string, string> {
    if (this.config.bearer_token) {
      return { Authorization: `Bearer ${this.config.bearer_token}` };
    }
    if (
      this.config.username !== undefined &&
      this.config.password !== undefined
    ) {
      const token = btoa(`${this.config.username}:${this.config.password}`);
      return { Authorization: `Basic ${token}` };
    }
    return {};
  }

  private urlFor(path: string): string {
    const encoded = encodePath(path);
    return encoded
      ? `${this.config.base_url}/${encoded}`
      : this.config.base_url;
  }

  private async ensureDirs(path: string) {
    const parts = path.split("/").filter(Boolean);
    if (parts.length <= 1) return;
    let current = "";
    for (let i = 0; i < parts.length - 1; i++) {
      current = current ? `${current}/${parts[i]}` : parts[i]!;
      const res = await this.fetcher(this.urlFor(current), {
        method: "MKCOL",
        headers: this.authHeaders(),
      });
      if (![200, 201, 204, 301, 302, 405].includes(res.status)) {
        throw storageError();
      }
    }
  }

  async upload(id: string, body: Uint8Array<ArrayBuffer>): Promise<string> {
    const key = this.config.root_path ? `${this.config.root_path}/${id}` : id;
    await this.ensureDirs(key);
    const res = await this.fetcher(this.urlFor(key), {
      method: "PUT",
      headers: {
        ...this.authHeaders(),
        "Content-Type": "application/octet-stream",
      },
      body,
    });
    if (!res.ok) throw storageError();
    return key;
  }

  async download(
    key: string,
    range?: string,
  ): Promise<ReadableStream<Uint8Array>> {
    const res = await this.fetcher(this.urlFor(key), {
      method: "GET",
      headers: {
        ...this.authHeaders(),
        ...(range ? { Range: range } : {}),
      },
    });
    if (!res.ok && res.status !== 206) throw storageError();
    if (!res.body) throw storageError();
    return safeBody(res.body);
  }

  async delete(key: string): Promise<void> {
    const res = await this.fetcher(this.urlFor(key), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok && res.status !== 404) throw storageError();
  }
}
