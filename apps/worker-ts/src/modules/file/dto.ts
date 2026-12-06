import type { Folder, VaultFile } from "./model";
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
