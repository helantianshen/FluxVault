import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { Instance } from "../../api/types";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Select } from "../../components/ui/select";
import { ErrorState, LoadingState } from "../../components/states";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "./auth";
import { useConsoleUser, type ConsoleUser } from "./use-console-user";

type UserScope = "read" | "upload" | "delete" | "share";

const ALL_SCOPES: UserScope[] = ["read", "upload", "delete", "share"];

const SCOPE_LABELS: Record<UserScope, string> = {
  read: "查看/下载",
  upload: "上传/建目录",
  delete: "删除/整理",
  share: "分享管理",
};

export function UsersPage() {
  const { client: activeClient, activeNode, connectedNodes } = useAuth();
  const [selectedNodeId, setSelectedNodeId] = useState(
    activeNode?.id ?? connectedNodes[0]?.node.id ?? "",
  );
  const targetConn =
    connectedNodes.find((item) => item.node.id === selectedNodeId) ??
    connectedNodes[0];
  const client = targetConn?.client ?? activeClient;
  const nodeKey = targetConn?.node.id ?? "default";

  const current = useConsoleUser().data;
  const cache = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ConsoleUser | null>(null);
  const [changingSelfPwd, setChangingSelfPwd] = useState(false);
  const [deleting, setDeleting] = useState<ConsoleUser | null>(null);

  const users = useQuery({
    queryKey: ["console-users", nodeKey],
    queryFn: ({ signal }) =>
      client.request<{ items: ConsoleUser[] }>("/users", { signal }),
  });

  const instancesQuery = useQuery({
    queryKey: ["instances", nodeKey, "for-users"],
    queryFn: ({ signal }) =>
      client.request<{ items: Instance[] }>("/instances", { signal }),
  });
  const nodeInstances = instancesQuery.data?.items ?? [];

  const remove = useMutation({
    mutationFn: (id: string) =>
      client.json(`/users/${encodeURIComponent(id)}`, "DELETE"),
    onSuccess: () => {
      setDeleting(null);
      void cache.invalidateQueries({ queryKey: ["console-users", nodeKey] });
      toast.success("账号已删除");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function formatInstances(user: ConsoleUser): string {
    if (user.role === "admin" || !user.allowed_instances) return "全部实例";
    if (!user.allowed_instances.length) return "无可用实例";
    const map = new Map(nodeInstances.map((i) => [i.id, i.name]));
    return user.allowed_instances.map((id) => map.get(id) ?? id).join("、");
  }

  function formatScopes(user: ConsoleUser): UserScope[] {
    if (user.role === "admin") return ALL_SCOPES;
    return (user.scopes as UserScope[] | undefined) ?? ALL_SCOPES;
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>用户管理</h1>
          <p>管理各节点账号密码、可见存储实例与操作权限。</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {connectedNodes.length > 1 && (
            <Select
              id="users-node-select"
              label="目标节点"
              value={nodeKey}
              items={connectedNodes.map((item) => ({
                value: item.node.id,
                label: item.node.name,
              }))}
              onValueChange={setSelectedNodeId}
            />
          )}
          <Button variant="secondary" onClick={() => setChangingSelfPwd(true)}>
            <KeyRound /> 修改我的密码
          </Button>
          <Button onClick={() => setAdding(true)}>
            <Plus /> 添加用户
          </Button>
        </div>
      </div>

      {users.isPending ? (
        <LoadingState />
      ) : users.error ? (
        <ErrorState
          message={errorMessage(users.error)}
          retry={() => {
            void users.refetch();
          }}
        />
      ) : (
        <div className="file-list table-scroll">
          <table>
            <thead>
              <tr>
                <th>用户名</th>
                <th>角色</th>
                <th>可见存储实例</th>
                <th>操作权限</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.data.items.map((user) => (
                <tr key={user.id}>
                  <td>
                    <span className="filename">{user.username}</span>
                    {user.id === "root" && (
                      <span className="file-date">初始管理员</span>
                    )}
                    {user.id === current?.id && user.id !== "root" && (
                      <span className="file-date">当前账号</span>
                    )}
                  </td>
                  <td>{user.role === "admin" ? "管理员" : "普通用户"}</td>
                  <td>{formatInstances(user)}</td>
                  <td>
                    {user.role === "admin" ? (
                      <span className="badge neutral">
                        <ShieldCheck style={{ width: 13, height: 13 }} />{" "}
                        全部权限
                      </span>
                    ) : (
                      <div className="scope-tags">
                        {formatScopes(user).length ? (
                          formatScopes(user).map((sc) => (
                            <code key={sc}>{SCOPE_LABELS[sc]}</code>
                          ))
                        ) : (
                          <span className="file-date">无操作权限</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <span
                      className={`badge ${user.disabled ? "danger" : "ready"}`}
                    >
                      {user.disabled ? "已禁用" : "正常"}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <Button
                        variant="ghost"
                        onClick={() => setEditing(user)}
                        aria-label={`编辑 ${user.username}`}
                      >
                        <Pencil style={{ width: 14, height: 14 }} />
                        {user.id === "root" ? "改密" : "编辑"}
                      </Button>
                      {user.id !== "root" && user.id !== current?.id && (
                        <Button
                          variant="ghost"
                          onClick={() => setDeleting(user)}
                          aria-label={`删除 ${user.username}`}
                        >
                          删除
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title="添加用户"
        description="管理员拥有全部实例与权限；普通用户可按需限制可见存储实例与操作权限。"
      >
        {adding && (
          <UserForm
            client={client}
            nodeKey={nodeKey}
            instances={nodeInstances}
            close={() => setAdding(false)}
          />
        )}
      </Dialog>

      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title={
          editing?.id === "root"
            ? `重置密码 · ${editing.username}`
            : `编辑用户 · ${editing?.username ?? ""}`
        }
        description={
          editing?.id === "root"
            ? "修改初始管理员密码（8 至 72 字节）。"
            : "可修改密码、角色、可见存储实例、操作权限或禁用状态。"
        }
      >
        {editing && (
          <UserForm
            client={client}
            nodeKey={nodeKey}
            instances={nodeInstances}
            initial={editing}
            isSelf={editing.id === current?.id}
            close={() => setEditing(null)}
          />
        )}
      </Dialog>

      <Dialog
        open={changingSelfPwd}
        onOpenChange={setChangingSelfPwd}
        title="修改当前账号密码"
        description="验证当前密码后更新为新密码（8 至 72 字节）。"
      >
        {changingSelfPwd && (
          <ChangeSelfPasswordForm
            client={client}
            close={() => setChangingSelfPwd(false)}
          />
        )}
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`删除 ${deleting?.username ?? ""}？`}
        description="删除后该账号不能继续访问 API，已上传的文件由管理员继续管理。"
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id);
        }}
        busy={remove.isPending}
      />
    </>
  );
}

function UserForm({
  client,
  nodeKey,
  instances,
  initial,
  isSelf,
  close,
}: {
  client: ReturnType<typeof useAuth>["client"];
  nodeKey: string;
  instances: Instance[];
  initial?: ConsoleUser;
  isSelf?: boolean;
  close: () => void;
}) {
  const isEdit = Boolean(initial);
  const isRoot = initial?.id === "root";
  const cache = useQueryClient();
  const [role, setRole] = useState<ConsoleUser["role"]>(
    initial?.role ?? "member",
  );
  const [scopes, setScopes] = useState<UserScope[]>(
    (initial?.scopes as UserScope[] | undefined) ?? [...ALL_SCOPES],
  );
  const [restrictInstances, setRestrictInstances] = useState<boolean>(
    Array.isArray(initial?.allowed_instances),
  );
  const [allowedInstances, setAllowedInstances] = useState<string[]>(
    initial?.allowed_instances ?? [],
  );
  const [disabled, setDisabled] = useState<boolean>(Boolean(initial?.disabled));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggleScope(sc: UserScope) {
    setScopes((prev) =>
      prev.includes(sc) ? prev.filter((item) => item !== sc) : [...prev, sc],
    );
  }

  function toggleInstance(id: string) {
    setAllowedInstances((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (
      (!isEdit || password.length > 0) &&
      (password.length < 8 || password.length > 72)
    ) {
      setError("密码长度需在 8 至 72 字节之间");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!isEdit) {
        await client.json("/users", "POST", {
          username: String(form.get("username")),
          password,
          role,
          scopes: role === "admin" ? ALL_SCOPES : scopes,
          allowed_instances:
            role === "admin" || !restrictInstances ? null : allowedInstances,
          disabled,
        });
        toast.success("账号已添加");
      } else if (isRoot) {
        await client.json(
          `/users/${encodeURIComponent(initial!.id)}`,
          "PATCH",
          {
            password,
          },
        );
        toast.success("管理员密码已更新");
      } else {
        await client.json(
          `/users/${encodeURIComponent(initial!.id)}`,
          "PATCH",
          {
            ...(password ? { password } : {}),
            role,
            scopes: role === "admin" ? ALL_SCOPES : scopes,
            allowed_instances:
              role === "admin" || !restrictInstances ? null : allowedInstances,
            disabled,
          },
        );
        toast.success("账号配置已更新");
      }
      void cache.invalidateQueries({ queryKey: ["console-users", nodeKey] });
      close();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      {!isEdit && (
        <>
          <label className="field-label" htmlFor="new-user-name">
            用户名
          </label>
          <input
            id="new-user-name"
            name="username"
            autoComplete="off"
            required
            maxLength={120}
            disabled={busy}
          />
        </>
      )}

      <label className="field-label" htmlFor="user-password-input">
        {isEdit && !isRoot ? "新密码（留空则不修改）" : "密码"}
      </label>
      <input
        id="user-password-input"
        name="password"
        type="password"
        autoComplete="new-password"
        required={!isEdit || isRoot}
        placeholder={isEdit && !isRoot ? "留空保持原密码" : "8 至 72 字节"}
        disabled={busy}
      />
      <p className="detail-help">使用 8 至 72 字节的密码。</p>

      {!isRoot && (
        <>
          <label className="field-label" htmlFor="user-role-select">
            角色
          </label>
          <Select
            id="user-role-select"
            label="角色"
            value={role}
            items={[
              { value: "member", label: "普通用户" },
              { value: "admin", label: "管理员" },
            ]}
            onValueChange={(value) =>
              setRole(value === "admin" ? "admin" : "member")
            }
            disabled={busy || isSelf}
          />

          {role === "member" && (
            <>
              <label className="field-label">可执行操作权限</label>
              <div
                style={{
                  display: "flex",
                  gap: "0.75rem",
                  flexWrap: "wrap",
                  marginBottom: "0.75rem",
                }}
              >
                {ALL_SCOPES.map((sc) => (
                  <label
                    key={sc}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={scopes.includes(sc)}
                      onChange={() => toggleScope(sc)}
                      disabled={busy}
                    />
                    <span>{SCOPE_LABELS[sc]}</span>
                  </label>
                ))}
              </div>

              <label className="field-label">可见存储实例范围</label>
              <div
                style={{
                  display: "flex",
                  gap: "0.75rem",
                  marginBottom: "0.5rem",
                }}
              >
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="radio"
                    name="instance-scope"
                    checked={!restrictInstances}
                    onChange={() => setRestrictInstances(false)}
                    disabled={busy}
                  />
                  <span>全部实例</span>
                </label>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="radio"
                    name="instance-scope"
                    checked={restrictInstances}
                    onChange={() => setRestrictInstances(true)}
                    disabled={busy}
                  />
                  <span>仅限指定实例</span>
                </label>
              </div>

              {restrictInstances && (
                <div
                  style={{
                    display: "grid",
                    gap: "0.35rem",
                    maxHeight: "9rem",
                    overflowY: "auto",
                    padding: "0.5rem 0.65rem",
                    borderRadius: "0.5rem",
                    border: "1px solid var(--border)",
                    marginBottom: "0.75rem",
                  }}
                >
                  {instances.length ? (
                    instances.map((inst) => (
                      <label
                        key={inst.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.45rem",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={allowedInstances.includes(inst.id)}
                          onChange={() => toggleInstance(inst.id)}
                          disabled={busy}
                        />
                        <span>{inst.name}</span>
                        <span className="file-date">{inst.provider}</span>
                      </label>
                    ))
                  ) : (
                    <span className="file-date">当前节点暂无存储实例</span>
                  )}
                </div>
              )}
            </>
          )}

          {isEdit && !isSelf && (
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                marginTop: "0.25rem",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={disabled}
                onChange={(e) => setDisabled(e.target.checked)}
                disabled={busy}
              />
              <span>禁用该账号（禁止登录与调用）</span>
            </label>
          )}
        </>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button
          type="button"
          variant="secondary"
          onClick={close}
          disabled={busy}
        >
          取消
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "保存中…" : isEdit ? "保存修改" : "添加用户"}
        </Button>
      </div>
    </form>
  );
}

function ChangeSelfPasswordForm({
  client,
  close,
}: {
  client: ReturnType<typeof useAuth>["client"];
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const current_password = String(form.get("current_password") ?? "");
    const new_password = String(form.get("new_password") ?? "");
    if (new_password.length < 8 || new_password.length > 72) {
      setError("新密码长度需在 8 至 72 字节之间");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await client.json("/auth/password", "POST", {
        current_password,
        new_password,
      });
      toast.success("密码已修改");
      close();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label className="field-label" htmlFor="self-current-pwd">
        当前密码
      </label>
      <input
        id="self-current-pwd"
        name="current_password"
        type="password"
        autoComplete="current-password"
        required
        disabled={busy}
      />
      <label className="field-label" htmlFor="self-new-pwd">
        新密码
      </label>
      <input
        id="self-new-pwd"
        name="new_password"
        type="password"
        autoComplete="new-password"
        required
        disabled={busy}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button
          type="button"
          variant="secondary"
          onClick={close}
          disabled={busy}
        >
          取消
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "提交中…" : "确认修改"}
        </Button>
      </div>
    </form>
  );
}
