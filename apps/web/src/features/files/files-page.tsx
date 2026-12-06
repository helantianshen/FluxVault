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
import { UploadDialog } from "./upload-dialog";
import { CreateFolderDialog, EditFolderDialog } from "./folder-dialogs";
import { errorMessage, formatBytes, formatTime } from "../../lib/utils";
import type { Folder } from "../../api/types";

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
  const [offset, setOffset] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detailClosed, setDetailClosed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<MultiFolderItem | null>(
    null,
  );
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

  const params = new URLSearchParams({ limit: "20", offset: String(offset) });
  if (query) params.set("q", query);
  if (state) params.set("state", state);
  if (instanceID) params.set("instance_id", instanceID);
  if (visibility) params.set("visibility", visibility);
  if (!query) {
    params.set("folder_id", currentFolder ? currentFolder.folderId : "root");
  }

  const result = useMultiFiles(params, targets);
  const total = result.data?.total;
  useEffect(() => {
    if (!result.isSuccess || result.isFetching || total === undefined) return;
    const lastOffset = Math.max(0, Math.ceil(total / 20) - 1) * 20;
    setOffset((current) => Math.min(current, lastOffset));
  }, [total, result.isSuccess, result.isFetching]);

  const selected: MultiFileItem | undefined =
    result.data?.items.find((item) => item.key === selectedKey) ??
    (!detailClosed ? result.data?.items[0] : undefined);

  const choose = (item: MultiFileItem) => {
    setSelectedKey(item.key);
    setDetailClosed(false);
    if (mobile) setMobileOpen(true);
  };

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
            onClick={() => {
              setCurrentFolder(null);
              setOffset(0);
            }}
          >
            根目录
          </button>
          {breadcrumbs.map((folder) => (
            <span key={folder.id} className="folder-crumb-sep">
              <ChevronRight />
              <button
                type="button"
                onClick={() => {
                  setCurrentFolder({
                    nodeId: currentFolder.nodeId,
                    folderId: folder.id,
                  });
                  setOffset(0);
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
          <div className="file-list">
            {view === "list" || view === "details" ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>名称</th>
                      <th>节点</th>
                      {view === "details" && <th>存储实例</th>}
                      {view === "details" && <th>状态</th>}
                      <th>创建日期</th>
                      <th>大小</th>
                      <th className="visibility-column">可见性</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleFolders.map((item) => (
                      <tr key={item.key}>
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
                            }}
                          >
                            <span className="file-thumbnail">
                              <FolderIcon />
                            </span>
                            <span className="filename" title={item.folder.name}>
                              {item.folder.name}
                            </span>
                          </button>
                        </td>
                        <td>{item.node.name}</td>
                        {view === "details" && <td>文件夹</td>}
                        {view === "details" && (
                          <td>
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
                        <td className="mono">
                          {formatTime(item.folder.created_at)}
                        </td>
                        <td className="mono">—</td>
                        <td className="visibility-cell">—</td>
                      </tr>
                    ))}
                    {result.data.items.map((item) => (
                      <tr
                        key={item.key}
                        className={selected?.key === item.key ? "selected" : ""}
                      >
                        <td>
                          <button
                            className="filename-button"
                            aria-label={`查看 ${item.file.name} 详情`}
                            onClick={() => choose(item)}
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
                        <td>{item.node.name}</td>
                        {view === "details" && (
                          <td>
                            <ProviderLabel instance={item.instance} />
                          </td>
                        )}
                        {view === "details" && (
                          <td>
                            <FileBadge file={item.file} />
                          </td>
                        )}
                        <td className="mono">
                          {formatTime(item.file.created_at)}
                        </td>
                        <td className="mono">{formatBytes(item.file.size)}</td>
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
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              (visibleFolders.length > 0 || result.data.items.length > 0) && (
                <ul className={`file-view file-view-${view}`} aria-label="文件">
                  {visibleFolders.map((item) => (
                    <li key={item.key}>
                      <button
                        type="button"
                        className="file-tile"
                        aria-label={`打开文件夹 ${item.folder.name}`}
                        onClick={() => {
                          setCurrentFolder({
                            nodeId: item.node.id,
                            folderId: item.folder.id,
                          });
                          setOffset(0);
                        }}
                      >
                        <FolderIcon />
                        <span className="filename" title={item.folder.name}>
                          {item.folder.name}
                        </span>
                      </button>
                    </li>
                  ))}
                  {result.data.items.map((item) => (
                    <li key={item.key}>
                      <button
                        type="button"
                        className="file-tile"
                        aria-label={`查看 ${item.file.name} 详情`}
                        aria-pressed={
                          selected?.key === item.key &&
                          !detailClosed &&
                          (!mobile || mobileOpen)
                        }
                        onClick={() => choose(item)}
                      >
                        <FileThumbnail file={item.file} client={item.client} />
                        <span className="filename" title={item.file.name}>
                          {item.file.name}
                        </span>
                      </button>
                    </li>
                  ))}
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
              <span>
                显示 {result.data.items.length} 个文件，共 {result.data.total}{" "}
                个
              </span>
              {result.data.total > 20 ? (
                <div className="pagination">
                  <button
                    aria-label="上一页"
                    className="icon-button"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - 20))}
                  >
                    <ChevronLeft />
                  </button>
                  <span>{Math.floor(offset / 20) + 1}</span>
                  <button
                    aria-label="下一页"
                    className="icon-button"
                    disabled={offset + 20 >= result.data.total}
                    onClick={() => setOffset(offset + 20)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              ) : (
                <span>
                  按上传时间排序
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
          />
        </Dialog>
      )}
      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        folderId={currentFolder?.folderId ?? null}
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
    </>
  );
}
