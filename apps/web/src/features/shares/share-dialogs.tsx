import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { Share } from "../../api/types";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { Select } from "../../components/ui/select";
import { errorMessage } from "../../lib/utils";
import type { ConnectedNode } from "../auth/auth";
import type { MultiFileItem } from "../files/queries";

export type ExpiryPreset = "forever" | "1h" | "24h" | "7d" | "30d" | "custom";

const expiryOptions: Array<{ value: ExpiryPreset; label: string }> = [
  { value: "forever", label: "永久有效" },
  { value: "1h", label: "1 小时" },
  { value: "24h", label: "24 小时（1 天）" },
  { value: "7d", label: "7 天" },
  { value: "30d", label: "30 天" },
  { value: "custom", label: "自定义到期时间" },
];

function computeExpiresAt(
  preset: ExpiryPreset,
  customLocal: string,
): string | null {
  const now = Date.now();
  switch (preset) {
    case "forever":
      return null;
    case "1h":
      return new Date(now + 3600 * 1000).toISOString();
    case "24h":
      return new Date(now + 24 * 3600 * 1000).toISOString();
    case "7d":
      return new Date(now + 7 * 24 * 3600 * 1000).toISOString();
    case "30d":
      return new Date(now + 30 * 24 * 3600 * 1000).toISOString();
    case "custom": {
      if (!customLocal) throw new Error("请选择自定义到期时间");
      const ms = Date.parse(customLocal);
      if (!Number.isFinite(ms) || ms <= now) {
        throw new Error("到期时间必须晚于当前时间");
      }
      return new Date(ms).toISOString();
    }
  }
}

function toLocalDateTimeInput(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 24 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fallback below */
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  return ok;
}

