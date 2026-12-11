import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  CheckCircle2,
  ClipboardPaste,
  FolderUp,
  Globe,
  Link2,
  Lock,
  RotateCw,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { Dialog } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Select } from "../../components/ui/select";
import { ApiError } from "../../api/client";
import type { VaultFile } from "../../api/types";
import { useAuth } from "../auth/auth";
import { useInstances } from "../instances/queries";
import { useSystem } from "../settings/queries";
import { providerLabels } from "../instances/instance-presentation";
import { errorMessage, formatBytes } from "../../lib/utils";

interface UploadForm {
  instance: string;
  visibility: "private" | "public";
}

type QueueItemStatus = "pending" | "uploading" | "success" | "error";

interface QueuedFile {
  file: File;
  relativePath: string;
  status?: QueueItemStatus;
  error?: string;
}

interface BatchUploadResult {
  uploadedFiles: VaultFile[];
  failedCount: number;
  lastError: string;
  hasDirectFailure: boolean;
}

interface FolderItem {
  id: string;
  name: string;
  parent_id?: string | null;
}

const providerDirectLimit: Record<string, number> = {
  telegram: 20 * 1024 * 1024,
  discord: 24 * 1024 * 1024,
  huggingface: 35 * 1024 * 1024,
  s3: 50 * 1024 * 1024,
  github: 50 * 1024 * 1024,
  webdav: 50 * 1024 * 1024,
};

function readAllEntries(
  reader: FileSystemDirectoryReader,
): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries((entries) => {
        if (!entries.length) {
          resolve(all);
          return;
        }
        all.push(...entries);
        readBatch();
      }, reject);
    };
    readBatch();
  });
}

async function collectFromEntry(
  entry: FileSystemEntry,
  prefix = "",
): Promise<QueuedFile[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    const rel = prefix ? `${prefix}/${file.name}` : file.name;
    return [{ file, relativePath: rel }];
  }
  if (entry.isDirectory) {
    const dir = entry as FileSystemDirectoryEntry;
    const entries = await readAllEntries(dir.createReader());
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = await Promise.all(
      entries.map((child) => collectFromEntry(child, nextPrefix)),
    );
    return nested.flat();
  }
  return [];
}

export function normalizeClipboardFiles(fileList: FileList): File[] {
  const stamp = new Date().toTimeString().slice(0, 8).replaceAll(":", "");
  return Array.from(fileList).map((f, idx) => {
    if (f.name && f.name !== "image.png" && f.name !== "blob") return f;
    const ext = f.type.split("/")[1]?.split(";")[0] || "png";
    return new File([f], `粘贴文件_${stamp}_${idx + 1}.${ext}`, {
      type: f.type || "application/octet-stream",
    });
  });
}

