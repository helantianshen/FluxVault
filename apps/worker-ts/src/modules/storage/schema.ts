import { z } from "zod";
import { name } from "../../httpx/validation";
const credentialsSchema = z.record(z.string(), z.unknown());

export const createInstanceSchema = z
  .strictObject({
    name,
    provider: z.enum([
      "s3",
      "telegram",
      "github",
      "discord",
      "huggingface",
      "webdav",
    ]),
    secret_ref: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]{0,63}$/)
      .optional(),
    private_supported: z.boolean(),
    credentials: credentialsSchema.optional(),
  })
  .refine(
    (v) =>
      Boolean(v.secret_ref) ||
      Boolean(v.credentials && Object.keys(v.credentials).length > 0),
    "请填写 Secret 引用或存储凭据",
  );
export const updateInstanceSchema = z
  .strictObject({
    name: name.optional(),
    enabled: z.boolean().optional(),
    credentials: credentialsSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0);
