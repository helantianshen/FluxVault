import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, LockKeyhole, Copy, RotateCw, BookOpen } from "lucide-react";
import { toast } from "sonner";
import type { APIKey, KeySecret } from "../../api/types";
import { useAuth } from "../auth/auth";
import { useInstances } from "../instances/queries";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Select } from "../../components/ui/select";
import { LoadingState, ErrorState, EmptyState } from "../../components/states";
import { copyToClipboard, errorMessage, formatTime } from "../../lib/utils";
import { KeyForm } from "./key-form";
import { KeyStatusBadge } from "./key-presentation";
export function KeysPage() {
  const { client, connection, activeNode } = useAuth();
  const instances = useInstances();
  const cache = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<KeySecret | null>(null);
  const [docLang, setDocLang] = useState<"curl" | "js">("curl");
  const [selectedInstanceId, setSelectedInstanceId] = useState("");
  const [confirm, setConfirm] = useState<{
    key: APIKey;
    action: "revoke" | "rotate";
  } | null>(null);
  const query = useQuery({
    queryKey: ["keys"],
    queryFn: ({ signal }) =>
      client.request<{ items: APIKey[] }>("/keys", { signal }),
  });
  const status = useMutation({
    mutationFn: ({ id, status }: { id: string; status: APIKey["status"] }) =>
      client.json(`/keys/${id}`, "PATCH", { status }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ["keys"] });
      setConfirm(null);
      toast.success("密钥状态已更新");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const rotate = useMutation({
    mutationFn: (id: string) =>
      client.json<KeySecret>(`/keys/${id}/rotate`, "POST"),
    onSuccess: (value) => {
      void cache.invalidateQueries({ queryKey: ["keys"] });
      setConfirm(null);
      setSecret(value);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>API Key</h1>
          <p>为每个调用方分配独立的访问权限。</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus />
          创建密钥
        </Button>
      </div>
      <div className="section-intro">
        <h2>调用方密钥</h2>
        <p>文件归属跟随 Key ID，轮换密钥不会改变归属。</p>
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
      ) : !query.data.items.length ? (
        <EmptyState
          title="还没有 API Key"
          description="创建一个密钥，让外部程序开始上传和管理文件。"
        />
      ) : (
        <div className="table-scroll surface-table">
          <table>
            <thead>
              <tr>
                <th>名称</th>
                <th>密钥前缀</th>
                <th>权限</th>
                <th>有效期</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((key) => (
                <tr key={key.id}>
                  <td>
                    <span className="filename">{key.name}</span>
                    <span className="file-date">
                      创建于 {formatTime(key.created_at)}
                    </span>
                  </td>
                  <td className="mono">{key.prefix}…</td>
                  <td>
                    <div className="scope-tags">
                      {key.scopes.map((scope) => (
                        <code key={scope}>{scope}</code>
                      ))}
                    </div>
                  </td>
                  <td>
                    {key.expires_at ? formatTime(key.expires_at) : "永不过期"}
                  </td>
                  <td>
                    <KeyStatusBadge apiKey={key} />
                  </td>
                  <td>
                    <div className="row-actions">
                      <Button
                        variant="ghost"
                        disabled={key.status === "revoked" || status.isPending}
                        onClick={() =>
                          status.mutate({
                            id: key.id,
                            status:
                              key.status === "enabled" ? "disabled" : "enabled",
                          })
                        }
                      >
                        {key.status === "disabled" ? "启用" : "禁用"}
                      </Button>
                      <button
                        className="icon-button"
                        aria-label={`轮换 ${key.name}`}
                        disabled={key.status === "revoked"}
                        onClick={() => setConfirm({ key, action: "rotate" })}
                      >
                        <RotateCw />
                      </button>
                      <Button
                        variant="ghost"
                        disabled={key.status === "revoked"}
                        onClick={() => setConfirm({ key, action: "revoke" })}
                      >
                        撤销
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="inline-note">
        <LockKeyhole />
        API Key 用于 Public
        API，不具备管理员权限。禁用、撤销或过期后，下次请求即被拒绝。
      </div>
      <ApiIntegrationDocs
        baseUrl={(
          activeNode?.public ||
          connection.public ||
          window.location.origin
        ).replace(/\/+$/, "")}
        instances={instances.data?.items ?? []}
        selectedInstanceId={
          selectedInstanceId ||
          instances.data?.items.find((i) => i.enabled)?.id ||
          instances.data?.items[0]?.id ||
          "<instance_id>"
        }
        onSelectInstance={setSelectedInstanceId}
        lang={docLang}
        onChangeLang={setDocLang}
      />
      <KeyForm
        open={creating}
        onOpenChange={setCreating}
        onCreated={setSecret}
      />
      <Dialog
        open={!!secret}
        onOpenChange={(open) => {
          if (!open) setSecret(null);
        }}
        title="保存你的密钥"
        description="密钥原文只显示这一次。关闭后无法再次查看，请保存到安全位置。"
      >
        <div className="secret-result">
          <strong>{secret?.api_key.name}</strong>
          <code data-testid="one-time-secret">{secret?.secret}</code>
          <Button
            variant="secondary"
            onClick={() => {
              if (secret)
                void copyToClipboard(secret.secret)
                  .then(() => toast.success("密钥已复制"))
                  .catch(() => toast.error("复制失败，请手动选择密钥"));
            }}
          >
            <Copy />
            复制密钥
          </Button>
        </div>
        <div className="dialog-actions">
          <Button onClick={() => setSecret(null)}>已保存，关闭</Button>
        </div>
      </Dialog>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          confirm?.action === "rotate"
            ? `轮换 ${confirm.key.name}？`
            : `撤销 ${confirm?.key.name ?? ""}？`
        }
        description={
          confirm?.action === "rotate"
            ? "旧密钥会立即失效。Key ID 和已有文件归属保持不变。"
            : "撤销后永久无法恢复。文件仍然保留，管理员可以继续管理。"
        }
        label={confirm?.action === "rotate" ? "确认轮换" : "永久撤销"}
        busy={status.isPending || rotate.isPending}
        onConfirm={() => {
          if (confirm?.action === "rotate") rotate.mutate(confirm.key.id);
          else if (confirm)
            status.mutate({ id: confirm.key.id, status: "revoked" });
        }}
      />
    </>
  );
}

function ApiIntegrationDocs({
  baseUrl,
  instances,
  selectedInstanceId,
  onSelectInstance,
  lang,
  onChangeLang,
}: {
  baseUrl: string;
  instances: Array<{
    id: string;
    name: string;
    provider: string;
    enabled: boolean;
  }>;
  selectedInstanceId: string;
  onSelectInstance: (id: string) => void;
  lang: "curl" | "js";
  onChangeLang: (lang: "curl" | "js") => void;
}) {
  const snippets =
    lang === "curl"
      ? [
          {
            title: "1. 上传文件（需要 upload 权限）",
            desc: "以原始二进制流作为请求体，支持 visibility=public 或 private。",
            code: `curl -X POST "${baseUrl}/api/v1/files?name=demo.png&instance_id=${selectedInstanceId}&visibility=public" \\\n  -H "Authorization: Bearer <你的_API_KEY>" \\\n  -H "Content-Type: image/png" \\\n  --data-binary "@./demo.png"`,
          },
          {
            title: "2. 列出当前密钥的文件（需要 read 权限）",
            desc: "分页查询当前 API Key 归属的文件列表。",
            code: `curl "${baseUrl}/api/v1/files?limit=20&offset=0" \\\n  -H "Authorization: Bearer <你的_API_KEY>"`,
          },
          {
            title: "3. 下载 / 读取文件（私有文件需 read 权限，公开文件免鉴权）",
            desc: "直接返回文件流或 302 跳转至安全下载源。",
            code: `curl -L "${baseUrl}/api/v1/files/<FILE_ID>/content" \\\n  -H "Authorization: Bearer <你的_API_KEY>" -o output.bin`,
          },
          {
            title: "4. 删除文件（需要 delete 权限）",
            desc: "删除文件记录；非 Telegram 存储会同步删除远端对象，成功返回 204。",
            code: `curl -X DELETE "${baseUrl}/api/v1/files/<FILE_ID>" \\\n  -H "Authorization: Bearer <你的_API_KEY>"`,
          },
        ]
      : [
          {
            title: "1. 上传文件（需要 upload 权限）",
            desc: "在浏览器或 Node.js 中使用 fetch 发送文件二进制。",
            code: `const res = await fetch(\n  "${baseUrl}/api/v1/files?name=demo.png&instance_id=${selectedInstanceId}&visibility=public",\n  {\n    method: "POST",\n    headers: {\n      Authorization: "Bearer <你的_API_KEY>",\n      "Content-Type": file.type || "application/octet-stream",\n    },\n    body: file,\n  },\n);\nconst created = await res.json();`,
          },
          {
            title: "2. 列出与读取文件（需要 read 权限）",
            desc: "获取当前密钥下的文件分页列表。",
            code: `const res = await fetch("${baseUrl}/api/v1/files?limit=20&offset=0", {\n  headers: { Authorization: "Bearer <你的_API_KEY>" },\n});\nconst { items, total } = await res.json();`,
          },
          {
            title: "3. 删除文件（需要 delete 权限）",
            desc: "HTTP 204 表示删除成功。",
            code: `const res = await fetch("${baseUrl}/api/v1/files/<FILE_ID>", {\n  method: "DELETE",\n  headers: { Authorization: "Bearer <你的_API_KEY>" },\n});`,
          },
        ];

  return (
    <section
      style={{
        marginTop: "1.75rem",
        padding: "1.1rem 1.25rem",
        borderRadius: "0.75rem",
        border: "1px solid var(--border)",
        background: "var(--surface)",
        display: "grid",
        gap: "1rem",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <div>
          <h2
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.45rem",
              margin: 0,
              fontSize: "1.05rem",
            }}
          >
            <BookOpen style={{ width: 17, height: 17 }} />
            API 对接文档
          </h2>
          <p className="file-date" style={{ marginTop: "0.25rem" }}>
            公开 API 基地址：<code>{baseUrl}</code> · 请求头携带{" "}
            <code>Authorization: Bearer &lt;API_KEY&gt;</code>
          </p>
        </div>
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          {instances.length > 0 && (
            <Select
              id="api-doc-instance"
              label="示例实例"
              value={selectedInstanceId}
              items={instances.map((inst) => ({
                value: inst.id,
                label: `${inst.name} (${inst.provider})`,
              }))}
              onValueChange={onSelectInstance}
            />
          )}
          <div style={{ display: "flex", gap: "0.35rem" }}>
            <Button
              type="button"
              variant={lang === "curl" ? "default" : "secondary"}
              onClick={() => onChangeLang("curl")}
            >
              cURL
            </Button>
            <Button
              type="button"
              variant={lang === "js" ? "default" : "secondary"}
              onClick={() => onChangeLang("js")}
            >
              JavaScript
            </Button>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gap: "0.85rem" }}>
        {snippets.map((item) => (
          <div
            key={item.title}
            style={{
              border: "1px solid var(--border)",
              borderRadius: "0.55rem",
              padding: "0.75rem 0.9rem",
              background: "var(--bg)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.5rem",
                marginBottom: "0.35rem",
              }}
            >
              <div>
                <strong style={{ fontSize: "0.92rem" }}>{item.title}</strong>
                <div className="file-date">{item.desc}</div>
              </div>
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  void copyToClipboard(item.code)
                    .then(() => toast.success("示例代码已复制"))
                    .catch(() => toast.error("复制失败，请手动复制"))
                }
              >
                <Copy style={{ width: 14, height: 14 }} />
                复制
              </Button>
            </div>
            <pre
              style={{
                margin: 0,
                padding: "0.6rem 0.75rem",
                borderRadius: "0.45rem",
                background: "rgba(15, 23, 42, 0.45)",
                overflowX: "auto",
                fontSize: "0.8rem",
                lineHeight: 1.5,
              }}
            >
              <code>{item.code}</code>
            </pre>
          </div>
        ))}
      </div>

      <div className="file-date">
        <strong>错误响应格式：</strong>
        <code>{`{ "error": { "code": "...", "message": "..." } }`}</code> ·
        常见状态码：<code>401</code> 密钥无效或过期、<code>403</code> 缺少对应
        scope 权限、<code>413</code> 超出单文件上限。
      </div>
    </section>
  );
}