/** 支持多选、文件夹（保留目录层级）、剪贴板粘贴、URL 拉取与自定义分片回退的上传弹窗 */
export function UploadDialog({
  open,
  onOpenChange,
  folderId,
  pastedFiles,
  onClearPasted,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folderId?: string | null;
  pastedFiles?: File[];
  onClearPasted?: () => void;
  onUploaded: (file: VaultFile) => void;
}) {
  const { client } = useAuth();
  const cache = useQueryClient();
  const instances = useInstances();
  const system = useSystem();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dirInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<"local" | "url">("local");
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [remoteName, setRemoteName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState("");
  const [chunkPrompt, setChunkPrompt] = useState("");
  const [chunkMiB, setChunkMiB] = useState("5");
  const [progress, setProgress] = useState<{
    index: number;
    totalCount: number;
    name: string;
    loaded: number;
    total: number;
    percent: number;
  } | null>(null);

  const form = useForm<UploadForm>({
    defaultValues: { instance: "s3-main", visibility: "private" },
  });

  useEffect(() => {
    if (!open || !pastedFiles?.length) return;
    setMode("local");
    setQueue((prev) => [
      ...prev,
      ...pastedFiles.map((file) => ({ file, relativePath: file.name })),
    ]);
    setError("");
    setChunkPrompt("");
    onClearPasted?.();
  }, [open, pastedFiles, onClearPasted]);

  useEffect(() => {
    if (!open) return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA") &&
        !event.clipboardData?.files?.length
      ) {
        return;
      }
      if (event.clipboardData?.files?.length) {
        event.preventDefault();
        const files = normalizeClipboardFiles(event.clipboardData.files);
        setMode("local");
        setQueue((prev) => [
          ...prev,
          ...files.map((file) => ({ file, relativePath: file.name })),
        ]);
        setError("");
        setChunkPrompt("");
        toast.success(`已从剪贴板加入 ${files.length} 个文件`);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open]);

  function appendFiles(files: File[], fromDirectory = false) {
    if (!files.length) return;
    const next: QueuedFile[] = files.map((file) => {
      const rel =
        fromDirectory && file.webkitRelativePath
          ? file.webkitRelativePath
          : file.name;
      return { file, relativePath: rel };
    });
    setQueue((prev) => [...prev, ...next]);
    setError("");
    setChunkPrompt("");
  }

  async function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(false);
    const items = event.dataTransfer.items;
    if (items?.length && typeof items[0]?.webkitGetAsEntry === "function") {
      const collected: QueuedFile[] = [];
      for (const item of Array.from(items)) {
        const entry = item.webkitGetAsEntry();
        if (entry) {
          collected.push(...(await collectFromEntry(entry)));
        }
      }
      if (collected.length) {
        setQueue((prev) => [...prev, ...collected]);
        setError("");
        setChunkPrompt("");
        return;
      }
    }
    if (event.dataTransfer.files?.length) {
      appendFiles(Array.from(event.dataTransfer.files));
    }
  }

  function updateQueueItem(index: number, patch: Partial<QueuedFile>) {
    setQueue((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  const mutation = useMutation({
    mutationFn: async (
      values: UploadForm & { useChunk?: boolean; onlyFailed?: boolean },
    ): Promise<BatchUploadResult> => {
      if (!system.data) throw new Error("正在读取上传限制，请稍后再试");
      const selected = instances.data?.items.find(
        (i) => i.id === values.instance,
      );
      if (!selected?.enabled) throw new Error("请选择已启用的存储实例");
      if (values.visibility === "private" && !selected.private_supported)
        throw new Error("该实例不能承载私有文件，请更换实例或选择公开");

      if (mode === "url") {
        const targetUrl = remoteUrl.trim();
        if (!/^https?:\/\/\S+/i.test(targetUrl)) {
          throw new Error("请填写有效的 HTTP/HTTPS 文件地址");
        }
        setProgress({
          index: 1,
          totalCount: 1,
          name: remoteName.trim() || targetUrl,
          loaded: 0,
          total: 1,
          percent: 50,
        });
        const created = await client.json<VaultFile>("/uploads/url", "POST", {
          url: targetUrl,
          instance_id: values.instance,
          ...(remoteName.trim() ? { file_name: remoteName.trim() } : {}),
          visibility: values.visibility,
          folder_id: folderId ?? null,
        });
        setProgress({
          index: 1,
          totalCount: 1,
          name: created.name,
          loaded: created.size,
          total: created.size,
          percent: 100,
        });
        return {
          uploadedFiles: [created],
          failedCount: 0,
          lastError: "",
          hasDirectFailure: false,
        };
      }

      const targetIndices = queue
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) =>
          values.onlyFailed
            ? item.status === "error" ||
              item.status === "pending" ||
              !item.status
            : item.status !== "success",
        )
        .map(({ idx }) => idx);

      if (!targetIndices.length) {
        throw new Error(
          queue.length
            ? "当前没有待上传或失败的文件"
            : "请先选择或粘贴至少一个文件",
        );
      }
      const supportsChunk =
        system.data.backend === "worker-ts" || system.data.backend === "go";
      const sysLimit = system.data.max_file_bytes;
      const directLimit =
        sysLimit <= 0
          ? Number.POSITIVE_INFINITY
          : Math.min(
              sysLimit,
              providerDirectLimit[selected.provider] ?? sysLimit,
            );

      // 预加载当前目录层级以支持上传文件夹时自动建目录
      const folderMap = new Map<string, string>();
      const needsFolders = targetIndices.some((idx) =>
        queue[idx]!.relativePath.includes("/"),
      );
      if (needsFolders) {
        const existing = await client
          .json<{ items: FolderItem[] }>("/folders", "GET")
          .catch(() => ({ items: [] }));
        for (const f of existing.items) {
          folderMap.set(`${f.parent_id ?? ""}::${f.name}`, f.id);
        }
      }

      async function resolveTargetFolder(relativePath: string) {
        const parts = relativePath.split("/").filter(Boolean);
        if (parts.length <= 1) return folderId ?? null;
        let currentParent: string | null =
          folderId && folderId !== "root" ? folderId : null;
        for (let i = 0; i < parts.length - 1; i++) {
          const seg = parts[i]!;
          const key = `${currentParent ?? ""}::${seg}`;
          let id = folderMap.get(key);
          if (!id) {
            const created = await client.json<FolderItem>("/folders", "POST", {
              name: seg,
              parent_id: currentParent,
            });
            id = created.id;
            folderMap.set(key, id);
          }
          currentParent = id;
        }
        return currentParent;
      }

      const uploadedFiles: VaultFile[] = [];
      let failedCount = 0;
      let lastError = "";
      let hasDirectFailure = false;

      for (let step = 0; step < targetIndices.length; step++) {
        const i = targetIndices[step]!;
        const { file, relativePath } = queue[i]!;
        const useChunkForThis = Boolean(values.useChunk);

        if (file.size > directLimit && !supportsChunk) {
          const msg = `超过单文件上限 ${formatBytes(directLimit)}`;
          updateQueueItem(i, { status: "error", error: msg });
          failedCount++;
          lastError = `${file.name}：${msg}`;
          continue;
        }
        if (file.size > directLimit && !useChunkForThis) {
          const msg = `超过单文件直传上限（${formatBytes(directLimit)}），需改用分片上传`;
          updateQueueItem(i, { status: "error", error: msg });
          failedCount++;
          lastError = `${file.name}：${msg}`;
          hasDirectFailure = true;
          continue;
        }

        updateQueueItem(i, { status: "uploading", error: undefined });
        const contentType =
          file.type ||
          (/\.avif$/i.test(file.name)
            ? "image/avif"
            : /\.heic$/i.test(file.name)
              ? "image/heic"
              : /\.heif$/i.test(file.name)
                ? "image/heif"
                : "application/octet-stream");

        setProgress({
          index: step + 1,
          totalCount: targetIndices.length,
          name: file.name,
          loaded: 0,
          total: file.size,
          percent: 0,
        });

        try {
          const targetFolderId = await resolveTargetFolder(relativePath);
          if (!useChunkForThis && file.size <= directLimit) {
            const params = new URLSearchParams({
              name: file.name,
              instance_id: values.instance,
              visibility: values.visibility,
            });
            if (targetFolderId) params.set("folder_id", targetFolderId);
            const created = await client.uploadWithProgress<VaultFile>(
              `/files?${params}`,
              file,
              contentType,
              (loaded, total) => {
                const percent =
                  total > 0
                    ? Math.min(100, Math.round((loaded / total) * 100))
                    : 0;
                setProgress({
                  index: step + 1,
                  totalCount: targetIndices.length,
                  name: file.name,
                  loaded,
                  total,
                  percent,
                });
              },
            );
            uploadedFiles.push(created);
            updateQueueItem(i, { status: "success", error: undefined });
            continue;
          }

          const mib = Number(chunkMiB);
          if (!Number.isFinite(mib) || mib <= 0) {
            throw new Error("单个分片大小必须大于 0 MiB");
          }
          const requestedChunk = Math.round(mib * 1024 * 1024);
          const estChunks = Math.max(1, Math.ceil(file.size / requestedChunk));
          const init = await client.json<{
            upload_id: string;
            chunk_size: number;
          }>("/uploads/init", "POST", {
            instance_id: values.instance,
            file_name: file.name,
            content_type: contentType,
            total_size: file.size,
            total_chunks: estChunks,
            chunk_size: requestedChunk,
            visibility: values.visibility,
            folder_id: targetFolderId,
          });
          const chunkSize = init.chunk_size || requestedChunk;
          const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
          try {
            for (let idx = 0; idx < totalChunks; idx++) {
              const start = idx * chunkSize;
              const end = Math.min(file.size, start + chunkSize);
              const slice = file.slice(start, end);
              await client.uploadWithProgress<{ index: number; size: number }>(
                `/uploads/${init.upload_id}/chunks/${idx}`,
                slice,
                "application/octet-stream",
                (loaded) => {
                  const overall = Math.min(file.size, start + loaded);
                  const percent =
                    file.size > 0
                      ? Math.min(99, Math.round((overall / file.size) * 100))
                      : 0;
                  setProgress({
                    index: step + 1,
                    totalCount: targetIndices.length,
                    name: file.name,
                    loaded: overall,
                    total: file.size,
                    percent,
                  });
                },
                "PUT",
              );
            }
            const created = await client.json<VaultFile>(
              `/uploads/${init.upload_id}/complete`,
              "POST",
            );
            uploadedFiles.push(created);
            updateQueueItem(i, { status: "success", error: undefined });
          } catch (chunkErr) {
            await client
              .json(`/uploads/${init.upload_id}`, "DELETE")
              .catch(() => {});
            throw chunkErr;
          }
        } catch (err) {
          const msg =
            errorMessage(err) +
            (err instanceof ApiError && err.fileID
              ? `（记录：${err.fileID}）`
              : "");
          updateQueueItem(i, { status: "error", error: msg });
          failedCount++;
          lastError = `${file.name}：${msg}`;
          if (!useChunkForThis) hasDirectFailure = true;
        }
      }

      return { uploadedFiles, failedCount, lastError, hasDirectFailure };
    },
    onSuccess: (result) => {
      setProgress(null);
      void cache.invalidateQueries({ queryKey: ["files"] });
      void cache.invalidateQueries({ queryKey: ["folders"] });
      if (result.uploadedFiles.length > 0) {
        onUploaded(result.uploadedFiles[result.uploadedFiles.length - 1]!);
      }
      if (result.failedCount === 0) {
        if (!result.uploadedFiles.length) return;
        toast.success(
          result.uploadedFiles.length > 1
            ? `已上传 ${result.uploadedFiles.length} 个文件`
            : "文件上传完成",
        );
        setQueue([]);
        setRemoteUrl("");
        setRemoteName("");
        setChunkPrompt("");
        setError("");
        onOpenChange(false);
        return;
      }
      const summary =
        result.uploadedFiles.length > 0
          ? `已上传 ${result.uploadedFiles.length} 个，${result.failedCount} 个失败（可点击下方重试失败项）`
          : result.lastError || `${result.failedCount} 个文件上传失败`;
      setError(summary);
      toast.error(summary);
      const supportsChunk =
        system.data?.backend === "worker-ts" || system.data?.backend === "go";
      if (mode === "local" && supportsChunk && result.hasDirectFailure) {
        setChunkPrompt(
          "部分文件直传未成功，可设置单个分片大小后对失败项改用「分片上传」重试：",
        );
      }
    },
    onError: (err) => {
      setProgress(null);
      setError(
        errorMessage(err) +
          (err instanceof ApiError && err.fileID
            ? `（待排查记录：${err.fileID}）`
            : ""),
      );
      void cache.invalidateQueries({ queryKey: ["files"] });
      void cache.invalidateQueries({ queryKey: ["folders"] });
    },
  });

  const enabledInstances = (instances.data?.items ?? []).filter(
    (i) => i.enabled,
  );
  const totalBytes = queue.reduce((sum, item) => sum + item.file.size, 0);
  const failedCount = queue.filter((item) => item.status === "error").length;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          onOpenChange(value);
          setError("");
          setChunkPrompt("");
          if (!value) {
            setQueue([]);
          }
        }
      }}
      title="上传文件"
      description="支持多选文件、上传整个文件夹、Ctrl+V 粘贴文件或 URL 拉取。"
    >
      <form
        onSubmit={form.handleSubmit((values) => {
          setError("");
          mutation.mutate(values);
        })}
      >
        <div
          role="tablist"
          aria-label="上传方式"
          style={{
            display: "flex",
            gap: "0.5rem",
            marginBottom: "0.9rem",
          }}
        >
          <Button
            type="button"
            role="tab"
            aria-selected={mode === "local"}
            variant={mode === "local" ? "default" : "secondary"}
            onClick={() => {
              setMode("local");
              setError("");
            }}
            disabled={mutation.isPending}
          >
            <Upload style={{ width: 15, height: 15 }} /> 本地 / 文件夹
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={mode === "url"}
            variant={mode === "url" ? "default" : "secondary"}
            onClick={() => {
              setMode("url");
              setError("");
              setChunkPrompt("");
            }}
            disabled={mutation.isPending}
          >
            <Link2 style={{ width: 15, height: 15 }} /> URL 拉取
          </Button>
        </div>

        {mode === "local" ? (
          <>
            <div
              className={`dropzone${dragOver ? " is-dragover" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => void handleDrop(event)}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="sr-only"
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => {
                  appendFiles(Array.from(event.target.files ?? []), false);
                  event.target.value = "";
                }}
              />
              <Upload aria-hidden="true" />
              {queue.length > 0 ? (
                <>
                  <strong>
                    已选 {queue.length} 个文件（共 {formatBytes(totalBytes)}）
                  </strong>
                  <span>继续拖入、点击加选，或 Ctrl+V 粘贴文件</span>
                </>
              ) : (
                <>
                  <strong>拖入文件 / 文件夹，或点击选择</strong>
                  <span>支持多选、保留文件夹结构与 Ctrl+V 复制粘贴</span>
                </>
              )}
            </div>
            <div
              style={{
                display: "flex",
                gap: "0.5rem",
                marginTop: "0.5rem",
                flexWrap: "wrap",
              }}
            >
              <input
                ref={(el) => {
                  dirInputRef.current = el;
                  if (el) {
                    el.webkitdirectory = true;
                    el.setAttribute("webkitdirectory", "");
                    el.setAttribute("directory", "");
                  }
                }}
                type="file"
                multiple
                className="sr-only"
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => {
                  appendFiles(Array.from(event.target.files ?? []), true);
                  event.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => dirInputRef.current?.click()}
              >
                <FolderUp style={{ width: 15, height: 15 }} /> 选择文件夹
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={async () => {
                  try {
                    const items = await navigator.clipboard.read();
                    const collected: File[] = [];
                    const stamp = new Date()
                      .toTimeString()
                      .slice(0, 8)
                      .replaceAll(":", "");
                    for (const item of items) {
                      const type = item.types.find(
                        (t) => !t.startsWith("text/"),
                      );
                      if (type) {
                        const blob = await item.getType(type);
                        const ext = type.split("/")[1]?.split(";")[0] || "bin";
                        collected.push(
                          new File(
                            [blob],
                            `剪贴板_${stamp}_${collected.length + 1}.${ext}`,
                            { type },
                          ),
                        );
                      }
                    }
                    if (!collected.length) {
                      toast.info("剪贴板里没有文件或图片，也可直接按 Ctrl+V");
                      return;
                    }
                    appendFiles(collected, false);
                    toast.success(`已读取剪贴板 ${collected.length} 个文件`);
                  } catch {
                    toast.info("请直接按 Ctrl+V 粘贴剪贴板里的文件或图片");
                  }
                }}
              >
                <ClipboardPaste style={{ width: 15, height: 15 }} />{" "}
                从剪贴板粘贴
              </Button>
              {queue.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={mutation.isPending}
                  onClick={() => {
                    setQueue([]);
                    setChunkPrompt("");
                    setError("");
                  }}
                >
                  <Trash2 style={{ width: 15, height: 15 }} /> 清空列表
                </Button>
              )}
            </div>
            {queue.length > 0 && (
              <div
                style={{
                  maxHeight: "9rem",
                  overflowY: "auto",
                  marginTop: "0.5rem",
                  fontSize: "0.82rem",
                  opacity: 0.95,
                }}
              >
                {queue.map((item, idx) => (
                  <div
                    key={`${item.relativePath}-${idx}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                      padding: "0.2rem 0",
                    }}
                  >
                    <span
                      title={item.error || item.relativePath}
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.35rem",
                        color:
                          item.status === "error"
                            ? "var(--danger)"
                            : item.status === "success"
                              ? "var(--success, #22c55e)"
                              : undefined,
                      }}
                    >
                      {item.status === "success" && (
                        <CheckCircle2
                          style={{ width: 14, height: 14, flexShrink: 0 }}
                        />
                      )}
                      {item.status === "error" && (
                        <XCircle
                          style={{ width: 14, height: 14, flexShrink: 0 }}
                        />
                      )}
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.relativePath}
                        {item.error ? ` · ${item.error}` : ""}
                      </span>
                    </span>
                    <span
                      style={{
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: "0.35rem",
                      }}
                    >
                      <span>{formatBytes(item.file.size)}</span>
                      {!mutation.isPending && (
                        <button
                          type="button"
                          aria-label={`移除 ${item.relativePath}`}
                          onClick={() =>
                            setQueue((prev) =>
                              prev.filter((_, qIdx) => qIdx !== idx),
                            )
                          }
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "inherit",
                            cursor: "pointer",
                            padding: 0,
                            display: "inline-flex",
                          }}
                        >
                          <X style={{ width: 13, height: 13 }} />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <label className="field-label" htmlFor="remote-upload-url">
              远程文件 URL
            </label>
            <input
              id="remote-upload-url"
              type="url"
              placeholder="https://example.com/archive.zip"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              disabled={mutation.isPending}
            />
            <label className="field-label" htmlFor="remote-upload-name">
              保存文件名（可选，留空自动识别）
            </label>
            <input
              id="remote-upload-name"
              type="text"
              placeholder="留空从链接或响应头自动获取"
              value={remoteName}
              onChange={(e) => setRemoteName(e.target.value)}
              disabled={mutation.isPending}
            />
          </>
        )}

        <label className="field-label" htmlFor="upload-instance">
          目标存储实例
        </label>
        <Select
          id="upload-instance"
          label="目标存储实例"
          value={form.watch("instance")}
          onValueChange={(value) =>
            form.setValue("instance", value, { shouldDirty: true })
          }
          items={enabledInstances.map((item) => ({
            value: item.id,
            label: `${item.name} · ${providerLabels[item.provider]}`,
          }))}
        />

        <fieldset className="visibility-options">
          <legend>可见性</legend>
          <label>
            <input
              type="radio"
              value="private"
              {...form.register("visibility")}
            />
            <span>
              <strong>私有</strong>
              <small>仅携带读权限 API Key 或管理员会话可下载</small>
            </span>
            <Lock />
          </label>
          <label>
            <input
              type="radio"
              value="public"
              {...form.register("visibility")}
            />
            <span>
              <strong>公开</strong>
              <small>任何持有文件地址的人均可下载</small>
            </span>
            <Globe />
          </label>
        </fieldset>

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {chunkPrompt && (
          <div className="field-hint" role="region" aria-label="分片上传设置">
            <p>{chunkPrompt}</p>
            <label className="field-label" htmlFor="chunk-mib-input">
              单个分片大小（MiB）
            </label>
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <input
                id="chunk-mib-input"
                type="number"
                min="0.1"
                step="any"
                value={chunkMiB}
                onChange={(e) => setChunkMiB(e.target.value)}
                disabled={mutation.isPending}
                style={{ width: "6rem" }}
              />
              <Button
                type="button"
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate({
                    ...form.getValues(),
                    useChunk: true,
                    onlyFailed: true,
                  })
                }
              >
                失败项改用分片重试
              </Button>
            </div>
          </div>
        )}
        {mutation.isPending && (
          <div className="upload-progress" role="status">
            <p>
              <span />
              {progress && progress.percent < 100
                ? `[${progress.index}/${progress.totalCount}] ${progress.name} · ${progress.percent}%（${formatBytes(progress.loaded)} / ${formatBytes(progress.total)}）`
                : "文件已发送至节点，正在等待后端确认入库…"}
            </p>
            <div className="progress-track" aria-hidden="true">
              <div
                className="progress-fill is-determinate"
                style={{ width: `${progress?.percent ?? 0}%` }}
              />
            </div>
          </div>
        )}
        <div className="dialog-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={mutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            {failedCount > 0 ? "关闭" : "取消"}
          </Button>
          {mode === "local" && failedCount > 0 && (
            <Button
              type="button"
              disabled={
                mutation.isPending || instances.isLoading || !system.data
              }
              onClick={() => {
                setError("");
                mutation.mutate({ ...form.getValues(), onlyFailed: true });
              }}
            >
              {mutation.isPending ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <RotateCw />
              )}
              {mutation.isPending ? "重试中…" : `重试失败项 (${failedCount})`}
            </Button>
          )}
          <Button
            type="submit"
            disabled={mutation.isPending || instances.isLoading || !system.data}
          >
            {mutation.isPending ? (
              <span className="spinner" aria-hidden="true" />
            ) : mode === "url" && error ? (
              <RotateCw />
            ) : (
              <Upload />
            )}
            {mutation.isPending
              ? "上传中…"
              : mode === "url" && error
                ? "重试拉取"
                : "开始上传"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
