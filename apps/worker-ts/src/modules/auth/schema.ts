import { z } from "zod";
import { bytes } from "../../httpx/validation";
export const loginSchema = z.strictObject({
  username: z
    .string()
    .min(1)
    .refine((s) => bytes(s) <= 120),
  password: z
    .string()
    .min(1)
    .refine((s) => bytes(s) <= 72),
});

const userScopeEnum = z.enum(["read", "upload", "delete", "share"]);

export const userSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .refine(
      (value) =>
        bytes(value) >= 1 && bytes(value) <= 120 && !/\p{Cc}/u.test(value),
    ),
  password: z
    .string()
    .refine((value) => bytes(value) >= 8 && bytes(value) <= 72),
  role: z.enum(["admin", "member"]),
  scopes: z.array(userScopeEnum).optional(),
  allowed_instances: z.array(z.string().min(1)).nullable().optional(),
  instance_scopes: z
    .record(z.string().min(1), z.array(userScopeEnum))
    .nullable()
    .optional(),
  disabled: z.boolean().optional(),
});

export const updateUserSchema = z
  .strictObject({
    password: z
      .string()
      .refine((value) => bytes(value) >= 8 && bytes(value) <= 72)
      .optional(),
    role: z.enum(["admin", "member"]).optional(),
    scopes: z.array(userScopeEnum).optional(),
    allowed_instances: z.array(z.string().min(1)).nullable().optional(),
    instance_scopes: z
      .record(z.string().min(1), z.array(userScopeEnum))
      .nullable()
      .optional(),
    disabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0);

export const changePasswordSchema = z.strictObject({
  current_password: z
    .string()
    .min(1)
    .refine((value) => bytes(value) <= 72),
  new_password: z
    .string()
    .refine((value) => bytes(value) >= 8 && bytes(value) <= 72),
});

export const pairStatusSchema = z.strictObject({
  api_key: z.string().min(1).max(256),
});

export const pairSyncSchema = z.strictObject({
  api_key: z.string().min(1).max(256),
  username: z
    .string()
    .trim()
    .refine(
      (value) =>
        bytes(value) >= 1 && bytes(value) <= 120 && !/\p{Cc}/u.test(value),
    ),
  password: z
    .string()
    .refine((value) => bytes(value) >= 8 && bytes(value) <= 72),
  reset: z.boolean().optional(),
});
