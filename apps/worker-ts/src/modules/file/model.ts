import type { Locator } from "../storage/model";
export type FileState = "pending" | "ready" | "deleting";
export type Visibility = "private" | "public";
export interface VaultFile {
  id: string;
  name: string;
  contentType: string;
  size: number;
  instanceID: string;
  ownerID: string;
  visibility: Visibility;
  state: FileState;
  locator: Locator | null;
  lastError: string;
  folderID: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Folder {
  id: string;
  name: string;
  parentID: string | null;
  ownerID: string;
  createdAt: string;
  updatedAt: string;
}
export type ShareStatus = "active" | "expired" | "revoked";
export interface Share {
  id: string;
  code: string;
  title: string;
  fileIDs: string[];
  ownerID: string;
  allowVideoPlay: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export function shareStatus(share: Share, now = new Date()): ShareStatus {
  if (share.revokedAt) return "revoked";
  if (share.expiresAt && now.getTime() >= Date.parse(share.expiresAt))
    return "expired";
  return "active";
}
export type FileSort =
  | "created_desc"
  | "created_asc"
  | "name_asc"
  | "name_desc"
  | "size_desc"
  | "size_asc";
export interface FileFilter {
  q: string;
  state?: FileState;
  visibility?: Visibility;
  instanceID?: string;
  folderID?: string;
  ownerID?: string;
  sort?: FileSort;
  limit: number;
  offset: number;
}
export interface FilePage {
  items: VaultFile[];
  total: number;
  limit: number;
  offset: number;
}

export interface Upload {
  name: string;
  instanceID: string;
  visibility: Visibility;
  contentType: string;
  baseURL?: string;
  folderID?: string | null;
  body: ReadableStream<Uint8Array>;
}

/** 图片转换端口，输出仅包含已识别且支持预览的位图 */
export type ImagePreviewer = (
  body: ReadableStream<Uint8Array>,
  edge: number,
) => Promise<{ bytes: Uint8Array; type: string }>;
