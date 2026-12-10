import type { UploadMeta } from "../../modules/storage/repo";
import type { Adapter, DiscordConfig, Fetch } from "./model";
import { safeBody, storageError } from "./stream";

interface DiscordMessage {
  id?: string;
  channel_id?: string;
  attachments?: Array<{ id?: string; url?: string }>;
}

interface DiscordKey {
  c: string;
  m: string;
  a: string;
}

function parseDiscordKey(raw: string): DiscordKey {
  const parsed = JSON.parse(raw) as Partial<DiscordKey>;
  if (!parsed.c || !parsed.m || !parsed.a) throw storageError();
  return { c: parsed.c, m: parsed.m, a: parsed.a };
}

export class DiscordAdapter implements Adapter {
  constructor(
    private config: DiscordConfig,
    private fetcher: Fetch,
  ) {}

  private authHeaders(): Record<string, string> {
    if (this.config.bot_token) {
      return { Authorization: `Bot ${this.config.bot_token}` };
    }
    return {};
  }

  private get useBot() {
    return Boolean(this.config.bot_token && this.config.channel_id);
  }

  async upload(
    id: string,
    body: Uint8Array<ArrayBuffer>,
    meta?: UploadMeta,
  ): Promise<string> {
    const form = new FormData();
    const filename = (meta?.name || id).trim() || id;
    form.set(
      "files[0]",
      new Blob([body], { type: "application/octet-stream" }),
      filename,
    );
    const caption = [
      meta?.shareURL ? `url：${meta.shareURL}` : "",
      meta?.createdAt ? `创建日期：${meta.createdAt}` : "",
      `大小：${body.byteLength}`,
      meta?.name ? `文件名称：${meta.name}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (caption) {
      form.set("payload_json", JSON.stringify({ content: caption }));
    }

    const endpoint = this.useBot
      ? `https://discord.com/api/v10/channels/${encodeURIComponent(this.config.channel_id!)}/messages`
      : `${this.config.webhook_url!}?wait=true`;

    const res = await this.fetcher(endpoint, {
      method: "POST",
      headers: this.authHeaders(),
      body: form,
    });
    if (!res.ok) throw storageError();
    const msg = (await res.json()) as DiscordMessage;
    const attachment = msg.attachments?.[0];
    if (!msg.id || !msg.channel_id || !attachment?.id) throw storageError();
    return JSON.stringify({
      c: msg.channel_id,
      m: msg.id,
      a: attachment.id,
    } satisfies DiscordKey);
  }

  async download(
    key: string,
    range?: string,
  ): Promise<ReadableStream<Uint8Array>> {
    const ref = parseDiscordKey(key);
    const endpoint = this.useBot
      ? `https://discord.com/api/v10/channels/${encodeURIComponent(ref.c)}/messages/${encodeURIComponent(ref.m)}`
      : `${this.config.webhook_url!}/messages/${encodeURIComponent(ref.m)}`;

    const msgRes = await this.fetcher(endpoint, {
      headers: this.authHeaders(),
    });
    if (!msgRes.ok) throw storageError();
    const msg = (await msgRes.json()) as DiscordMessage;
    const att =
      msg.attachments?.find((item) => item.id === ref.a) ??
      msg.attachments?.[0];
    if (!att?.url) throw storageError();

    const fileRes = await this.fetcher(att.url, {
      headers: range ? { Range: range } : undefined,
    });
    if (!fileRes.ok && fileRes.status !== 206) throw storageError();
    if (!fileRes.body) throw storageError();
    return safeBody(fileRes.body);
  }

  async delete(key: string): Promise<void> {
    const ref = parseDiscordKey(key);
    const endpoint = this.useBot
      ? `https://discord.com/api/v10/channels/${encodeURIComponent(ref.c)}/messages/${encodeURIComponent(ref.m)}`
      : `${this.config.webhook_url!}/messages/${encodeURIComponent(ref.m)}`;
    const res = await this.fetcher(endpoint, {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok && res.status !== 404) throw storageError();
  }
}
