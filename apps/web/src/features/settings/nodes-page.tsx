import {
  ArrowLeft,
  HardDrive,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Pencil,
} from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  checkConnection,
  restoreSessionForOrigin,
  type ApiNode,
} from "../../api/connection";
import type { ApiClient } from "../../api/client";
import type { Instance } from "../../api/types";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { LoadingState, ErrorState, EmptyState } from "../../components/states";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "../auth/auth";
import { InstanceForm } from "../instances/instance-form";
import { providerLabels } from "../instances/instance-presentation";
import { NodeLoginDialog } from "./connection-dialog";

type ProbeResult = {
  state: "checking" | "ok" | "error";
  message?: string;
};

export function NodesPage() {
  const { nodes, activeNode, connectedNodes, refreshConnections } = useAuth();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [loginTarget, setLoginTarget] = useState<ApiNode | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeResult>>({});

  const selectedNode =
    selectedNodeId !== null
      ? (nodes.find((n) => n.id === selectedNodeId) ?? null)
      : null;
  const selectedConnected = selectedNode
    ? (connectedNodes.find((c) => c.node.id === selectedNode.id) ?? null)
    : null;

  if (selectedNode) {
    return (
      <NodeInstancesView
        node={selectedNode}
        nodeClient={selectedConnected?.client ?? null}
        onBack={() => setSelectedNodeId(null)}
        onLogin={() => setLoginTarget(selectedNode)}
        loginDialog={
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
        }
      />
    );
  }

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
          <p>进入任意已接入节点管理其存储实例，并查看节点连接状态。</p>
        </div>
      </div>
      <div className="inline-note">
        <ShieldCheck />
        <span>
          节点增删由服务器全局脚本或命令配置（<code>sudo fluxvault</code> → 查询
          / 设置 → 面板设置 → 设置节点），面板内仅管理各节点的存储实例。
        </span>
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
                    <Button onClick={() => setSelectedNodeId(node.id)}>
                      <HardDrive />
                      管理存储实例
                    </Button>
                    {!hasSession && (
                      <Button
                        variant="secondary"
                        onClick={() => setLoginTarget(node)}
                      >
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
      </section>
    </>
  );
}

function NodeInstancesView({
  node,
  nodeClient,
  onBack,
  onLogin,
  loginDialog,
}: {
  node: ApiNode;
  nodeClient: ApiClient | null;
  onBack: () => void;
  onLogin: () => void;
  loginDialog: React.ReactNode;
}) {
  const cache = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Instance | null>(null);
  const [removing, setRemoving] = useState<Instance | null>(null);

  const query = useQuery({
    queryKey: ["node-instances", node.id],
    enabled: nodeClient !== null,
    queryFn: ({ signal }) =>
      nodeClient!.request<{ items: Instance[] }>("/instances", { signal }),
  });

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      nodeClient!.json(`/instances/${id}`, "PATCH", { enabled }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ["node-instances", node.id] });
      void cache.invalidateQueries({ queryKey: ["instances"] });
      void cache.invalidateQueries({ queryKey: ["all-instances"] });
      toast.success("实例状态已更新");
    },
    onError: (cause) => toast.error(errorMessage(cause)),
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      nodeClient!.request(`/instances/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ["node-instances", node.id] });
      void cache.invalidateQueries({ queryKey: ["instances"] });
      void cache.invalidateQueries({ queryKey: ["all-instances"] });
      setRemoving(null);
      toast.success("实例已删除");
    },
    onError: (cause) => toast.error(errorMessage(cause)),
  });

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{node.name} · 存储实例</h1>
          <p className="mono">{node.admin}</p>
        </div>
        <div className="row-actions">
          <Button variant="secondary" onClick={onBack}>
            <ArrowLeft />
            返回节点列表
          </Button>
          {nodeClient ? (
            <Button onClick={() => setCreating(true)}>
              <Plus />
              添加存储实例
            </Button>
          ) : (
            <Button onClick={onLogin}>
              <Link2 />
              连接并登录节点
            </Button>
          )}
        </div>
      </div>

      {!nodeClient ? (
        <EmptyState
          title="当前节点尚未登录"
          description="请先连接并登录该 API 节点，然后在此添加或管理存储实例。"
        />
      ) : query.isPending ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState
          message={errorMessage(query.error)}
          retry={() => void query.refetch()}
        />
      ) : !query.data.items.length ? (
        <EmptyState
          title="该节点还没有存储实例"
          description="点击右上角「添加存储实例」，直接填写 Telegram / S3 / GitHub 凭据参数即可接入。"
        />
      ) : (
        <div className="table-scroll surface-table">
          <table>
            <thead>
              <tr>
                <th>实例名称</th>
                <th>存储源</th>
                <th>访问策略</th>
                <th>凭据状态</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((instance) => {
                const configured = instance.configured ?? false;
                return (
                  <tr key={instance.id}>
                    <td>
                      <span className="filename">{instance.name}</span>
                      <span className="file-date mono">{instance.id}</span>
                    </td>
                    <td>{providerLabels[instance.provider]}</td>
                    <td>
                      {instance.private_supported ? "支持私有" : "仅限公开"}
                    </td>
                    <td>
                      <span
                        className={`badge ${configured ? "ready" : "neutral"}`}
                      >
                        {configured ? "已配置" : "未配置凭据"}
                      </span>
                      <span className="file-date mono">
                        {instance.secret_ref}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${instance.enabled ? "ready" : "disabled"}`}
                      >
                        {instance.enabled ? "已启用" : "已禁用"}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          variant="ghost"
                          disabled={toggle.isPending}
                          onClick={() =>
                            toggle.mutate({
                              id: instance.id,
                              enabled: !instance.enabled,
                            })
                          }
                        >
                          {instance.enabled ? "禁用" : "启用"}
                        </Button>
                        <button
                          className="icon-button"
                          aria-label={`编辑 ${instance.name}`}
                          onClick={() => setEditing(instance)}
                        >
                          <Pencil />
                        </button>
                        <button
                          className="icon-button"
                          aria-label={`删除 ${instance.name}`}
                          onClick={() => setRemoving(instance)}
                        >
                          <Trash2 />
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

      {nodeClient && (
        <>
          <InstanceForm
            open={creating}
            onOpenChange={(open) => {
              setCreating(open);
              if (!open) {
                void cache.invalidateQueries({
                  queryKey: ["node-instances", node.id],
                });
              }
            }}
            targetClient={nodeClient}
            nodeName={node.name}
          />
          <InstanceForm
            key={editing?.id ?? "none"}
            open={editing !== null}
            onOpenChange={(open) => {
              if (!open) {
                setEditing(null);
                void cache.invalidateQueries({
                  queryKey: ["node-instances", node.id],
                });
              }
            }}
            targetClient={nodeClient}
            nodeName={node.name}
            editing={editing}
          />
          <ConfirmDialog
            open={removing !== null}
            onOpenChange={(open) => {
              if (!open) setRemoving(null);
            }}
            title={`删除实例 ${removing?.name ?? ""}？`}
            description="有关联文件的实例无法删除。请先处理所有文件记录。"
            busy={remove.isPending}
            onConfirm={() => {
              if (removing) remove.mutate(removing.id);
            }}
          />
        </>
      )}
      {loginDialog}
    </>
  );
}
