import { useSystem } from "../settings/queries";
import { useState, useDeferredValue, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Upload,
  Search,
  RefreshCw,
  X,
  Lock,
  Globe,
  ArrowDownWideNarrow,
  ChevronLeft,
  ChevronRight,
  Info,
  FolderPlus,
  Folder as FolderIcon,
  Pencil,
  Trash2,
  Download,
  Share2,
  Eye,
  Check,
  Copy,
  Scissors,
  ClipboardPaste,
  FolderInput,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Dialog } from "../../components/ui/dialog";
import { Select } from "../../components/ui/select";
import { LoadingState, ErrorState, EmptyState } from "../../components/states";
import { useMediaQuery } from "../../lib/use-media-query";
import { useAuth } from "../auth/auth";
import {
  useMultiFiles,
  type MultiFileItem,
  type MultiFolderItem,
} from "./queries";
import { FileDetails } from "./file-details";
import { FileBadge } from "./file-presentation";
import { FileThumbnail } from "./file-thumbnail";
import { ProviderLabel } from "../instances/instance-presentation";
import { normalizeClipboardFiles, UploadDialog } from "./upload-dialog";
import { CreateFolderDialog, EditFolderDialog } from "./folder-dialogs";
import { RenameFileDialog, MoveFilesDialog } from "./file-action-dialogs";
import { CreateShareDialog } from "../shares/share-dialogs";
import { errorMessage, formatBytes, formatTime } from "../../lib/utils";
import type { Folder, VaultFile } from "../../api/types";

type ContextMenuPayload =
  | { kind: "file" }
  | { kind: "folder"; folder: MultiFolderItem }
  | { kind: "blank" };

type ContextMenuState = ContextMenuPayload & { x: number; y: number };

type ClipboardState =
  | { mode: "copy" | "cut"; kind: "files"; items: MultiFileItem[] }
  | { mode: "cut"; kind: "folder"; folder: MultiFolderItem };

function buildCopyName(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) {
    return `${name.slice(0, dot)} - 副本${name.slice(dot)}`;
  }
  return `${name} - 副本`;
}

const fileViews = [
  { value: "list", label: "列表" },
  { value: "details", label: "详细" },
  { value: "small", label: "小图标" },
  { value: "large", label: "大图标" },
] as const;
type FileView = (typeof fileViews)[number]["value"];
const viewKey = "fluxvault.file-view";

function loadView(): FileView {
  try {
    const saved = localStorage.getItem(viewKey);
    return fileViews.find((view) => view.value === saved)?.value ?? "details";
  } catch {
    return "details";
  }
}