export function CreateShareDialog({
  items,
  open,
  onOpenChange,
  onCreated,
}: {
  items: MultiFileItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}) {
  const readyPublic = items.filter(
    (item) => item.file.visibility === "public" && item.file.state === "ready",
  );
  const primaryNode = readyPublic[0]?.node;
  const sameNodeFiles = primaryNode
    ? readyPublic.filter((item) => item.node.id === primaryNode.id)
    : [];
  const hasVideo = sameNodeFiles.some(
    (item) =>
      item.file.content_type.startsWith("video/") ||
      /\.(mp4|webm|mov|m4v|ogg)$/i.test(item.file.name),
  );

  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState<ExpiryPreset>("forever");
  const [allowVideoPlay, setAllowVideoPlay] = useState(true);
  const [customTime, setCustomTime] = useState(() =>
    toLocalDateTimeInput(null),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      const first = sameNodeFiles[0]?.file.name ?? "";
      setTitle(
        sameNodeFiles.length <= 1
          ? first
          : `${first} 等 ${sameNodeFiles.length} 个文件`,
      );
      setPreset("forever");
      setAllowVideoPlay(true);
      setCustomTime(toLocalDateTimeInput(null));
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!primaryNode || sameNodeFiles.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const expiresAt = computeExpiresAt(preset, customTime);
      const client = sameNodeFiles[0].client;
      const share = await client.json<Share>("/shares", "POST", {
        title: title.trim() || undefined,
        file_ids: sameNodeFiles.map((item) => item.file.id),
        expires_at: expiresAt,
        allow_video_play: allowVideoPlay,
      });
      const publicOrigin = primaryNode.public || primaryNode.admin;
      const url = new URL(`/g/${share.code}`, publicOrigin).href;
      const copied = await copyText(url);
      toast.success(copied ? "已生成并复制分享链接" : `分享链接已生成：${url}`);
      onOpenChange(false);
      onCreated?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const skipped = items.length - sameNodeFiles.length;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          if (!v) setError("");
          onOpenChange(v);
        }
      }}
      title="创建分享链接"
      description={
        sameNodeFiles.length > 0
          ? `将分享 ${sameNodeFiles.length} 个公开文件，可在「分享管理」随时修改有效期或停止分享。`
          : "当前所选文件均为私有或未就绪，请先设为公开后再分享。"
      }
    >
      <form onSubmit={(e) => void submit(e)} className="migrate-form">
        {sameNodeFiles.length > 0 && (
          <>
            <label className="field-label" htmlFor="share-title-input">
              分享名称
            </label>
            <input
              id="share-title-input"
              className="text-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="输入分享标题"
              maxLength={200}
            />
            <label className="field-label">有效期</label>
            <Select
              label="有效期"
              value={preset}
              onValueChange={(v) => setPreset(v as ExpiryPreset)}
              items={expiryOptions}
            />
            {preset === "custom" && (
              <>
                <label className="field-label" htmlFor="share-custom-exp">
                  到期时间
                </label>
                <input
                  id="share-custom-exp"
                  type="datetime-local"
                  className="text-input"
                  value={customTime}
                  onChange={(e) => setCustomTime(e.target.value)}
                  required
                />
              </>
            )}
            {hasVideo && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={allowVideoPlay}
                  onChange={(e) => setAllowVideoPlay(e.target.checked)}
                />
                允许在分享页直接播放视频（取消勾选则仅允许下载）
              </label>
            )}
            {skipped > 0 && (
              <p className="muted-note">
                已跳过 {skipped} 个私有、未就绪或跨节点文件。
              </p>
            )}
          </>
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
          <Button type="submit" disabled={busy || sameNodeFiles.length === 0}>
            {busy ? "生成中..." : "生成并复制链接"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export interface MultiShareItem {
  key: string;
  share: Share;
  node: ConnectedNode["node"];
  client: ConnectedNode["client"];
}

export function EditShareExpiryDialog({
  item,
  open,
  onOpenChange,
  onUpdated,
}: {
  item: MultiShareItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
}) {
  const [title, setTitle] = useState(item?.share.title ?? "");
  const [preset, setPreset] = useState<ExpiryPreset>("forever");
  const [allowVideoPlay, setAllowVideoPlay] = useState(
    item?.share.allow_video_play ?? true,
  );
  const [customTime, setCustomTime] = useState(() =>
    toLocalDateTimeInput(null),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open && item) {
      setTitle(item.share.title);
      setAllowVideoPlay(item.share.allow_video_play);
      if (item.share.expires_at) {
        setPreset("custom");
        setCustomTime(toLocalDateTimeInput(item.share.expires_at));
      } else {
        setPreset("forever");
        setCustomTime(toLocalDateTimeInput(null));
      }
      setError("");
    }
  }, [open, item]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || !title.trim()) return;
    setBusy(true);
    setError("");
    try {
      const expiresAt = computeExpiresAt(preset, customTime);
      await item.client.json<Share>(`/shares/${item.share.id}`, "PATCH", {
        title: title.trim(),
        expires_at: expiresAt,
        allow_video_play: allowVideoPlay,
      });
      toast.success("分享设置已更新");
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
      title="修改分享设置"
      description={item ? `分享短码：${item.share.code}` : ""}
    >
      <form onSubmit={(e) => void submit(e)} className="migrate-form">
        <label className="field-label" htmlFor="edit-share-title">
          分享名称
        </label>
        <input
          id="edit-share-title"
          className="text-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
        />
        <label className="field-label">有效期</label>
        <Select
          label="有效期"
          value={preset}
          onValueChange={(v) => setPreset(v as ExpiryPreset)}
          items={expiryOptions}
        />
        {preset === "custom" && (
          <>
            <label className="field-label" htmlFor="edit-share-exp">
              到期时间
            </label>
            <input
              id="edit-share-exp"
              type="datetime-local"
              className="text-input"
              value={customTime}
              onChange={(e) => setCustomTime(e.target.value)}
              required
            />
          </>
        )}
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={allowVideoPlay}
            onChange={(e) => setAllowVideoPlay(e.target.checked)}
          />
          允许在分享页直接播放视频
        </label>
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
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? "保存中..." : "保存"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
