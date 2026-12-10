import { z } from "zod";
import type {
  DiscordConfig,
  GitHubConfig,
  HuggingFaceConfig,
  S3Config,
  TelegramConfig,
  WebDavConfig,
} from "./model";
import type { Provider } from "../../modules/storage/model";

export const objectID = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
const repositoryPart = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/);
const nonempty = z.string().refine((value) => value.trim().length > 0);
export const s3Config = z.strictObject({
  endpoint: z
    .string()
    .url()
    .refine((raw) => {
      const url = new URL(raw);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        url.pathname === "/"
      );
    })
    .transform((value) => value.replace(/\/$/, "")),
  region: nonempty,
  bucket: repositoryPart,
  access_key: nonempty,
  secret_key: nonempty,
  session_token: z.string().optional(),
  prefix: z
    .string()
    .regex(/^[A-Za-z0-9_/-]*$/)
    .default("")
    .transform((value) => value.replace(/^\/+|\/+$/g, "")),
}) satisfies z.ZodType<S3Config>;
export const githubConfig = z.strictObject({
  owner: repositoryPart,
  repo: repositoryPart,
  release_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  token: nonempty,
}) satisfies z.ZodType<GitHubConfig>;
export const telegramConfig = z.strictObject({
  bot_token: z.string().regex(/^[1-9][0-9]*:[A-Za-z0-9_-]+$/),
  chat_id: z.string().regex(/^-?[1-9][0-9]*$/),
}) satisfies z.ZodType<TelegramConfig>;

export const discordConfig = z
  .strictObject({
    webhook_url: z
      .string()
      .url()
      .refine((raw) => {
        const u = new URL(raw);
        return (
          u.protocol === "https:" &&
          (u.hostname === "discord.com" || u.hostname === "discordapp.com")
        );
      })
      .optional(),
    bot_token: z.string().min(10).optional(),
    channel_id: z
      .string()
      .regex(/^[1-9][0-9]*$/)
      .optional(),
  })
  .refine(
    (v) => Boolean(v.webhook_url) || Boolean(v.bot_token && v.channel_id),
    "请提供 webhook_url 或 bot_token + channel_id",
  ) satisfies z.ZodType<DiscordConfig>;

export const huggingfaceConfig = z.strictObject({
  token: nonempty,
  repo: z
    .string()
    .trim()
    .transform((v) =>
      v
        .replace(/^https?:\/\/huggingface\.co\/datasets\//, "")
        .replace(/\/+$/, ""),
    )
    .refine((v) => /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(v)),
  prefix: z
    .string()
    .regex(/^[A-Za-z0-9_/-]*$/)
    .default("")
    .transform((value) => value.replace(/^\/+|\/+$/g, "")),
}) satisfies z.ZodType<HuggingFaceConfig>;

export const webdavConfig = z
  .strictObject({
    base_url: z
      .string()
      .url()
      .refine((raw) => ["http:", "https:"].includes(new URL(raw).protocol))
      .transform((value) => value.replace(/\/+$/, "")),
    username: z.string().optional(),
    password: z.string().optional(),
    bearer_token: z.string().optional(),
    root_path: z
      .string()
      .regex(/^[A-Za-z0-9_/-]*$/)
      .default("")
      .transform((value) => value.replace(/^\/+|\/+$/g, "")),
  })
  .refine(
    (v) =>
      Boolean(v.bearer_token?.trim()) ||
      (v.username !== undefined && v.password !== undefined),
    "请提供 bearer_token 或 username + password",
  ) satisfies z.ZodType<WebDavConfig>;

const providerEnum = z.enum([
  "s3",
  "github",
  "telegram",
  "discord",
  "huggingface",
  "webdav",
]);

export const remoteLocatorV1 = z.strictObject({
  v: z.literal(1),
  provider: providerEnum,
  instance: z.string().min(1),
  target: z.string().min(1),
  key: z.string().min(1),
});

export const remoteLocatorV2 = z.strictObject({
  v: z.literal(2),
  provider: providerEnum,
  instance: z.string().min(1),
  target: z.string().min(1),
  parts: z
    .array(
      z.strictObject({
        key: z.string().min(1),
        size: z.number().int().nonnegative(),
      }),
    )
    .min(1),
});

export const remoteLocator = z.union([remoteLocatorV1, remoteLocatorV2]);

export function validateProviderConfig(provider: Provider, value: unknown) {
  switch (provider) {
    case "s3":
      s3Config.parse(value);
      return;
    case "github":
      githubConfig.parse(value);
      return;
    case "telegram":
      telegramConfig.parse(value);
      return;
    case "discord":
      discordConfig.parse(value);
      return;
    case "huggingface":
      huggingfaceConfig.parse(value);
      return;
    case "webdav":
      webdavConfig.parse(value);
      return;
  }
}