export function FilesPage() {
  const system = useSystem();
  const cache = useQueryClient();
  const { connectedNodes, activeNode } = useAuth();
  const [nodeFilter, setNodeFilter] = useState("");
  const [currentFolder, setCurrentFolder] = useState<{
    nodeId: string;
    folderId: string;
  } | null>(null);
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search);
  const [state, setState] = useState("");
  const [instanceID, setInstanceID] = useState("");
  const [visibility, setVisibility] = useState("");
  const [sortMode, setSortMode] = useState(() => {
    try {
      return localStorage.getItem("fluxvault.file-sort") || "created_desc";
    } catch {
      return "created_desc";
    }
  });
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("fluxvault.files.pageSize"));
      return saved === 50 || saved === 100 ? saved : 20;
    } catch {
      return 20;
    }
  });
  const [offset, setOffset] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [batchDeleting, setBatchDeleting] = useState<MultiFileItem[] | null>(
    null,
  );
  const [batchDeleteBusy, setBatchDeleteBusy] = useState(false);
  const [detailClosed, setDetailClosed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [pastedFiles, setPastedFiles] = useState<File[]>([]);
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (uploadOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.clipboardData?.files?.length) {
        event.preventDefault();
        setPastedFiles(normalizeClipboardFiles(event.clipboardData.files));
        setUploadOpen(true);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [uploadOpen]);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<MultiFolderItem | null>(
    null,
  );
  const [renamingFile, setRenamingFile] = useState<MultiFileItem | null>(null);
  const [movingFiles, setMovingFiles] = useState<MultiFileItem[] | null>(null);
  const [sharingFiles, setSharingFiles] = useState<MultiFileItem[] | null>(
    null,
  );
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [pasting, setPasting] = useState(false);
  const [dragFiles, setDragFiles] = useState<MultiFileItem[]>([]);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<MultiFolderItem | null>(
    null,
  );
  const [deletingFolderBusy, setDeletingFolderBusy] = useState(false);
  const [view, setView] = useState(loadView);
  const [noticeHidden, setNoticeHidden] = useState(
    () => sessionStorage.getItem("fluxvault.mock-notice") === "dismissed",
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const mobile = useMediaQuery("(max-width: 1050px)");
  const reduced = useReducedMotion();

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key !== "/") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
        return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  const targets = currentFolder
    ? connectedNodes.filter((item) => item.node.id === currentFolder.nodeId)
    : nodeFilter && connectedNodes.some((item) => item.node.id === nodeFilter)
      ? connectedNodes.filter((item) => item.node.id === nodeFilter)
      : connectedNodes;

  const params = new URLSearchParams({
    limit: String(pageSize),
    offset: String(offset),
  });
  if (query) params.set("q", query);
  if (state) params.set("state", state);
  if (instanceID) params.set("instance_id", instanceID);
  if (visibility) params.set("visibility", visibility);
  if (sortMode && sortMode !== "created_desc") params.set("sort", sortMode);
  if (!query) {
    params.set("folder_id", currentFolder ? currentFolder.folderId : "root");
  }

  const result = useMultiFiles(params, targets);
  const total = result.data?.total;
  useEffect(() => {
    if (!result.isSuccess || result.isFetching || total === undefined) return;
    const lastOffset = Math.max(0, Math.ceil(total / pageSize) - 1) * pageSize;
    setOffset((current) => Math.min(current, lastOffset));
  }, [total, pageSize, result.isSuccess, result.isFetching]);

  const visibleItems = result.data?.items ?? [];
  const selectedItems = visibleItems.filter((item) =>
    selectedKeys.includes(item.key),
  );

  const selected: MultiFileItem | undefined =
    visibleItems.find((item) => item.key === selectedKey) ??
    selectedItems[0] ??
    (!detailClosed ? visibleItems[0] : undefined);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  const handleSelectItem = (
    item: MultiFileItem,
    event?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  ) => {
    if (event?.shiftKey && anchorKey) {
      const a = visibleItems.findIndex((x) => x.key === anchorKey);
      const b = visibleItems.findIndex((x) => x.key === item.key);
      if (a !== -1 && b !== -1) {
        const [start, end] = a <= b ? [a, b] : [b, a];
        const range = visibleItems.slice(start, end + 1).map((x) => x.key);
        setSelectedKeys(range);
        setSelectedKey(item.key);
        setDetailClosed(false);
        return;
      }
    }
    if (event?.ctrlKey || event?.metaKey) {
      setSelectedKeys((prev) =>
        prev.includes(item.key)
          ? prev.filter((k) => k !== item.key)
          : [...prev, item.key],
      );
      setAnchorKey(item.key);
      setSelectedKey(item.key);
      setDetailClosed(false);
      return;
    }
    setSelectedKeys([item.key]);
    setAnchorKey(item.key);
    setSelectedKey(item.key);
    setDetailClosed(false);
    if (mobile) setMobileOpen(true);
  };

  const toggleItemChecked = (item: MultiFileItem) => {
    setSelectedKeys((prev) =>
      prev.includes(item.key)
        ? prev.filter((k) => k !== item.key)
        : [...prev, item.key],
    );
    setAnchorKey(item.key);
    setSelectedKey(item.key);
  };

  const openMenuAt = (
    clientX: number,
    clientY: number,
    next: ContextMenuPayload,
  ) => {
    const x = Math.min(clientX, Math.max(8, window.innerWidth - 230));
    const y = Math.min(clientY, Math.max(8, window.innerHeight - 320));
    setContextMenu({ ...next, x, y });
  };

  function batchCopyShareLinks(items: MultiFileItem[]) {
    if (items.length === 0) return;
    setSharingFiles(items);
  }

  async function batchDownloadFiles(items: MultiFileItem[]) {
    const readyItems = items.filter((item) => item.file.state === "ready");
    if (readyItems.length === 0) {
      toast.error("所选文件当前不可下载");
      return;
    }
    let count = 0;
    for (const item of readyItems) {
      try {
        const blob = await item.client.download(item.file.id);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = item.file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        count++;
      } catch (cause) {
        toast.error(`${item.file.name} 下载失败：${errorMessage(cause)}`);
      }
    }
    if (count > 0) {
      toast.success(
        count > 1
          ? `已开始下载 ${count} 个文件`
          : `开始下载 ${readyItems[0].file.name}`,
      );
    }
  }

  async function batchSetVisibility(
    items: MultiFileItem[],
    next: "public" | "private",
  ) {
    let updated = 0;
    for (const item of items) {
      if (item.file.visibility === next) continue;
      try {
        await item.client.json(`/files/${item.file.id}`, "PATCH", {
          visibility: next,
        });
        updated++;
      } catch (cause) {
        toast.error(`${item.file.name}：${errorMessage(cause)}`);
      }
    }
    if (updated > 0) {
      toast.success(
        `已将 ${updated} 个文件设为${next === "public" ? "公开" : "私有"}`,
      );
      refreshFiles();
    }
  }

  function copyFilesToClipboard(items: MultiFileItem[], mode: "copy" | "cut") {
    if (items.length === 0) return;
    setClipboard({ mode, kind: "files", items });
    toast.success(
      mode === "copy"
        ? `已复制 ${items.length} 个文件，进入目标文件夹后右键粘贴即可生成副本`
        : `已剪切 ${items.length} 个文件，进入目标文件夹后右键粘贴即可移动`,
    );
  }

  function cutFolderToClipboard(folder: MultiFolderItem) {
    setClipboard({ mode: "cut", kind: "folder", folder });
    toast.success(
      `已剪切文件夹「${folder.folder.name}」，在目标位置右键粘贴即可移动`,
    );
  }

  async function moveDraggedFilesToFolder(
    targetNodeId: string,
    targetFolderId: string | null,
  ) {
    if (dragFiles.length === 0) return;
    const sources = dragFiles;
    setDragFiles([]);
    setDropTargetKey(null);
    let moved = 0;
    let skipped = 0;
    try {
      for (const item of sources) {
        if (
          item.node.id !== targetNodeId ||
          (item.file.folder_id ?? null) === targetFolderId
        ) {
          skipped++;
          continue;
        }
        await item.client.json<VaultFile>(`/files/${item.file.id}`, "PATCH", {
          folder_id: targetFolderId,
        });
        moved++;
      }
      if (moved > 0) {
        toast.success(
          skipped > 0
            ? `已移动 ${moved} 个文件（跳过 ${skipped} 项）`
            : `已移动 ${moved} 个文件`,
        );
        refreshFiles();
      }
    } catch (cause) {
      toast.error(`移动失败：${errorMessage(cause)}`);
    }
  }

  async function pasteInto(
    targetNodeId: string,
    targetFolderId: string | null,
  ) {
    if (!clipboard || pasting) return;
    const destNode = connectedNodes.find((n) => n.node.id === targetNodeId);
    if (!destNode) {
      toast.error("未找到目标节点连接");
      return;
    }
    setPasting(true);
    try {
      if (clipboard.kind === "folder") {
        const src = clipboard.folder;
        if (src.node.id !== targetNodeId) {
          toast.error("暂不支持跨节点移动文件夹");
          return;
        }
        if (src.folder.id === targetFolderId) {
          toast.error("不能将文件夹移动到自身里面");
          return;
        }
        await src.client.json(`/folders/${src.folder.id}`, "PATCH", {
          parent_id: targetFolderId,
        });
        toast.success(`已移动文件夹：${src.folder.name}`);
        setClipboard(null);
        refreshFiles();
        return;
      }

      if (clipboard.mode === "cut") {
        let moved = 0;
        let skipped = 0;
        for (const item of clipboard.items) {
          if (item.node.id !== targetNodeId) {
            skipped++;
            continue;
          }
          await item.client.json<VaultFile>(`/files/${item.file.id}`, "PATCH", {
            folder_id: targetFolderId,
          });
          moved++;
        }
        if (moved === 0) {
          toast.error("剪切的文件不在当前目标节点上，无法移动");
          return;
        }
        toast.success(
          skipped > 0
            ? `已粘贴移动 ${moved} 个文件（跳过 ${skipped} 个跨节点文件）`
            : `已粘贴移动 ${moved} 个文件`,
        );
        setClipboard(null);
        refreshFiles();
        return;
      }

      let copied = 0;
      let skipped = 0;
      for (const item of clipboard.items) {
        if (item.file.state !== "ready" || item.node.id !== targetNodeId) {
          skipped++;
          continue;
        }
        const blob = await item.client.download(item.file.id);
        const sameFolder =
          (item.file.folder_id ?? null) === (targetFolderId ?? null);
        const nextName = sameFolder
          ? buildCopyName(item.file.name)
          : item.file.name;
        const uploadParams = new URLSearchParams({
          name: nextName,
          instance_id: item.file.instance_id,
          visibility: item.file.visibility,
        });
        if (targetFolderId) uploadParams.set("folder_id", targetFolderId);
        await destNode.client.request<VaultFile>(`/files?${uploadParams}`, {
          method: "POST",
          body: blob,
          headers: {
            "Content-Type": blob.type || "application/octet-stream",
          },
        });
        copied++;
      }
      if (copied === 0) {
        toast.error("没有可粘贴的同节点就绪文件");
        return;
      }
      toast.success(
        skipped > 0
          ? `已粘贴生成 ${copied} 个文件副本（跳过 ${skipped} 项）`
          : `已粘贴生成 ${copied} 个文件副本`,
      );
      refreshFiles();
    } catch (cause) {
      toast.error(`粘贴失败：${errorMessage(cause)}`);
    } finally {
      setPasting(false);
    }
  }

  useEffect(() => {
    const onExplorerKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
        return;

      if (
        event.key === "F2" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const single =
          selectedItems.length === 1
            ? selectedItems[0]
            : selectedItems.length === 0
              ? selected
              : undefined;
        if (single) {
          event.preventDefault();
          setRenamingFile(single);
        }
        return;
      }

      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "c") {
        if (window.getSelection()?.toString()) return;
        const targetsList =
          selectedItems.length > 0 ? selectedItems : selected ? [selected] : [];
        if (targetsList.length > 0) {
          event.preventDefault();
          copyFilesToClipboard(targetsList, "copy");
        }
      } else if (key === "x") {
        if (window.getSelection()?.toString()) return;
        const targetsList =
          selectedItems.length > 0 ? selectedItems : selected ? [selected] : [];
        if (targetsList.length > 0) {
          event.preventDefault();
          copyFilesToClipboard(targetsList, "cut");
        }
      } else if (key === "v" && clipboard) {
        const destNodeId =
          currentFolder?.nodeId ??
          nodeFilter ??
          activeNode?.id ??
          connectedNodes[0]?.node.id ??
          "";
        if (destNodeId) {
          event.preventDefault();
          void pasteInto(destNodeId, currentFolder?.folderId ?? null);
        }
      }
    };
    window.addEventListener("keydown", onExplorerKey);
    return () => window.removeEventListener("keydown", onExplorerKey);
  });

  async function confirmBatchDelete() {
    if (!batchDeleting?.length) return;
    setBatchDeleteBusy(true);
    let deleted = 0;
    for (const item of batchDeleting) {
      try {
        await item.client.request(`/files/${item.file.id}`, {
          method: "DELETE",
        });
        deleted++;
      } catch (cause) {
        toast.error(`${item.file.name} 删除失败：${errorMessage(cause)}`);
      }
    }
    setBatchDeleteBusy(false);
    setBatchDeleting(null);
    if (deleted > 0) {
      toast.success(`已删除 ${deleted} 个文件`);
      setSelectedKeys([]);
      closeDetail();
      refreshFiles();
    }
  }

  const closeDetail = () => {
    setDetailClosed(true);
    setSelectedKey(null);
    setMobileOpen(false);
  };

  const allFolders = result.data?.folders ?? [];
  const visibleFolders = query
    ? []
    : allFolders.filter((item) =>
        currentFolder
          ? item.node.id === currentFolder.nodeId &&
            item.folder.parent_id === currentFolder.folderId
          : item.folder.parent_id === null,
      );

  const breadcrumbs: Folder[] = [];
  if (currentFolder) {
    const nodeFolderMap = new Map(
      allFolders
        .filter((item) => item.node.id === currentFolder.nodeId)
        .map((item) => [item.folder.id, item.folder]),
    );
    let cursor: string | null = currentFolder.folderId;
    while (cursor) {
      const found = nodeFolderMap.get(cursor);
      if (!found) break;
      breadcrumbs.unshift(found);
      cursor = found.parent_id;
    }
  }

  async function confirmDeleteFolder() {
    if (!deletingFolder) return;
    setDeletingFolderBusy(true);
    try {
      await deletingFolder.client.request(
        `/folders/${deletingFolder.folder.id}`,
        { method: "DELETE" },
      );
      toast.success(`已删除文件夹：${deletingFolder.folder.name}`);
      setDeletingFolder(null);
      void cache.invalidateQueries({ queryKey: ["files"] });
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setDeletingFolderBusy(false);
    }
  }

  const refreshFiles = () => {
    void cache.invalidateQueries({ queryKey: ["files"] });
  };

  async function toggleVisibility(item: MultiFileItem) {
    const next = item.file.visibility === "public" ? "private" : "public";
    try {
      await item.client.json(`/files/${item.file.id}`, "PATCH", {
        visibility: next,
      });
      toast.success(next === "public" ? "已设为公开" : "已设为私有");
      refreshFiles();
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>文件</h1>
          <p>一个文件入口，连接你的所有存储。</p>
        </div>
        <div className="page-heading-actions">
          <Button variant="secondary" onClick={() => setCreateFolderOpen(true)}>
            <FolderPlus />
            新建文件夹
          </Button>
          <Button onClick={() => setUploadOpen(true)}>
            <Upload />
            上传文件
          </Button>
        </div>
      </div>
      {system.data?.mode === "mock" && !noticeHidden && (
        <div className="demo-notice">
          <Info />
          <span>当前使用 Mock 存储。文件和记录会在后端重启后清空。</span>
          <span className="notice-tag">MOCK</span>
          <button
            type="button"
            className="icon-button notice-dismiss"
            aria-label="关闭 Mock 提示"
            onClick={() => {
              setNoticeHidden(true);
              sessionStorage.setItem("fluxvault.mock-notice", "dismissed");
            }}
          >
            <X />
          </button>
        </div>
      )}
      {result.data && result.data.failedNodes.length > 0 && (
        <div className="demo-notice">
          <Info />
          <span>部分节点暂不可达：{result.data.failedNodes.join("、")}</span>
        </div>
      )}
      <div className="file-tabs" role="group" aria-label="文件状态筛选">
        {[
          ["", "全部文件"],
          ["pending", "待完成"],
          ["deleting", "删除中"],
        ].map(([value, title]) => (
          <button
            key={value}
            className={`file-tab ${state === value ? "selected" : ""}`}
            aria-pressed={state === value}
            onClick={() => {
              setState(value);
              setOffset(0);
            }}
          >
            {state === value && (
              <motion.span
                layoutId="file-tab-underline"
                className="tab-underline"
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              />
            )}
            {title}
            {state === value && result.data && <span>{result.data.total}</span>}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <label className="search-field">
          <Search />
          <input
            ref={searchRef}
            aria-label="搜索文件名称"
            placeholder="搜索文件名称…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && search) {
                setSearch("");
                setOffset(0);
              }
            }}
          />
          {search ? (
            <button
              type="button"
              className="icon-button search-clear"
              aria-label="清除搜索"
              onClick={() => {
                setSearch("");
                setOffset(0);
                searchRef.current?.focus();
              }}
            >
              <X />
            </button>
          ) : (
            <kbd aria-hidden="true">/</kbd>
          )}
        </label>
        {connectedNodes.length > 1 && !currentFolder && (
          <Select
            label="按 API 节点筛选"
            value={nodeFilter}
            onValueChange={(value) => {
              setNodeFilter(value);
              setInstanceID("");
              setOffset(0);
            }}
            items={[
              { value: "", label: `全部节点（${connectedNodes.length}）` },
              ...connectedNodes.map(({ node }) => ({
                value: node.id,
                label: node.name,
              })),
            ]}
          />
        )}
        <Select
          label="按存储实例筛选"
          value={instanceID}
          onValueChange={(value) => {
            setInstanceID(value);
            setOffset(0);
          }}
          items={[
            { value: "", label: "全部存储实例" },
            ...(result.data?.allInstances.map(({ node, instance }) => ({
              value: instance.id,
              label:
                targets.length > 1
                  ? `${instance.name}（${node.name}）`
                  : instance.name,
            })) ?? []),
          ]}
        />
        <Select
          label="按可见性筛选"
          value={visibility}
          onValueChange={(value) => {
            setVisibility(value);
            setOffset(0);
          }}
          items={[
            { value: "", label: "全部可见性" },
            { value: "private", label: "私有" },
            { value: "public", label: "公开" },
          ]}
        />
        <Select
          label="排序方式"
          value={sortMode}
          onValueChange={(value) => {
            setSortMode(value);
            setOffset(0);
            try {
              localStorage.setItem("fluxvault.file-sort", value);
            } catch {
              /* 禁用存储时仅本次生效 */
            }
          }}
          items={[
            { value: "created_desc", label: "上传时间（新→旧）" },
            { value: "created_asc", label: "上传时间（旧→新）" },
            { value: "name_asc", label: "名称（A→Z）" },
            { value: "name_desc", label: "名称（Z→A）" },
            { value: "size_desc", label: "大小（大→小）" },
            { value: "size_asc", label: "大小（小→大）" },
          ]}
        />
        <button
          className="icon-button"
          aria-label="刷新列表"
          disabled={result.isFetching}
          onClick={() => {
            void result.refetch();
          }}
        >
          <RefreshCw className={result.isFetching ? "refreshing" : ""} />
        </button>
        <Select
          label="文件显示方式"
          value={view}
          items={[...fileViews]}
          onValueChange={(value) => {
            const next = fileViews.find((item) => item.value === value);
            if (!next) return;
            setView(next.value);
            try {
              localStorage.setItem(viewKey, next.value);
            } catch {
              /* 浏览器禁用存储时仍可切换布局 */
            }
          }}
        />
      </div>
      {currentFolder && (
        <nav className="folder-breadcrumbs" aria-label="文件夹路径">
          <button
            type="button"
            className={dropTargetKey === "root" ? "is-drop-target" : undefined}
            onClick={() => {
              setCurrentFolder(null);
              setOffset(0);
            }}
            onDragOver={(event) => {
              if (dragFiles.length === 0) return;
              event.preventDefault();
              setDropTargetKey("root");
            }}
            onDragLeave={() => {
              if (dropTargetKey === "root") setDropTargetKey(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              void moveDraggedFilesToFolder(currentFolder.nodeId, null);
            }}
          >
            根目录
          </button>
          {breadcrumbs.map((folder) => (
            <span key={folder.id} className="folder-crumb-sep">
              <ChevronRight />
              <button
                type="button"
                className={
                  dropTargetKey === folder.id ? "is-drop-target" : undefined
                }
                onClick={() => {
                  setCurrentFolder({
                    nodeId: currentFolder.nodeId,
                    folderId: folder.id,
                  });
                  setOffset(0);
                }}
                onDragOver={(event) => {
                  if (dragFiles.length === 0) return;
                  event.preventDefault();
                  setDropTargetKey(folder.id);
                }}
                onDragLeave={() => {
                  if (dropTargetKey === folder.id) setDropTargetKey(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  void moveDraggedFilesToFolder(
                    currentFolder.nodeId,
                    folder.id,
                  );
                }}
              >
                {folder.name}
              </button>
            </span>
          ))}
        </nav>
      )}
      {result.isPending ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState
          message={errorMessage(result.error)}
          retry={() => {
            void result.refetch();
          }}
        />
      ) : (
        <div
          className={`file-workspace ${result.isPlaceholderData ? "is-refetching" : ""}`}
        >
          <div
            className="file-list"
            onContextMenu={(event) => {
              const target = event.target as HTMLElement;
              if (target.closest("[data-context-item]")) return;
              event.preventDefault();
              openMenuAt(event.clientX, event.clientY, { kind: "blank" });
            }}
          >
            {selectedItems.length > 1 && (
              <div
                className="selection-bar"
                role="region"
                aria-label="批量操作"
              >
                <span>已选 {selectedItems.length} 项</span>
                <div className="selection-bar-actions">
                  <Button
                    variant="secondary"
                    onClick={() => void batchCopyShareLinks(selectedItems)}
                  >
                    <Share2 />
                    批量分享
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void batchDownloadFiles(selectedItems)}
                  >
                    <Download />
                    批量下载
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void batchSetVisibility(selectedItems, "public")
                    }
                  >
                    <Globe />
                    设为公开
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void batchSetVisibility(selectedItems, "private")
                    }
                  >
                    <Lock />
                    设为私有
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setMovingFiles(selectedItems)}
                  >
                    <FolderInput />
                    移动
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => copyFilesToClipboard(selectedItems, "copy")}
                  >
                    <Copy />
                    复制
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => copyFilesToClipboard(selectedItems, "cut")}
                  >
                    <Scissors />
                    剪切
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setBatchDeleting(selectedItems)}
                  >
                    <Trash2 />
                    删除
                  </Button>
                  <Button variant="ghost" onClick={() => setSelectedKeys([])}>
                    取消选择
                  </Button>
                </div>
              </div>
            )}
            {view === "list" || view === "details" ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th className="select-column">
                        <input
                          type="checkbox"
                          className="file-checkbox"
                          aria-label="全选当前页文件"
                          checked={
                            visibleItems.length > 0 &&
                            visibleItems.every((item) =>
                              selectedKeys.includes(item.key),
                            )
                          }
                          onChange={(event) => {
                            if (event.target.checked) {
                              setSelectedKeys(visibleItems.map((i) => i.key));
                            } else {
                              setSelectedKeys([]);
                            }
                          }}
                        />
                      </th>
                      <th>名称</th>
                      <th className="col-node">节点</th>
                      {view === "details" && (
                        <th className="col-instance">存储实例</th>
                      )}
                      {view === "details" && (
                        <th className="col-state">状态</th>
                      )}
                      <th className="col-date">创建日期</th>
                      <th className="col-size">大小</th>
                      <th className="visibility-column">可见性</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleFolders.map((item) => (
                      <tr
                        key={item.key}
                        data-context-item="folder"
                        className={
                          dropTargetKey === item.folder.id
                            ? "is-drop-target"
                            : undefined
                        }
                        onDragOver={(event) => {
                          if (dragFiles.length === 0) return;
                          event.preventDefault();
                          setDropTargetKey(item.folder.id);
                        }}
                        onDragLeave={() => {
                          if (dropTargetKey === item.folder.id)
                            setDropTargetKey(null);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          void moveDraggedFilesToFolder(
                            item.node.id,
                            item.folder.id,
                          );
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          openMenuAt(event.clientX, event.clientY, {
                            kind: "folder",
                            folder: item,
                          });
                        }}
                      >
                        <td className="select-column" />
                        <td>
                          <button
                            className="filename-button"
                            aria-label={`打开文件夹 ${item.folder.name}`}
                            onClick={() => {
                              setCurrentFolder({
                                nodeId: item.node.id,
                                folderId: item.folder.id,
                              });
                              setOffset(0);
                              setSelectedKeys([]);
                            }}
                          >
                            <span className="file-thumbnail file-folder-icon">
                              <FolderIcon />
                            </span>
                            <span className="filename" title={item.folder.name}>
                              {item.folder.name}
                            </span>
                          </button>
                        </td>
                        <td className="col-node">{item.node.name}</td>
                        {view === "details" && (
                          <td className="col-instance">文件夹</td>
                        )}
                        {view === "details" && (
                          <td className="col-state">
                            <div className="folder-row-actions">
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={`编辑文件夹 ${item.folder.name}`}
                                onClick={() => setEditingFolder(item)}
                              >
                                <Pencil />
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={`删除文件夹 ${item.folder.name}`}
                                onClick={() => setDeletingFolder(item)}
                              >
                                <Trash2 />
                              </button>
                            </div>
                          </td>
                        )}
                        <td className="mono col-date">
                          {formatTime(item.folder.created_at)}
                        </td>
                        <td className="mono col-size">—</td>
                        <td className="visibility-cell">—</td>
                      </tr>
                    ))}
                    {visibleItems.map((item) => {
                      const isMultiSelected = selectedKeys.includes(item.key);
                      const isRowSelected =
                        isMultiSelected || selected?.key === item.key;
                      return (
                        <tr
                          key={item.key}
                          data-context-item="file"
                          className={isRowSelected ? "selected" : ""}
                          draggable={item.file.state === "ready"}
                          onDragStart={(event) => {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", item.key);
                            const dragging = selectedKeys.includes(item.key)
                              ? selectedItems
                              : [item];
                            setDragFiles(dragging);
                          }}
                          onDragEnd={() => {
                            setDragFiles([]);
                            setDropTargetKey(null);
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            if (!selectedKeys.includes(item.key)) {
                              setSelectedKeys([item.key]);
                              setAnchorKey(item.key);
                              setSelectedKey(item.key);
                            }
                            openMenuAt(event.clientX, event.clientY, {
                              kind: "file",
                            });
                          }}
                        >
                          <td className="select-column">
                            <input
                              type="checkbox"
                              className="file-checkbox"
                              aria-label={`选择 ${item.file.name}`}
                              checked={isMultiSelected}
                              onChange={() => toggleItemChecked(item)}
                            />
                          </td>
                          <td>
                            <button
                              className="filename-button"
                              aria-label={`查看 ${item.file.name} 详情`}
                              onClick={(event) => handleSelectItem(item, event)}
                            >
                              <FileThumbnail
                                file={item.file}
                                client={item.client}
                              />
                              <span className="filename" title={item.file.name}>
                                {item.file.name}
                              </span>
                            </button>
                          </td>
                          <td className="col-node">{item.node.name}</td>
                          {view === "details" && (
                            <td className="col-instance">
                              <ProviderLabel instance={item.instance} />
                            </td>
                          )}
                          {view === "details" && (
                            <td className="col-state">
                              <FileBadge file={item.file} />
                            </td>
                          )}
                          <td className="mono col-date">
                            {formatTime(item.file.created_at)}
                          </td>
                          <td className="mono col-size">
                            {formatBytes(item.file.size)}
                          </td>
                          <td className="visibility-cell">
                            <button
                              type="button"
                              className="visibility visibility-toggle"
                              title="点击切换公开/私有"
                              onClick={() => void toggleVisibility(item)}
                            >
                              {item.file.visibility === "private" ? (
                                <Lock />
                              ) : (
                                <Globe />
                              )}
                              {item.file.visibility === "private"
                                ? "私有"
                                : "公开"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              (visibleFolders.length > 0 || visibleItems.length > 0) && (
                <ul className={`file-view file-view-${view}`} aria-label="文件">
                  {visibleFolders.map((item) => (
                    <li
                      key={item.key}
                      data-context-item="folder"
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        openMenuAt(event.clientX, event.clientY, {
                          kind: "folder",
                          folder: item,
                        });
                      }}
                    >
                      <button
                        type="button"
                        className={`file-tile ${dropTargetKey === item.folder.id ? "is-drop-target" : ""}`}
                        aria-label={`打开文件夹 ${item.folder.name}`}
                        onDragOver={(event) => {
                          if (dragFiles.length === 0) return;
                          event.preventDefault();
                          setDropTargetKey(item.folder.id);
                        }}
                        onDragLeave={() => {
                          if (dropTargetKey === item.folder.id)
                            setDropTargetKey(null);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          void moveDraggedFilesToFolder(
                            item.node.id,
                            item.folder.id,
                          );
                        }}
                        onClick={() => {
                          setCurrentFolder({
                            nodeId: item.node.id,
                            folderId: item.folder.id,
                          });
                          setOffset(0);
                          setSelectedKeys([]);
                        }}
                      >
                        <span className="file-thumbnail file-folder-icon">
                          <FolderIcon />
                        </span>
                        <span className="filename" title={item.folder.name}>
                          {item.folder.name}
                        </span>
                      </button>
                    </li>
                  ))}
                  {visibleItems.map((item) => {
                    const isChecked = selectedKeys.includes(item.key);
                    const isActiveTile =
                      isChecked ||
                      (selected?.key === item.key &&
                        !detailClosed &&
                        (!mobile || mobileOpen));
                    return (
                      <li
                        key={item.key}
                        data-context-item="file"
                        draggable={item.file.state === "ready"}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", item.key);
                          const dragging = selectedKeys.includes(item.key)
                            ? selectedItems
                            : [item];
                          setDragFiles(dragging);
                        }}
                        onDragEnd={() => {
                          setDragFiles([]);
                          setDropTargetKey(null);
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (!selectedKeys.includes(item.key)) {
                            setSelectedKeys([item.key]);
                            setAnchorKey(item.key);
                            setSelectedKey(item.key);
                          }
                          openMenuAt(event.clientX, event.clientY, {
                            kind: "file",
                          });
                        }}
                      >
                        <button
                          type="button"
                          className={`file-tile ${isChecked ? "is-checked" : ""}`}
                          aria-label={`查看 ${item.file.name} 详情`}
                          aria-pressed={isActiveTile}
                          onClick={(event) => handleSelectItem(item, event)}
                        >
                          {isChecked && (
                            <span className="tile-check" aria-hidden="true">
                              <Check />
                            </span>
                          )}
                          <FileThumbnail
                            file={item.file}
                            client={item.client}
                          />
                          <span className="filename" title={item.file.name}>
                            {item.file.name}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )
            )}
            {visibleFolders.length === 0 && result.data.items.length === 0 && (
              <EmptyState
                title="没有匹配的文件"
                action={
                  search || instanceID || visibility || state || nodeFilter ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setNodeFilter("");
                        setSearch("");
                        setState("");
                        setInstanceID("");
                        setVisibility("");
                        setOffset(0);
                      }}
                    >
                      清除筛选
                    </Button>
                  ) : undefined
                }
                description={
                  search || instanceID || visibility || state || nodeFilter
                    ? "尝试其他条件，或清除筛选。"
                    : "点击上传文件或新建文件夹，开始管理文件。"
                }
              />
            )}
            <div className="table-footer">
              <div className="table-footer-left">
                <span>
                  显示 {result.data.items.length} 个文件，共 {result.data.total}{" "}
                  个
                </span>
                <label className="page-size-picker">
                  <span>每页</span>
                  <select
                    aria-label="每页显示数量"
                    value={pageSize}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setPageSize(next);
                      setOffset(0);
                      try {
                        localStorage.setItem(
                          "fluxvault.files.pageSize",
                          String(next),
                        );
                      } catch {
                        /* 忽略存储受限 */
                      }
                    }}
                  >
                    <option value={20}>20 条</option>
                    <option value={50}>50 条</option>
                    <option value={100}>100 条</option>
                  </select>
                </label>
              </div>
              {result.data.total > pageSize ? (
                <div className="pagination">
                  <button
                    aria-label="上一页"
                    className="icon-button"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - pageSize))}
                  >
                    <ChevronLeft />
                  </button>
                  <span>{Math.floor(offset / pageSize) + 1}</span>
                  <button
                    aria-label="下一页"
                    className="icon-button"
                    disabled={offset + pageSize >= result.data.total}
                    onClick={() => setOffset(offset + pageSize)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              ) : (
                <span>
                  {
                    {
                      created_desc: "按上传时间排序（新→旧）",
                      created_asc: "按上传时间排序（旧→新）",
                      name_asc: "按名称排序（A→Z）",
                      name_desc: "按名称排序（Z→A）",
                      size_desc: "按大小排序（大→小）",
                      size_asc: "按大小排序（小→大）",
                    }[sortMode]
                  }
                  <ArrowDownWideNarrow />
                </span>
              )}
            </div>
          </div>
          <AnimatePresence initial={false} mode="wait">
            {selected && !detailClosed && !mobile && (
              <motion.aside
                key="detail-panel"
                className="detail-panel"
                aria-label="文件详情"
                initial={{ opacity: reduced ? 1 : 0.5, x: reduced ? 0 : 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduced ? 0 : 0.18 }}
              >
                <div className="detail-top">
                  <span>文件详情</span>
                  <button
                    className="icon-button"
                    aria-label="关闭文件详情"
                    onClick={closeDetail}
                  >
                    <X />
                  </button>
                </div>
                <motion.div
                  key={selected.key}
                  initial={{ opacity: reduced ? 1 : 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: reduced ? 0 : 0.16 }}
                >
                  <FileDetails
                    file={selected.file}
                    instance={selected.instance}
                    node={selected.node}
                    client={selected.client}
                    onDeleted={closeDetail}
                    onShare={() => setSharingFiles([selected])}
                  />
                </motion.div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      )}
      {mobile && selected && (
        <Dialog
          open={mobileOpen}
          onOpenChange={setMobileOpen}
          title="文件详情"
          description="文件元数据与可用操作"
          className="drawer-content"
        >
          <FileDetails
            file={selected.file}
            instance={selected.instance}
            node={selected.node}
            client={selected.client}
            onDeleted={closeDetail}
            onShare={() => setSharingFiles([selected])}
          />
        </Dialog>
      )}
      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        folderId={currentFolder?.folderId ?? null}
        pastedFiles={pastedFiles}
        onClearPasted={() => setPastedFiles([])}
        onUploaded={() => {
          setSearch("");
          setState("");
          setInstanceID("");
          setVisibility("");
          setOffset(0);
          setDetailClosed(false);
          if (mobile) setMobileOpen(true);
        }}
      />
      <CreateFolderDialog
        open={createFolderOpen}
        onOpenChange={setCreateFolderOpen}
        connectedNodes={
          currentFolder
            ? connectedNodes.filter((n) => n.node.id === currentFolder.nodeId)
            : connectedNodes
        }
        defaultNodeId={
          currentFolder?.nodeId ??
          nodeFilter ??
          activeNode?.id ??
          connectedNodes[0]?.node.id ??
          ""
        }
        parentId={currentFolder?.folderId ?? null}
        onCreated={refreshFiles}
      />
      <EditFolderDialog
        item={editingFolder}
        allNodeFolders={
          editingFolder
            ? allFolders
                .filter((item) => item.node.id === editingFolder.node.id)
                .map((item) => item.folder)
            : []
        }
        open={editingFolder !== null}
        onOpenChange={(open) => {
          if (!open) setEditingFolder(null);
        }}
        onUpdated={refreshFiles}
      />
      <RenameFileDialog
        item={renamingFile}
        open={renamingFile !== null}
        onOpenChange={(open) => {
          if (!open) setRenamingFile(null);
        }}
        onUpdated={refreshFiles}
      />
      <MoveFilesDialog
        items={movingFiles ?? []}
        allFolders={allFolders}
        open={movingFiles !== null && movingFiles.length > 0}
        onOpenChange={(open) => {
          if (!open) setMovingFiles(null);
        }}
        onMoved={refreshFiles}
      />
      <CreateShareDialog
        items={sharingFiles ?? []}
        open={sharingFiles !== null && sharingFiles.length > 0}
        onOpenChange={(open) => {
          if (!open) setSharingFiles(null);
        }}
      />
      <ConfirmDialog
        open={deletingFolder !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingFolder(null);
        }}
        title={
          deletingFolder ? `删除文件夹 ${deletingFolder.folder.name}？` : ""
        }
        description="仅空文件夹可删除，此操作无法撤销。"
        onConfirm={() => void confirmDeleteFolder()}
        busy={deletingFolderBusy}
      />
      <ConfirmDialog
        open={batchDeleting !== null}
        onOpenChange={(open) => {
          if (!open) setBatchDeleting(null);
        }}
        title={
          batchDeleting
            ? batchDeleting.length > 1
              ? `删除选中的 ${batchDeleting.length} 个文件？`
              : `删除文件 ${batchDeleting[0]?.file.name ?? ""}？`
            : ""
        }
        description="删除后无法恢复，请确认操作。"
        onConfirm={() => void confirmBatchDelete()}
        busy={batchDeleteBusy}
      />
      {contextMenu && (
        <div
          className="file-context-menu"
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenu.kind === "file" && (
            <>
              {selectedItems.length === 1 && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setDetailClosed(false);
                    if (mobile) setMobileOpen(true);
                    setContextMenu(null);
                  }}
                >
                  <Eye />
                  查看详情
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void batchCopyShareLinks(
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [],
                  );
                  setContextMenu(null);
                }}
              >
                <Share2 />
                {selectedItems.length > 1
                  ? `批量复制分享链接（${selectedItems.length}）`
                  : "复制分享链接"}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void batchDownloadFiles(
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [],
                  );
                  setContextMenu(null);
                }}
              >
                <Download />
                {selectedItems.length > 1
                  ? `批量下载（${selectedItems.length}）`
                  : "下载原文件"}
              </button>
              <div className="context-menu-sep" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetsList =
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [];
                  copyFilesToClipboard(targetsList, "copy");
                  setContextMenu(null);
                }}
              >
                <Copy />
                {selectedItems.length > 1
                  ? `复制（${selectedItems.length}）`
                  : "复制"}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetsList =
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [];
                  copyFilesToClipboard(targetsList, "cut");
                  setContextMenu(null);
                }}
              >
                <Scissors />
                {selectedItems.length > 1
                  ? `剪切（${selectedItems.length}）`
                  : "剪切"}
              </button>
              {(selectedItems.length === 1 ||
                (selectedItems.length === 0 && selected)) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const targetFile = selectedItems[0] ?? selected;
                    if (targetFile) setRenamingFile(targetFile);
                    setContextMenu(null);
                  }}
                >
                  <Pencil />
                  重命名
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetsList =
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [];
                  if (targetsList.length > 0) setMovingFiles(targetsList);
                  setContextMenu(null);
                }}
              >
                <FolderInput />
                {selectedItems.length > 1
                  ? `移动到...（${selectedItems.length}）`
                  : "移动到..."}
              </button>
              <div className="context-menu-sep" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetsList =
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [];
                  const allPublic = targetsList.every(
                    (i) => i.file.visibility === "public",
                  );
                  void batchSetVisibility(
                    targetsList,
                    allPublic ? "private" : "public",
                  );
                  setContextMenu(null);
                }}
              >
                <Globe />
                {(selectedItems.length > 0
                  ? selectedItems
                  : selected
                    ? [selected]
                    : []
                ).every((i) => i.file.visibility === "public")
                  ? "设为私有"
                  : "设为公开"}
              </button>
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => {
                  const targetsList =
                    selectedItems.length > 0
                      ? selectedItems
                      : selected
                        ? [selected]
                        : [];
                  setBatchDeleting(targetsList);
                  setContextMenu(null);
                }}
              >
                <Trash2 />
                {selectedItems.length > 1
                  ? `批量删除（${selectedItems.length}）`
                  : "删除"}
              </button>
            </>
          )}
          {contextMenu.kind === "folder" && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCurrentFolder({
                    nodeId: contextMenu.folder.node.id,
                    folderId: contextMenu.folder.folder.id,
                  });
                  setOffset(0);
                  setSelectedKeys([]);
                  setContextMenu(null);
                }}
              >
                <FolderIcon />
                打开文件夹
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  cutFolderToClipboard(contextMenu.folder);
                  setContextMenu(null);
                }}
              >
                <Scissors />
                剪切文件夹
              </button>
              {clipboard && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={pasting}
                  onClick={() => {
                    void pasteInto(
                      contextMenu.folder.node.id,
                      contextMenu.folder.folder.id,
                    );
                    setContextMenu(null);
                  }}
                >
                  <ClipboardPaste />
                  {clipboard.mode === "cut"
                    ? "粘贴移动到此文件夹"
                    : "粘贴到此文件夹"}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setEditingFolder(contextMenu.folder);
                  setContextMenu(null);
                }}
              >
                <Pencil />
                重命名 / 移动
              </button>
              <div className="context-menu-sep" />
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => {
                  setDeletingFolder(contextMenu.folder);
                  setContextMenu(null);
                }}
              >
                <Trash2 />
                删除文件夹
              </button>
            </>
          )}
          {contextMenu.kind === "blank" && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateFolderOpen(true);
                  setContextMenu(null);
                }}
              >
                <FolderPlus />
                新建文件夹
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setUploadOpen(true);
                  setContextMenu(null);
                }}
              >
                <Upload />
                上传文件
              </button>
              {clipboard && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={pasting}
                  onClick={() => {
                    const destNodeId =
                      currentFolder?.nodeId ??
                      nodeFilter ??
                      activeNode?.id ??
                      connectedNodes[0]?.node.id ??
                      "";
                    if (destNodeId) {
                      void pasteInto(
                        destNodeId,
                        currentFolder?.folderId ?? null,
                      );
                    }
                    setContextMenu(null);
                  }}
                >
                  <ClipboardPaste />
                  {clipboard.kind === "folder"
                    ? `粘贴移动文件夹「${clipboard.folder.folder.name}」`
                    : clipboard.mode === "cut"
                      ? `粘贴移动 ${clipboard.items.length} 个文件`
                      : `粘贴 ${clipboard.items.length} 个文件副本`}
                </button>
              )}
              {visibleItems.length > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSelectedKeys(visibleItems.map((i) => i.key));
                    setContextMenu(null);
                  }}
                >
                  <Check />
                  全选当前页
                </button>
              )}
              <div className="context-menu-sep" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  refreshFiles();
                  setContextMenu(null);
                }}
              >
                <RefreshCw />
                刷新列表
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
