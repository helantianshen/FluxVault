import { Info } from "lucide-react";
import { useSystem } from "./queries";
import { LoadingState, ErrorState } from "../../components/states";
import { errorMessage, formatBytes } from "../../lib/utils";

export function SettingsPage() {
  const query = useSystem();
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>系统设置</h1>
          <p>查看当前服务的运行与认证配置。</p>
        </div>
      </div>
      {query.isPending ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState
          message={errorMessage(query.error)}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <section className="settings">
          <h2>运行环境</h2>
          <dl className="settings-list">
            <div>
              <dt>当前模式</dt>
              <dd>
                <span className="badge neutral">
                  {
                    {
                      d1: "D1 持久化",
                      sqlite: "SQLite 持久化",
                      mock: "Mock 演示",
                    }[query.data.mode]
                  }
                </span>
              </dd>
            </div>
            <div>
              <dt>后端实现</dt>
              <dd>
                {query.data.backend === "go"
                  ? "Go Native"
                  : "TypeScript Worker"}
                <small>版本 {query.data.version}</small>
              </dd>
            </div>
            <div>
              <dt>数据库</dt>
              <dd>
                {
                  {
                    d1: "Cloudflare D1",
                    sqlite: "本地 SQLite",
                    memory: "进程内模拟数据",
                  }[query.data.database]
                }
                <small>
                  {query.data.database === "memory"
                    ? "数据在后端重启后清空"
                    : "元数据已持久化，文件正文由存储实例管理"}
                </small>
              </dd>
            </div>
            <div>
              <dt>登录会话</dt>
              <dd>
                面板账号
                <small>当前标签页刷新后保持登录，直到会话过期或退出</small>
              </dd>
            </div>
            <div>
              <dt>文件上传上限</dt>
              <dd>
                {query.data.max_file_bytes === 0
                  ? "不限直传（失败可改用分片）"
                  : `${formatBytes(query.data.max_file_bytes)} 直传（超限或失败可分片）`}
                <small>
                  {query.data.max_total_bytes === null
                    ? query.data.max_file_bytes === 0
                      ? "已开启不限直传大小；若单次直传报错，可自定义单片大小（单位 MiB）分片上传"
                      : `当前单次直传上限 ${formatBytes(query.data.max_file_bytes)}；超限或失败时可自定义分片大小（单位 MiB）上传`
                    : `对象存储总量 ${formatBytes(query.data.max_total_bytes)}，不代表真实 Provider 限制`}
                </small>
              </dd>
            </div>
            <div>
              <dt>凭据管理</dt>
              <dd>环境变量 / Cloudflare Secret</dd>
            </div>
          </dl>
          <div className="inline-note">
            <Info />
            初始管理员和存储凭据由 API 的部署环境管理。
          </div>
        </section>
      )}
    </>
  );
}
