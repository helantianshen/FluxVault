export const MAX_UPLOAD_BYTES = 50 << 20;
export const REQUEST_TIMEOUT_MS = 120_000;
export type SecretResolver = (name: string) => string | undefined;
export type Fetch = typeof globalThis.fetch;

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  access_key: string;
  secret_key: string;
  session_token?: string;
  prefix: string;
}
export interface GitHubConfig {
  owner: string;
  repo: string;
  release_id: number;
  token: string;
}
export interface TelegramConfig {
  bot_token: string;
  chat_id: string;
}
export interface DiscordConfig {
  webhook_url?: string;
  bot_token?: string;
  channel_id?: string;
}
export interface HuggingFaceConfig {
  token: string;
  repo: string;
  prefix: string;
}
export interface WebDavConfig {
  base_url: string;
  username?: string;
  password?: string;
  bearer_token?: string;
  root_path: string;
}
import type { UploadMeta } from "../../modules/storage/repo";

export interface Adapter {
  upload(
    id: string,
    body: Uint8Array<ArrayBuffer>,
    meta?: UploadMeta,
  ): Promise<string>;
  download(key: string): Promise<ReadableStream<Uint8Array>>;
  delete(key: string): Promise<void>;
}
export interface Binding {
  adapter: Adapter;
  target: string;
}
