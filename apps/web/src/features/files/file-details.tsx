import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  Trash2,
  RotateCw,
  Copy,
  ExternalLink,
  ArrowRightLeft,
  FolderInput,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Dialog } from "../../components/ui/dialog";
import { Select } from "../../components/ui/select";
import { FileBadge } from "./file-presentation";
import { providerLabels } from "../instances/instance-presentation";
import {
  copyToClipboard,
  formatBytes,
  formatTime,
  errorMessage,
} from "../../lib/utils";
import type { ApiClient } from "../../api/client";
import type { ApiNode } from "../../api/connection";
import type { Folder, Instance, VaultFile } from "../../api/types";
import { ImagePreview } from "./image-preview";
import {
  publicFileLink,
  publicImageLink,
  shortPublicLink,
} from "./public-link";
import { useAuth, type ConnectedNode } from "../auth/auth";

type LinkTab = "share" | "url" | "html" | "markdown" | "bbcode";
type LinkQuality = "preview" | "original";
const linkQualityKey = "fluxvault.link-quality";

function loadLinkQuality(): LinkQuality {
  try {
    return localStorage.getItem(linkQualityKey) === "original"
      ? "original"
      : "preview";
  } catch {
    return "preview";
  }
}

/** 在右侧详情栏紧凑展示文件预览、元信息、标签页式短链复制与操作 */
export function FileDetails({
  file,
  instance,
  node,
  client: overrideClient,
  onDeleted,
}: {
  file: VaultFile;
  instance?: Instance;
  node?: ApiNode;
  client?: ApiClient;
  onDeleted: () => void;
}) {
  const {
    client: activeClient,
    connection,
    connectedNodes,
    activeNode,
  } = useAuth();
  const client = overrideClient ?? activeClient;
  const currentNode = node ?? activeNode;
  const publicOrigin = node ? node.public : connection.public;
  const publicLink = publicFileLink(file, publicOrigin);
  const previewLink = publicImageLink(file, publicOrigin);
  const shortDownload = publicLink && shortPublicLink(file, publicLink);
  const shortPreview = previewLink && shortPublicLink(file, previewLink, "p");
  const imageShareLink = previewLink && shortPublicLink(file, previewLink, "i");
  const cache = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [migrateOpen, setMigrateOpen] = useState(false);
  const [moveFolderOpen, setMoveFolderOpen] = useState(false);
  const [linkQuality, setLinkQuality] = useState<LinkQuality>(loadLinkQuality);
  const [linkTab, setLinkTab] = useState<LinkTab>(
    imageShareLink ? "share" : "url",
  );

  const remove = useMutation({
    mutationFn: () => client.request(`/files/${file.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("文件记录已删除");
      setConfirm(false);
      void cache.invalidateQueries({ queryKey: ["files"] });
      onDeleted();
    },
    onError: (error) => {
      toast.error(errorMessage(error));
      void cache.invalidateQueries({ queryKey: ["files"] });
    },
  });

  const toggleVisibility = useMutation({
    mutationFn: () =>
      client.json<VaultFile>(`/files/${file.id}`, "PATCH", {
        visibility: file.visibility === "public" ? "private" : "public",
      }),
    onSuccess: (updated) => {
      toast.success(
        updated.visibility === "public" ? "已设为公开" : "已设为私有",
      );
      void cache.invalidateQueries({ queryKey: ["files"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const download = useMutation({
    mutationFn: () => client.download(file.id),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const previewUrl = shortPreview || previewLink;
  const originalUrl = shortDownload || publicLink;
  const isImage = Boolean(previewLink);
  const primaryUrl =
    isImage && linkQuality === "preview"
      ? previewUrl || originalUrl
      : originalUrl || previewUrl;
  const tabItems: Array<{ id: LinkTab; label: string; value: string }> = [];
  if (primaryUrl) {
    if (imageShareLink) {
      tabItems.push({ id: "share", label: "分享页", value: imageShareLink });
    }
    tabItems.push({ id: "url", label: "URL", value: primaryUrl });
    tabItems.push({
      id: "html",
      label: "HTML",
      value: isImage
        ? `<img src="${primaryUrl}" alt="${file.name}" />`
        : `<a href="${primaryUrl}">${file.name}</a>`,
    });
    tabItems.push({
      id: "markdown",
      label: "Markdown",
      value: isImage
        ? `![${file.name}](${primaryUrl})`
        : `[${file.name}](${primaryUrl})`,
    });
    tabItems.push({
      id: "bbcode",
      label: "BBCode",
      value: isImage
        ? `[img]${primaryUrl}[/img]`
        : `[url=${primaryUrl}]${file.name}[/url]`,
    });
  }
  const activeTabItem =
    tabItems.find((item) => item.id === linkTab) ?? tabItems[0] ?? null;
  const otherNodes = connectedNodes.filter(
    (item) => item.node.id !== currentNode?.id,
  );

  return (
    <div className="detail-compact">
      <div className="detail-hero">
        <div className="detail-hero-title">
          <h2>{file.name}</h2>
          <div className="detail-hero-badges">
            <FileBadge file={file} />
            {currentNode && (
              <span className="badge neutral">{currentNode.name}</span>
            )}
          </div>
        </div>
      </div>

      <ImagePreview file={file} client={client} />

      <dl className="detail-meta-grid">
        <div>
          <dt>文件 ID</dt>
          <dd className="mono copy-id">
            <span className="truncate" title={file.id}>
              {file.id}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="复制文件 ID"
              onClick={() => copyText(file.id, "文件 ID 已复制")}
            >
              <Copy />
            </button>
          </dd>
        </div>
        <div>
          <dt>大小</dt>
          <dd className="mono">{formatBytes(file.size)}</dd>
        </div>
        <div>
          <dt>存储实例</dt>
          <dd>{instance?.name ?? file.instance_id}</dd>
        </div>
        <div>
          <dt>存储源</dt>
          <dd>{instance ? providerLabels[instance.provider] : "未知"}</dd>
        </div>
        <div>
          <dt>可见性</dt>
          <dd>
            <button
              type="button"
              className="visibility-inline-btn"
              disabled={toggleVisibility.isPending}
              title="点击切换公开/私有"
              onClick={() => toggleVisibility.mutate()}
            >
              {file.visibility === "private"
                ? "私有 · 点击设为公开"
                : "公开 · 点击设为私有"}
            </button>
          </dd>
        </div>
        <div>
          <dt>创建时间</dt>
          <dd className="mono">{formatTime(file.created_at)}</dd>
        </div>
      </dl>

      {file.visibility === "public" && file.state === "ready" && (
        <div className="detail-links-group">
          {activeTabItem ? (
            <div className="link-switcher">
              {isImage && previewUrl && originalUrl && (
                <div className="link-quality-bar">
                  <span>链接指向</span>
                  <div
                    className="link-quality-switch"
                    role="group"
                    aria-label="链接图片尺寸"
                  >
                    {(
                      [
                        ["preview", "预览图"],
                        ["original", "原图"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={linkQuality === mode}
                        className={`link-quality-btn ${linkQuality === mode ? "is-active" : ""}`}
                        onClick={() => {
                          setLinkQuality(mode);
                          try {
                            localStorage.setItem(linkQualityKey, mode);
                          } catch {
                            /* 禁用存储时保留当前会话选择 */
                          }
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div
                className="link-tabs"
                role="tablist"
                aria-label="链接格式切换"
              >
                {tabItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTabItem.id === item.id}
                    className={`link-tab ${activeTabItem.id === item.id ? "is-active" : ""}`}
                    onClick={() => setLinkTab(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="link-input-row">
                <input
                  readOnly
                  aria-label={`${activeTabItem.label} 链接`}
                  value={activeTabItem.value}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`复制 ${activeTabItem.label}`}
                  onClick={() =>
                    copyText(
                      activeTabItem.value,
                      `${activeTabItem.label} 已复制`,
                    )
                  }
                >
                  <Copy />
                </Button>
              </div>
            </div>
          ) : (
            <p className="detail-help">
              尚未配置有效的公开访问地址，暂时无法生成直链。
            </p>
          )}
        </div>
      )}

      {file.state !== "ready" && (
        <div className="detail-warning">
          {file.state === "pending"
            ? "此文件尚未确认完成，当前不可下载。"
            : "文件仍处于删除中，可重新执行删除。"}
          {file.last_error && (
            <span className="error-code">错误代码：{file.last_error}</span>
          )}
        </div>
      )}

      <div className="detail-actions">
        {imageShareLink ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              window.open(imageShareLink, "_blank", "noopener,noreferrer")
            }
          >
            <ExternalLink />
            新窗口打开
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={file.state !== "ready" || download.isPending}
            onClick={() => download.mutate()}
          >
            <Download />
            {download.isPending ? "下载中…" : "下载文件"}
          </Button>
        )}
        {file.state === "ready" && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setMoveFolderOpen(true)}
          >
            <FolderInput />
            移动文件夹
          </Button>
        )}
        {otherNodes.length > 0 && file.state === "ready" && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setMigrateOpen(true)}
          >
            <ArrowRightLeft />
            迁移节点
          </Button>
        )}
        {file.state !== "pending" && (
          <Button
            variant={file.state === "deleting" ? "danger" : "secondary"}
            onClick={() => setConfirm(true)}
          >
            {file.state === "deleting" ? <RotateCw /> : <Trash2 />}
            {file.state === "deleting" ? "重试删除" : "删除"}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`删除 ${file.name}？`}
        description={
          instance?.provider === "telegram"
            ? "此操作移除元数据，Telegram 远端内容保留。文件记录无法恢复。"
            : "将先删除远端内容，再清理文件记录。此操作无法撤销。"
        }
        onConfirm={() => remove.mutate()}
        busy={remove.isPending}
      />

      <MigrateNodeDialog
        open={migrateOpen}
        onOpenChange={setMigrateOpen}
        file={file}
        sourceClient={client}
        targets={otherNodes}
        onMigrated={() => {
          void cache.invalidateQueries({ queryKey: ["files"] });
        }}
      />
      <MoveFolderDialog
        open={moveFolderOpen}
        onOpenChange={setMoveFolderOpen}
        file={file}
        client={client}
        onMoved={() => {
          void cache.invalidateQueries({ queryKey: ["files"] });
        }}
      />
    </div>
  );
}

function MigrateNodeDialog({
  open,
  onOpenChange,
  file,
  sourceClient,
  targets,
  onMigrated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: VaultFile;
  sourceClient: ApiClient;
  targets: ConnectedNode[];
  onMigrated: () => void;
}) {
  const [targetNodeId, setTargetNodeId] = useState(targets[0]?.node.id ?? "");
  const [instances, setInstances] = useState<Instance[]>([]);
  const [instanceId, setInstanceId] = useState("");
  const [deleteSource, setDeleteSource] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const activeTarget =
    targets.find((item) => item.node.id === targetNodeId) ?? targets[0];

  useEffect(() => {
    if (!open || !activeTarget) return;
    let cancelled = false;
    setError("");
    void activeTarget.client
      .request<{ items: Instance[] }>("/instances")
      .then((res) => {
        if (cancelled) return;
        const enabled = res.items.filter((i) => i.enabled);
        setInstances(enabled);
        setInstanceId(enabled[0]?.id ?? "");
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeTarget]);

  async function handleMigrate() {
    if (!activeTarget || !instanceId) {
      setError("请选择目标节点与可用存储实例");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const blob = await sourceClient.download(file.id);
      const qs = new URLSearchParams({
        name: file.name,
        instance_id: instanceId,
        visibility: file.visibility,
      });
      await activeTarget.client.request(`/files?${qs}`, {
        method: "POST",
        body: blob,
        headers: {
          "Content-Type": file.content_type || "application/octet-stream",
        },
      });
      if (deleteSource) {
        await sourceClient.request(`/files/${file.id}`, { method: "DELETE" });
      }
      toast.success(`已迁移到节点：${activeTarget.node.name}`);
      onOpenChange(false);
      onMigrated();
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
        if (!busy) onOpenChange(v);
      }}
      title={`迁移文件：${file.name}`}
      description="将文件从当前节点下载并上传到其他已连接节点。"
    >
      <div className="migrate-form">
        <label className="field-label">目标 API 节点</label>
        <Select
          label="目标 API 节点"
          value={activeTarget?.node.id ?? ""}
          onValueChange={(val) => setTargetNodeId(val)}
          items={targets.map((t) => ({
            value: t.node.id,
            label: t.node.name,
          }))}
        />
        <label className="field-label">目标存储实例</label>
        <Select
          label="目标存储实例"
          value={instanceId}
          onValueChange={setInstanceId}
          items={instances.map((i) => ({
            value: i.id,
            label: `${i.name}（${providerLabels[i.provider]}）`,
          }))}
        />
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={deleteSource}
            onChange={(e) => setDeleteSource(e.target.checked)}
            disabled={busy}
          />
          <span>迁移完成后删除原节点记录</span>
        </label>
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
          <Button
            type="button"
            disabled={busy || !instanceId}
            onClick={() => void handleMigrate()}
          >
            {busy ? "正在迁移…" : "开始迁移"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function MoveFolderDialog({
  open,
  onOpenChange,
  file,
  client,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: VaultFile;
  client: ApiClient;
  onMoved: () => void;
}) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [targetFolder, setTargetFolder] = useState(file.folder_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setTargetFolder(file.folder_id ?? "");
    setError("");
    void client
      .request<{ items: Folder[] }>("/folders")
      .then((res) => {
        if (!cancelled) setFolders(res.items);
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [open, client, file.folder_id]);

  async function handleMove() {
    setBusy(true);
    setError("");
    try {
      await client.json(`/files/${file.id}`, "PATCH", {
        folder_id: targetFolder || null,
      });
      toast.success("文件位置已更新");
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
        if (!busy) onOpenChange(v);
      }}
      title={`移动文件：${file.name}`}
      description="选择目标文件夹，或移回根目录。"
    >
      <div className="migrate-form">
        <label className="field-label">目标文件夹</label>
        <Select
          label="目标文件夹"
          value={targetFolder}
          onValueChange={setTargetFolder}
          items={[
            { value: "", label: "根目录" },
            ...folders.map((f) => ({ value: f.id, label: f.name })),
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
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void handleMove()}
          >
            {busy ? "正在移动…" : "确认移动"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function copyText(value: string, successMessage: string) {
  void copyToClipboard(value)
    .then(() => toast.success(successMessage))
    .catch((cause) => toast.error(errorMessage(cause)));
}
