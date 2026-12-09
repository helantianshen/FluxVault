import { shareStatus, type Folder, type Share, type VaultFile } from "./model";
export const fileDTO = (f: VaultFile) => ({
  id: f.id,
  name: f.name,
  content_type: f.contentType,
  size: f.size,
  instance_id: f.instanceID,
  owner_id: f.ownerID,
  visibility: f.visibility,
  state: f.state,
  last_error: f.lastError,
  folder_id: f.folderID,
  created_at: f.createdAt,
  updated_at: f.updatedAt,
});
export const folderDTO = (f: Folder) => ({
  id: f.id,
  name: f.name,
  parent_id: f.parentID,
  owner_id: f.ownerID,
  created_at: f.createdAt,
  updated_at: f.updatedAt,
});
export const shareDTO = (s: Share) => ({
  id: s.id,
  code: s.code,
  title: s.title,
  file_ids: s.fileIDs,
  file_count: s.fileIDs.length,
  owner_id: s.ownerID,
  status: shareStatus(s),
  allow_video_play: s.allowVideoPlay,
  expires_at: s.expiresAt,
  revoked_at: s.revokedAt,
  created_at: s.createdAt,
  updated_at: s.updatedAt,
});
