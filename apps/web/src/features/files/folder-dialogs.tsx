import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { Folder } from "../../api/types";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { Select } from "../../components/ui/select";
import { errorMessage } from "../../lib/utils";
import type { ConnectedNode } from "../auth/auth";
import type { MultiFolderItem } from "./queries";

export function CreateFolderDialog({
  open,
  onOpenChange,
  connectedNodes,
  defaultNodeId,
  parentId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connectedNodes: ConnectedNode[];
  defaultNodeId: string;
  parentId: string | null;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [nodeId, setNodeId] = useState(defaultNodeId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const activeTarget =
    connectedNodes.find((n) => n.node.id === nodeId) ?? connectedNodes[0];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!activeTarget || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await activeTarget.client.json("/folders", "POST", {
        name: name.trim(),
        parent_id: parentId,
      });
      toast.success(`已创建文件夹：${name.trim()}`);
      setName("");
      onOpenChange(false);
      onCreated();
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
          if (!v) {
            setName("");
            setError("");
          }
          onOpenChange(v);
        }
      }}
      title="新建文件夹"
      description={
        parentId ? "在当前文件夹下创建子文件夹。" : "在根目录创建文件夹。"
      }
    >
      <form onSubmit={(e) => void submit(e)} className="migrate-form">
        {!parentId && connectedNodes.length > 1 && (
          <>
            <label className="field-label">所属 API 节点</label>
            <Select
              label="所属 API 节点"
              value={activeTarget?.node.id ?? ""}
              onValueChange={setNodeId}
              items={connectedNodes.map((n) => ({
                value: n.node.id,
                label: n.node.name,
              }))}
            />
          </>
        )}
        <label className="field-label" htmlFor="new-folder-name">
          文件夹名称
        </label>
        <input
          id="new-folder-name"
          type="text"
          required
          placeholder="例如：项目素材"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? "创建中…" : "创建"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function EditFolderDialog({
  item,
  allNodeFolders,
  open,
  onOpenChange,
  onUpdated,
}: {
  item: MultiFolderItem | null;
  allNodeFolders: Folder[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
}) {
  return (
    <Dialog
      open={open && item !== null}
      onOpenChange={onOpenChange}
      title={item ? `编辑文件夹：${item.folder.name}` : "编辑文件夹"}
      description="重命名或移动到其他父文件夹。"
    >
      {open && item && (
        <EditFolderForm
          item={item}
          allNodeFolders={allNodeFolders}
          close={() => onOpenChange(false)}
          onUpdated={onUpdated}
        />
      )}
    </Dialog>
  );
}

function EditFolderForm({
  item,
  allNodeFolders,
  close,
  onUpdated,
}: {
  item: MultiFolderItem;
  allNodeFolders: Folder[];
  close: () => void;
  onUpdated: () => void;
}) {
  const [name, setName] = useState(item.folder.name);
  const [parentId, setParentId] = useState(item.folder.parent_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 排除自身与所有后代目录，避免出现循环
  const descendants = new Set<string>([item.folder.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of allNodeFolders) {
      if (
        f.parent_id &&
        descendants.has(f.parent_id) &&
        !descendants.has(f.id)
      ) {
        descendants.add(f.id);
        changed = true;
      }
    }
  }
  const parentOptions = allNodeFolders.filter((f) => !descendants.has(f.id));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await item.client.json(`/folders/${item.folder.id}`, "PATCH", {
        name: name.trim(),
        parent_id: parentId || null,
      });
      toast.success("文件夹已更新");
      close();
      onUpdated();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="migrate-form">
      <label className="field-label" htmlFor="edit-folder-name">
        文件夹名称
      </label>
      <input
        id="edit-folder-name"
        type="text"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        disabled={busy}
      />
      <label className="field-label">所在位置</label>
      <Select
        label="所在位置"
        value={parentId}
        onValueChange={setParentId}
        items={[
          { value: "", label: "根目录" },
          ...parentOptions.map((f) => ({ value: f.id, label: f.name })),
        ]}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={close}
        >
          取消
        </Button>
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? "保存中…" : "保存"}
        </Button>
      </div>
    </form>
  );
}
