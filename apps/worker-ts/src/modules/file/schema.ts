import { z } from "zod";
import { bytes } from "../../httpx/validation";
export const uploadQuery = z.strictObject({
  name: z.string(),
  instance_id: z.string(),
  visibility: z.enum(["private", "public"]).default("private"),
  folder_id: z.string().optional(),
});
export const downloadQuery = z.strictObject({
  mode: z.enum(["auto", "direct", "proxy"]).default("auto"),
});
export const fileFilterSchema = z.strictObject({
  q: z
    .string()
    .refine((s) => bytes(s) <= 50)
    .default(""),
  state: z.enum(["pending", "ready", "deleting"]).optional(),
  visibility: z.enum(["private", "public"]).optional(),
  instance_id: z.string().optional(),
  folder_id: z.string().optional(),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .default(50),
  offset: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(100000))
    .default(0),
  sort: z
    .enum([
      "created_desc",
      "created_asc",
      "name_asc",
      "name_desc",
      "size_desc",
      "size_asc",
    ])
    .default("created_desc"),
});
export const moveFileSchema = z.strictObject({
  name: z.string().optional(),
  folder_id: z.string().uuid().nullable().optional(),
  visibility: z.enum(["private", "public"]).optional(),
});
export const folderFilterSchema = z.strictObject({
  parent_id: z.string().optional(),
});
export const createFolderSchema = z.strictObject({
  name: z.string(),
  parent_id: z.string().uuid().nullable().optional(),
});
export const updateFolderSchema = z.strictObject({
  name: z.string().optional(),
  parent_id: z.string().uuid().nullable().optional(),
});
export const createShareSchema = z.strictObject({
  title: z.string().max(200).optional(),
  file_ids: z.array(z.string().uuid()).min(1).max(50),
  expires_at: z.string().datetime().nullable().optional(),
  allow_video_play: z.boolean().optional(),
});
export const updateShareSchema = z.strictObject({
  title: z.string().min(1).max(200).optional(),
  expires_at: z.string().datetime().nullable().optional(),
  allow_video_play: z.boolean().optional(),
  revoked: z.boolean().optional(),
});
