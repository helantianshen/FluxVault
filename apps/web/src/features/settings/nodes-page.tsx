import { Link2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  checkConnection,
  restoreSessionForOrigin,
  type ApiNode,
} from "../../api/connection";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "../auth/auth";
import { ConnectionDialog, NodeLoginDialog } from "./connection-dialog";

type ProbeResult = {
  state: "checking" | "ok" | "error";
  message?: string;
};

export function NodesPage() {
  const { nodes, activeNode, removeNode, refreshConnections } = useAuth();
  const [addOpen, setAddOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<ApiNode | null>(null);
  const [loginTarget, setLoginTarget] = useState<ApiNode | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApiNode | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeResult>>({});

  async function handleCheckNode(node: ApiNode) {
    setProbes((prev) => ({ ...prev, [node.id]: { state: "checking" } }));
    try {
      await checkConnection(
        { admin: node.admin, public: node.public },
        AbortSignal.timeout(8000),
      );
      setProbes((prev) => ({
        ...prev,
        [node.id]: { state: "ok", message: "连接正常" },
      }));
      toast.success(`${node.name} 连接正常`);
    } catch (cause) {
      const msg = errorMessage(cause);
      setProbes((prev) => ({
        ...prev,
        [node.id]: { state: "error", message: msg },
      }));
      toast.error(`${node.name}：${msg}`);
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>API 节点</h1>
          <p>管理并切换面板连接的 FluxVault API 服务节点。</p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus />
          添加 API 节点
        </Button>
      </div>
      <section className="settings">
        <div className="node-list">
          {nodes.map((node) => {
            const isActive = node.id === activeNode?.id;
            const hasSession = Boolean(restoreSessionForOrigin(node.admin));
            const probe = probes[node.id];
            return (
              <div
                key={node.id}
                className={`node-card ${isActive ? "is-active" : ""}`}
              >
                <div className="node-card-header">
                  <div className="node-card-title">
                    <strong>{node.name}</strong>
                    {isActive && <span className="badge info">当前使用</span>}
                    {node.builtin && (
                      <span className="badge neutral">默认</span>
                    )}
                    <span
                      className={`badge ${hasSession ? "success" : "neutral"}`}
                    >
                      {hasSession ? "已登录" : "未登录"}
                    </span>
                    {probe?.state === "ok" && (
                      <span className="badge success">可连接</span>
                    )}
                    {probe?.state === "error" && (
                      <span className="badge danger">异常</span>
                    )}
                  </div>
                  <div className="node-actions">
                    {!hasSession && (
                      <Button onClick={() => setLoginTarget(node)}>
                        <Link2 />
                        连接并登录
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      disabled={probe?.state === "checking"}
                      onClick={() => void handleCheckNode(node)}
                    >
                      <RefreshCw />
                      {probe?.state === "checking" ? "检测中…" : "检测"}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setEditingNode(node)}
                    >
                      <Pencil />
                      编辑
                    </Button>
                    {nodes.length > 1 && (
                      <Button
                        variant="ghost"
                        aria-label={`删除 ${node.name}`}
                        onClick={() => setDeleteTarget(node)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </div>
                <dl className="node-meta">
                  <div>
                    <dt>管理 API</dt>
                    <dd className="mono break-all">{node.admin}</dd>
                  </div>
                  <div>
                    <dt>公开 API</dt>
                    <dd className="mono break-all">
                      {node.public || "未配置"}
                    </dd>
                  </div>
                </dl>
                {probe?.state === "error" && probe.message && (
                  <p className="form-error">{probe.message}</p>
                )}
              </div>
            );
          })}
        </div>
        <ConnectionDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          mode="add"
          onAdded={(created) => {
            refreshConnections();
            if (restoreSessionForOrigin(created.admin)) {
              toast.success(`节点「${created.name}」已连接`);
            }
          }}
        />
        <ConnectionDialog
          open={editingNode !== null}
          onOpenChange={(open) => {
            if (!open) setEditingNode(null);
          }}
          mode="edit"
          node={editingNode}
        />
        <NodeLoginDialog
          node={loginTarget}
          open={loginTarget !== null}
          onOpenChange={(open) => {
            if (!open) setLoginTarget(null);
          }}
          onSuccess={(target) => {
            refreshConnections();
            toast.success(`已连接节点：${target.name}`);
          }}
        />
        <ConfirmDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title="删除 API 节点"
          description={
            deleteTarget
              ? `确认从面板移除节点「${deleteTarget.name}」（${deleteTarget.admin}）吗？这不会影响远端 API 服务器上的数据。`
              : ""
          }
          onConfirm={() => {
            if (!deleteTarget) return;
            const target = deleteTarget;
            setDeleteTarget(null);
            removeNode(target.id);
            toast.success(`已移除节点：${target.name}`);
          }}
        />
      </section>
    </>
  );
}
