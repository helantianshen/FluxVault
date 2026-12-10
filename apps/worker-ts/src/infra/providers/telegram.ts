import { Api, InputFile } from "grammy/web";
import type { UploadMeta } from "../../modules/storage/repo";
import type { Adapter, Fetch, TelegramConfig } from "./model";
import { getBody, storageError } from "./stream";

function formatTelegramSize(size: number) {
  if (size < 1024) return `${size} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = size / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value.toFixed(1)} ${units[index]}`;
}

function formatCstTime(iso: string) {
  const ms = Date.parse(iso);
  const target = new Date(
    (Number.isFinite(ms) ? ms : Date.now()) + 8 * 3600 * 1000,
  );
  return target.toISOString().slice(0, 19).replace("T", " ");
}

function buildTelegramCaption(
  id: string,
  size: number,
  meta?: UploadMeta,
): string {
  const url = meta?.shareURL || `/api/v1/files/${id}/content`;
  const created = formatCstTime(meta?.createdAt ?? new Date().toISOString());
  const name = meta?.name || id;
  const text = `url：${url}\n创建日期：${created}\n大小：${formatTelegramSize(size)}\n文件名称：${name}`;
  return text.length > 1024 ? text.slice(0, 1024) : text;
}

function extractTelegramFileID(result: {
  video?: { file_id?: string };
  document?: { file_id?: string };
  animation?: { file_id?: string };
  sticker?: { file_id?: string };
  photo?: Array<{ file_id?: string }>;
}): string | undefined {
  return (
    result.video?.file_id ??
    result.document?.file_id ??
    result.animation?.file_id ??
    result.sticker?.file_id ??
    result.photo?.[result.photo.length - 1]?.file_id
  );
}

export class TelegramAdapter implements Adapter {
  private client: Api;
  constructor(
    private config: TelegramConfig,
    private fetcher: Fetch,
  ) {
    this.client = new Api(config.bot_token, {
      fetch: fetcher,
      timeoutSeconds: 120,
    });
  }
  async upload(id: string, body: Uint8Array<ArrayBuffer>, meta?: UploadMeta) {
    const caption = buildTelegramCaption(id, body.byteLength, meta);
    const rawName = meta?.name ?? "";
    const dot = rawName.lastIndexOf(".");
    const ext =
      dot > 0 && rawName.length - dot <= 12
        ? rawName.slice(dot).toLowerCase()
        : "";
    const filename = `${id}${ext}`;
    const isVideo = [".mp4", ".mov", ".m4v", ".webm"].includes(ext);
    if (isVideo) {
      const result = await this.client.sendVideo(
        this.config.chat_id,
        new InputFile(body, filename),
        {
          supports_streaming: true,
          disable_notification: true,
          caption,
        },
      );
      const fileID = extractTelegramFileID(result);
      if (!fileID) throw storageError();
      return fileID;
    }
    const result = await this.client.sendDocument(
      this.config.chat_id,
      new InputFile(body, filename),
      {
        disable_notification: true,
        caption,
      },
    );
    const fileID = extractTelegramFileID(result);
    if (!fileID) throw storageError();
    return fileID;
  }
  async download(key: string) {
    const file = await this.client.getFile(key);
    const path = file.file_path;
    if (
      !path ||
      path.startsWith("/") ||
      path
        .split("/")
        .some((part) => part === ".." || part === "." || part === "") ||
      /[?%#\\\r\n]/.test(path)
    )
      throw storageError();
    // 每次下载重新取路径，带 Token 的 URL 只用于服务端请求
    return getBody(
      this.fetcher,
      `https://api.telegram.org/file/bot${this.config.bot_token}/${path}`,
    );
  }
  async delete() {}
}
