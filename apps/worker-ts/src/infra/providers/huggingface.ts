import type { UploadMeta } from "../../modules/storage/repo";
import type { Adapter, Fetch, HuggingFaceConfig } from "./model";
import { safeBody, storageError } from "./stream";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export class HuggingFaceAdapter implements Adapter {
  constructor(
    private config: HuggingFaceConfig,
    private fetcher: Fetch,
  ) {}

  private get headers() {
    return { Authorization: `Bearer ${this.config.token}` };
  }

  private objectPath(id: string, meta?: UploadMeta): string {
    const safeName =
      (meta?.name || id).replace(/[\\/\r\n]+/g, "_").slice(0, 120) || id;
    const prefix = this.config.prefix ? `${this.config.prefix}/` : "";
    return `${prefix}${id}-${safeName}`;
  }

  async upload(
    id: string,
    body: Uint8Array<ArrayBuffer>,
    meta?: UploadMeta,
  ): Promise<string> {
    const hfPath = this.objectPath(id, meta);
    const sample = toBase64(body.subarray(0, 512));
    const preRes = await this.fetcher(
      `https://huggingface.co/api/datasets/${this.config.repo}/preupload/main`,
      {
        method: "POST",
        headers: { ...this.headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          files: [{ path: hfPath, size: body.byteLength, sample }],
        }),
      },
    );
    if (!preRes.ok) throw storageError();
    const pre = (await preRes.json()) as {
      files?: Array<{ uploadMode?: string }>;
    };
    const mode = pre.files?.[0]?.uploadMode;

    let commitLine: string;
    if (mode === "lfs") {
      const oid = await sha256Hex(body);
      const batchRes = await this.fetcher(
        `https://huggingface.co/datasets/${this.config.repo}.git/info/lfs/objects/batch`,
        {
          method: "POST",
          headers: {
            ...this.headers,
            "Content-Type": "application/vnd.git-lfs+json",
            Accept: "application/vnd.git-lfs+json",
          },
          body: JSON.stringify({
            operation: "upload",
            transfers: ["basic", "multipart"],
            objects: [{ oid, size: body.byteLength }],
            hash_algo: "sha256",
          }),
        },
      );
      if (!batchRes.ok) throw storageError();
      const batch = (await batchRes.json()) as {
        objects?: Array<{
          actions?: {
            upload?: { href: string; header?: Record<string, string> };
          };
        }>;
      };
      const uploadAction = batch.objects?.[0]?.actions?.upload;
      if (uploadAction?.href) {
        const putRes = await this.fetcher(uploadAction.href, {
          method: "PUT",
          headers: {
            ...(uploadAction.header ?? {}),
            "Content-Type": "application/octet-stream",
          },
          body,
        });
        if (!putRes.ok) throw storageError();
      }
      commitLine = JSON.stringify({
        key: "lfsFile",
        value: { path: hfPath, algo: "sha256", oid, size: body.byteLength },
      });
    } else {
      commitLine = JSON.stringify({
        key: "file",
        value: { path: hfPath, encoding: "base64", content: toBase64(body) },
      });
    }

    const ndjson = `${JSON.stringify({
      key: "header",
      value: { summary: `Upload ${hfPath}` },
    })}\n${commitLine}\n`;

    const commitRes = await this.fetcher(
      `https://huggingface.co/api/datasets/${this.config.repo}/commit/main`,
      {
        method: "POST",
        headers: { ...this.headers, "Content-Type": "application/x-ndjson" },
        body: ndjson,
      },
    );
    if (!commitRes.ok) throw storageError();
    return hfPath;
  }

  async download(
    key: string,
    range?: string,
  ): Promise<ReadableStream<Uint8Array>> {
    const res = await this.fetcher(
      `https://huggingface.co/datasets/${this.config.repo}/resolve/main/${encodePath(key)}`,
      {
        headers: {
          ...this.headers,
          ...(range ? { Range: range } : {}),
        },
        redirect: "follow",
      },
    );
    if (!res.ok && res.status !== 206) throw storageError();
    if (!res.body) throw storageError();
    return safeBody(res.body);
  }

  async delete(key: string): Promise<void> {
    const ndjson = `${JSON.stringify({
      key: "header",
      value: { summary: `Delete ${key}` },
    })}\n${JSON.stringify({
      key: "deletedFile",
      value: { path: key },
    })}\n`;
    const res = await this.fetcher(
      `https://huggingface.co/api/datasets/${this.config.repo}/commit/main`,
      {
        method: "POST",
        headers: { ...this.headers, "Content-Type": "application/x-ndjson" },
        body: ndjson,
      },
    );
    if (!res.ok && res.status !== 404) throw storageError();
  }
}
