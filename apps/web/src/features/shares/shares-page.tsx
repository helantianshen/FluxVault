import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  ExternalLink,
  Clock,
  Ban,
  RotateCw,
  Trash2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { Share } from "../../api/types";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { LoadingState, ErrorState, EmptyState } from "../../components/states";
import { errorMessage, formatTime } from "../../lib/utils";
import { useAuth } from "../auth/auth";
import { EditShareExpiryDialog, type MultiShareItem } from "./share-dialogs";

const statusLabel: Record<Share["status"], { text: string; tone: string }> = {
  active: { text: "有效中", tone: "ok" },
  expired: { text: "已过期", tone: "warn" },
  revoked: { text: "已停止", tone: "muted" },
};

export function SharesPage() {
  const cache = useQueryClient();
  const { connectedNodes } = useAuth();
  const [editing, setEditing] = useState<MultiShareItem | null>(null);
  const [deleting, setDeleting] = useState<MultiShareItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const sharesQuery = useQuery({
    queryKey: [
      "shares",
      connectedNodes.map((n) => `${n.node.id}:${n.node.admin}`),
    ],
    enabled: connectedNodes.length > 0,
    queryFn: async (): Promise<MultiShareItem[]> => {
      const results = await Promise.all(
        connectedNodes.map(async (target) => {
          const res = await target.client.json<{ items: Share[] }>(
            "/shares",
            "GET",
          );
          return res.items.map((share) => ({
            key: `${target.node.id}:${share.id}`,
            share,
            node: target.node,
            client: target.client,
          }));
        }),
      );
      return results
        .flat()
        .sort((a, b) => b.share.created_at.localeCompare(a.share.created_at));
    },
  });

  function refresh() {
    void cache.invalidateQueries({ queryKey: ["shares"] });
  }

  async function copyShareUrl(item: MultiShareItem) {
    const origin = item.node.public || item.node.admin;
    const url = new URL(`/g/${item.share.code}`, origin).href;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("已复制分享链接");
    } catch {
      toast.error(`复制失败，链接为：${url}`);
    }
  }

  async function toggleRevoke(item: MultiShareItem) {
    const nextRevoked = item.share.status !== "revoked";
    try {
      await item.client.json<Share>(`/shares/${item.share.id}`, "PATCH", {
        revoked: nextRevoked,
      });
      toast.success(nextRevoked ? "已停止该分享" : "已恢复该分享");
      refresh();
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleting.client.request(`/shares/${deleting.share.id}`, {
        method: "DELETE",
      });
      toast.success("已删除分享记录");
      setDeleting(null);
      refresh();
    } catch (cause) {
      toast.error(errorMessage(cause));
    } finally {
      setDeleteBusy(false);
    }
  }

  const items = sharesQuery.data ?? [];

  return (
    <div className="page-grid">
      <div className="page-head">
        <div>
          <h1>分享管理</h1>
          <p className="subtitle">
            查看所有已创建的公开分享链接，随时调整有效期或停止访问。
          </p>
        </div>
        <Button variant="secondary" onClick={refresh}>
          <RefreshCw />
          刷新
        </Button>
      </div>

      {sharesQuery.isPending && <LoadingState />}
      {sharesQuery.isError && (
        <ErrorState
          message={errorMessage(sharesQuery.error)}
          retry={() => void sharesQuery.refetch()}
        />
      )}
      {sharesQuery.isSuccess && items.length === 0 && (
        <EmptyState
          title="暂无分享记录"
          description="在「文件」页面选择公开文件并点击「分享」或右键「复制分享链接」，即可创建带有效期的分享。"
        />
      )}
      {sharesQuery.isSuccess && items.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>分享名称</th>
                <th>节点</th>
                <th>文件数</th>
                <th>状态</th>
                <th>有效期</th>
                <th>创建时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const st = statusLabel[item.share.status];
                const origin = item.node.public || item.node.admin;
                const url = new URL(`/g/${item.share.code}`, origin).href;
                return (
                  <tr key={item.key}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{item.share.title}</div>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--muted)",
                          fontFamily: "monospace",
                        }}
                      >
                        /g/{item.share.code}
                      </div>
                    </td>
                    <td>{item.node.name}</td>
                    <td>{item.share.file_count} 个文件</td>
                    <td>
                      <span className={`badge ${st.tone}`}>{st.text}</span>
                    </td>
                    <td>
                      {item.share.expires_at
                        ? formatTime(item.share.expires_at)
                        : "永久有效"}
                    </td>
                    <td>{formatTime(item.share.created_at)}</td>
                    <td>
                      <div className="selection-bar-actions">
                        <button
                          type="button"
                          onClick={() => void copyShareUrl(item)}
                          title="复制分享链接"
                        >
                          <Copy />
                          复制
                        </button>
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-link-inline"
                          title="新窗口打开"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            height: 28,
                            padding: "0 10px",
                            borderRadius: 7,
                            border: "1px solid var(--line)",
                            background: "var(--surface-subtle)",
                            fontSize: 12,
                          }}
                        >
                          <ExternalLink style={{ width: 13, height: 13 }} />
                          打开
                        </a>
                        <button type="button" onClick={() => setEditing(item)}>
                          <Clock />
                          改有效期
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleRevoke(item)}
                        >
                          {item.share.status === "revoked" ? (
                            <>
                              <RotateCw />
                              恢复
                            </>
                          ) : (
                            <>
                              <Ban />
                              停止
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className="is-danger"
                          onClick={() => setDeleting(item)}
                        >
                          <Trash2 />
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <EditShareExpiryDialog
        item={editing}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        onUpdated={refresh}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={deleting ? `删除分享「${deleting.share.title}」？` : ""}
        description="删除后该分享链接将立即失效且无法恢复，不会删除原文件。"
        onConfirm={() => void confirmDelete()}
        busy={deleteBusy}
      />
    </div>
  );
}
