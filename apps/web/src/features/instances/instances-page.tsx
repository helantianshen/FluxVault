import { RefreshCw, Server, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "../../components/ui/button";
import { LoadingState, ErrorState, EmptyState } from "../../components/states";
import { useAllNodeInstances } from "./queries";
import { providerLabels } from "./instance-presentation";
import { errorMessage } from "../../lib/utils";

export function InstancesPage() {
  const navigate = useNavigate();
  const query = useAllNodeInstances();
  const groups = query.data ?? [];
  const allItems = groups.flatMap((group) =>
    group.items.map((instance) => ({
      instance,
      node: group.node,
      nodeOnline: group.online,
    })),
  );
  const offlineNodes = groups.filter((group) => !group.online);

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>存储实例</h1>
          <p>
            集中查看全部 API
            节点的存储实例与在线状态。如需添加或配置实例，请进入对应「API
            节点」操作。
          </p>
        </div>
        <div className="row-actions">
          <Button
            variant="secondary"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw />
            刷新状态
          </Button>
          <Button onClick={() => void navigate("/nodes")}>
            <Server />
            前往 API 节点管理
          </Button>
        </div>
      </div>

      {offlineNodes.length > 0 && (
        <div className="inline-note">
          <ShieldCheck />
          以下节点当前离线或未登录，暂无法获取其存储实例：
          {offlineNodes
            .map((g) => `${g.node.name}（${g.error ?? "离线"}）`)
            .join("、")}
        </div>
      )}

      {query.isPending ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState
          message={errorMessage(query.error)}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : !allItems.length ? (
        <EmptyState
          title="暂无存储实例"
          description="请前往「API 节点」进入任意在线节点并添加存储实例。"
        />
      ) : (
        <div className="table-scroll surface-table">
          <table>
            <thead>
              <tr>
                <th>实例名称</th>
                <th>所属节点</th>
                <th>存储源</th>
                <th>访问策略</th>
                <th>凭据状态</th>
                <th>在线与启用状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {allItems.map(({ instance, node, nodeOnline }) => {
                const configured = instance.configured ?? false;
                return (
                  <tr key={`${node.id}:${instance.id}`}>
                    <td>
                      <span className="filename">{instance.name}</span>
                      <span className="file-date mono">{instance.id}</span>
                    </td>
                    <td>
                      <span className="filename">{node.name}</span>
                      <span
                        className={`badge ${nodeOnline ? "ready" : "disabled"}`}
                      >
                        {nodeOnline ? "节点在线" : "节点离线"}
                      </span>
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
                        className={`badge ${
                          nodeOnline && instance.enabled ? "ready" : "disabled"
                        }`}
                      >
                        {!nodeOnline
                          ? "离线"
                          : instance.enabled
                            ? "在线 · 已启用"
                            : "已禁用"}
                      </span>
                    </td>
                    <td>
                      <Button
                        variant="secondary"
                        onClick={() => void navigate("/nodes")}
                      >
                        前往节点管理
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
