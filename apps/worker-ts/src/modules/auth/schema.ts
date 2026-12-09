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
    .refine((value) => bytes(value) >= 12 && bytes(value) <= 72),
  role: z.enum(["admin", "member"]),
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
    .refine((value) => bytes(value) >= 12 && bytes(value) <= 72),
  reset: z.boolean().optional(),
});
