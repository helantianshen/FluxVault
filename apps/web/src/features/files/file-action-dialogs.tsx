import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { Folder, VaultFile } from "../../api/types";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { Select } from "../../components/ui/select";
import { errorMessage } from "../../lib/utils";
import type { MultiFileItem, MultiFolderItem } from "./queries";

export function RenameFileDialog({
  item,
  open,
  onOpenChange,
  onUpdated,
}: {
  item: MultiFileItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
}) {
  const [name, setName] = useState(item?.file.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open && item) {
      setName(item.file.name);
      setError("");
    }
  }, [open, item]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await item.client.json<VaultFile>(`/files/${item.file.id}`, "PATCH", {
        name: name.trim(),
      });
      toast.success(`已重命名为：${name.trim()}`);
      onOpenChange(false);
      onUpdated();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          if (!v) setError("");
          onOpenChange(v);
        }
      }}
      title="重命名文件"
      description={item ? `当前文件：${item.file.name}` : ""}
    >
      <form onSubmit={(e) => void submit(e)} className="migrate-form">
        <label className="field-label" htmlFor="rename-file-input">
          新文件名
        </label>
        <input
          id="rename-file-input"
          className="text-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="请输入新文件名"
          maxLength={255}
          required
          autoFocus
        />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            取消
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? "保存中..." : "确定"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function MoveFilesDialog({
  items,
  allFolders,
  open,
  onOpenChange,
  onMoved,
}: {
  items: MultiFileItem[];
  allFolders: MultiFolderItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMoved: () => void;
}) {
  const primaryNodeId = items[0]?.node.id ?? "";
  const sameNodeItems = items.filter((i) => i.node.id === primaryNodeId);
  const nodeFolders: Folder[] = allFolders
    .filter((f) => f.node.id === primaryNodeId)
    .map((f) => f.folder);

  const [targetFolderId, setTargetFolderId] = useState<string>("__root__");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open && items.length > 0) {
      setTargetFolderId(items[0].file.folder_id ?? "__root__");
      setError("");
    }
  }, [open, items]);

  const folderOptions = [
    { value: "__root__", label: "根目录" },
    ...nodeFolders.map((folder) => ({
      value: folder.id,
      label: folder.name,
    })),
  ];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sameNodeItems.length === 0) return;
    setBusy(true);
    setError("");
    const destFolderId = targetFolderId === "__root__" ? null : targetFolderId;
    try {
      for (const item of sameNodeItems) {
        await item.client.json<VaultFile>(`/files/${item.file.id}`, "PATCH", {
          folder_id: destFolderId,
        });
      }
      const skipped = items.length - sameNodeItems.length;
      toast.success(
        skipped > 0
          ? `已移动 ${sameNodeItems.length} 个文件（跳过 ${skipped} 个跨节点文件）`
          : `已移动 ${sameNodeItems.length} 个文件`,
      );
      onOpenChange(false);
      onMoved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          if (!v) setError("");
          onOpenChange(v);
        }
      }}
      title={
        sameNodeItems.length > 1
          ? `移动选中的 ${sameNodeItems.length} 个文件`
          : "移动文件"
      }
      description={
        sameNodeItems.length === 1
          ? `将「${sameNodeItems[0]?.file.name}」移动到目标文件夹。`
          : "选择要移动到的目标文件夹。"
      }
    >
      <form onSubmit={(e) => void submit(e)} className="migrate-form">
        <label className="field-label">目标文件夹</label>
        <Select
          label="目标文件夹"
          value={targetFolderId}
          onValueChange={setTargetFolderId}
          items={folderOptions}
        />
        {items.length > sameNodeItems.length && (
          <p className="muted-note">
            当前选择包含多个节点的文件，仅会移动同一节点（
            {sameNodeItems[0]?.node.name}）下的文件。
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            取消
          </Button>
          <Button type="submit" disabled={busy || sameNodeItems.length === 0}>
            {busy ? "移动中..." : "确定移动"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
