import type { FileFilter, FilePage, Folder, VaultFile } from "./model";
import type { Locator } from "../storage/model";
export interface FileRepository {
  createFile(file: VaultFile): Promise<void>;
  findFile(id: string): Promise<VaultFile>;
  listFiles(filter: FileFilter): Promise<FilePage>;
  completeFile(id: string, locator: Locator, size: number): Promise<VaultFile>;
  recordFailure(id: string, code: string): Promise<void>;
  beginDelete(id: string): Promise<VaultFile>;
  removeFile(id: string): Promise<void>;
  updateFile(
    id: string,
    patch: {
      setFolder?: boolean;
      folderID?: string | null;
      visibility?: "private" | "public";
    },
  ): Promise<VaultFile>;
  listFolders(parentFilter: string, ownerID?: string): Promise<Folder[]>;
  findFolder(id: string): Promise<Folder>;
  createFolder(folder: Folder): Promise<void>;
  updateFolder(
    id: string,
    patch: { name?: string; setParent?: boolean; parentID?: string | null },
  ): Promise<Folder>;
  deleteFolder(id: string): Promise<void>;
}
