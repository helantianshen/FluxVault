import type { ObjectStore, UploadMeta } from "../../modules/storage/repo";
import type { Instance, Locator } from "../../modules/storage/model";
import { Fault } from "../../fault";
import {
  discordConfig,
  githubConfig,
  huggingfaceConfig,
  objectID,
  remoteLocator,
  s3Config,
  telegramConfig,
  webdavConfig,
} from "./config";
import type { Binding, Fetch, SecretResolver } from "./model";
import { MAX_UPLOAD_BYTES } from "./model";
import { S3Adapter } from "./s3";
import { GitHubAdapter } from "./github";
import { TelegramAdapter } from "./telegram";
import { DiscordAdapter } from "./discord";
import { HuggingFaceAdapter } from "./huggingface";
import { WebDavAdapter } from "./webdav";
import { readUpload, safeBody, storageError, timedFetch } from "./stream";

export interface PartRef {
  key: string;
  size: number;
}

export class ProviderObjects implements ObjectStore {
  private fetcher: Fetch;
  constructor(
    private secrets: SecretResolver,
    fetcher: Fetch = globalThis.fetch,
    private decrypt?: (encoded: string) => Promise<string>,
    private maxUploadBytes: number = MAX_UPLOAD_BYTES,
  ) {
    this.fetcher = timedFetch(fetcher);
  }
  async resolve(instance: Instance): Promise<Binding> {
    if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(instance.secretRef))
      throw storageError();
    const raw =
      instance.credentialsEnc && this.decrypt
        ? await this.decrypt(instance.credentialsEnc)
        : this.secrets(instance.secretRef);
    if (!raw || raw.length > 16384) throw storageError();
    const value: unknown = JSON.parse(raw);
    switch (instance.provider) {
      case "s3": {
        const config = s3Config.parse(value);
        return {
          adapter: new S3Adapter(config, this.fetcher),
          target: `${config.endpoint}/${config.bucket}/${config.prefix}`,
        };
      }
      case "github": {
        const config = githubConfig.parse(value);
        return {
          adapter: new GitHubAdapter(config, this.fetcher),
          target: `${config.owner}/${config.repo}/${config.release_id}`,
        };
      }
      case "telegram": {
        const config = telegramConfig.parse(value);
        return {
          adapter: new TelegramAdapter(config, this.fetcher),
          target: `${config.bot_token.split(":")[0]}/${config.chat_id}`,
        };
      }
      case "discord": {
        const config = discordConfig.parse(value);
        return {
          adapter: new DiscordAdapter(config, this.fetcher),
          target: config.channel_id
            ? `bot/${config.channel_id}`
            : `wh/${config.webhook_url!.slice(-16)}`,
        };
      }
      case "huggingface": {
        const config = huggingfaceConfig.parse(value);
        return {
          adapter: new HuggingFaceAdapter(config, this.fetcher),
          target: `${config.repo}/${config.prefix}`,
        };
      }
      case "webdav": {
        const config = webdavConfig.parse(value);
        return {
          adapter: new WebDavAdapter(config, this.fetcher),
          target: `${config.base_url}/${config.root_path}`,
        };
      }
      default:
        throw storageError();
    }
  }
  private async locate(instance: Instance, locator: Locator) {
    const binding = await this.resolve(instance);
    if (locator.objectKey.length > 131072) throw storageError();
    const remote = remoteLocator.parse(JSON.parse(locator.objectKey));
    if (
      remote.provider !== instance.provider ||
      remote.instance !== instance.id ||
      remote.target !== binding.target
    )
      throw storageError();
    return { ...binding, remote };
  }
  async upload(
    instance: Instance,
    id: string,
    body: ReadableStream<Uint8Array>,
    meta?: UploadMeta,
  ) {
    try {
      objectID.parse(id);
      const { adapter, target } = await this.resolve(instance);
      const limit =
        this.maxUploadBytes <= 0
          ? Number.MAX_SAFE_INTEGER
          : this.maxUploadBytes;
      const bytes = await readUpload(body, limit);
      const key = await adapter.upload(id, bytes, meta);
      if (!key) throw storageError();
      return {
        locator: {
          objectKey: JSON.stringify({
            v: 1,
            provider: instance.provider,
            instance: instance.id,
            target,
            key,
          }),
        },
        size: bytes.byteLength,
      };
    } catch (error) {
      if (!body.locked) await body.cancel().catch(() => {});
      if (error instanceof Fault && error.code === "payload_too_large")
        throw error;
      throw storageError();
    }
  }
  async uploadPart(
    instance: Instance,
    partId: string,
    bytes: Uint8Array<ArrayBuffer>,
    meta?: UploadMeta,
  ): Promise<{ key: string; size: number }> {
    try {
      objectID.parse(partId);
      const { adapter } = await this.resolve(instance);
      const key = await adapter.upload(partId, bytes, meta);
      if (!key) throw storageError();
      return { key, size: bytes.byteLength };
    } catch {
      throw storageError();
    }
  }
  async buildMultiPartLocator(
    instance: Instance,
    parts: PartRef[],
  ): Promise<Locator> {
    const { target } = await this.resolve(instance);
    return {
      objectKey: JSON.stringify({
        v: 2,
        provider: instance.provider,
        instance: instance.id,
        target,
        parts,
      }),
    };
  }
  async deleteRawKeys(instance: Instance, keys: string[]) {
    if (instance.provider === "telegram") return;
    try {
      const { adapter } = await this.resolve(instance);
      for (const key of keys) {
        await adapter.delete(key).catch(() => {});
      }
    } catch {
      // ignore cleanup failures on abort
    }
  }
  async download(instance: Instance, locator: Locator) {
    try {
      const { adapter, remote } = await this.locate(instance, locator);
      if (remote.v === 1) {
        return safeBody(await adapter.download(remote.key));
      }
      const parts = remote.parts;
      let index = 0;
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          while (true) {
            if (!reader) {
              if (index >= parts.length) {
                controller.close();
                return;
              }
              const stream = await adapter.download(parts[index]!.key);
              reader = stream.getReader();
            }
            const { done, value } = await reader.read();
            if (done) {
              reader.releaseLock();
              reader = null;
              index++;
              continue;
            }
            if (value) {
              controller.enqueue(value);
              return;
            }
          }
        },
        async cancel() {
          if (reader) {
            await reader.cancel().catch(() => {});
          }
        },
      });
    } catch {
      throw storageError();
    }
  }
  async delete(instance: Instance, locator: Locator) {
    if (instance.provider === "telegram") return;
    try {
      const { adapter, remote } = await this.locate(instance, locator);
      if (remote.v === 1) {
        await adapter.delete(remote.key);
        return;
      }
      for (const part of remote.parts) {
        await adapter.delete(part.key);
      }
    } catch {
      throw storageError();
    }
  }
}
