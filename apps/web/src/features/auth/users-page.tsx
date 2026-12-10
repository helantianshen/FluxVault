import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  KeyRound,
  Pencil,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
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

const SCOPE_SHORT_LABELS: Record<UserScope, string> = {
  read: "查看",
  upload: "上传",
  delete: "删除",
  share: "分享",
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

  function formatOverrideCount(user: ConsoleUser): number {
    if (user.role === "admin" || !user.instance_scopes) return 0;
    return Object.keys(user.instance_scopes).length;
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
        <div className="table-wrap table-scroll">
          <table className="users-table">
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
              {users.data.items.map((user) => {
                const overrideCount = formatOverrideCount(user);
                return (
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
                    <td className="users-wrap-cell">{formatInstances(user)}</td>
                    <td className="users-wrap-cell">
                      {user.role === "admin" ? (
                        <span className="badge neutral">
                          <ShieldCheck style={{ width: 13, height: 13 }} />{" "}
                          全部权限
                        </span>
                      ) : (
                        <div
                          className="scope-tags"
                          style={{ flexWrap: "wrap" }}
                        >
                          {formatScopes(user).length ? (
                            formatScopes(user).map((sc) => (
                              <code key={sc} title={SCOPE_LABELS[sc]}>
                                {SCOPE_SHORT_LABELS[sc]}
                              </code>
                            ))
                          ) : (
                            <span className="file-date">默认无操作权限</span>
                          )}
                          {overrideCount > 0 && (
                            <span className="badge neutral">
                              +{overrideCount} 实例覆盖
                            </span>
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
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title="添加用户"
        description="管理员拥有全部实例与权限；普通用户默认使用全局权限，可对特定实例单独覆盖权限。"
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
            : "可修改密码、角色、可见实例、全局权限与按实例覆盖权限。"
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
  const [instancePickerOpen, setInstancePickerOpen] = useState(false);
  const [instanceSearch, setInstanceSearch] = useState("");
  const [instanceScopes, setInstanceScopes] = useState<
    Record<string, UserScope[]>
  >(
    (initial?.instance_scopes as Record<string, UserScope[]> | undefined) ?? {},
  );
  const [overrideTarget, setOverrideTarget] = useState("");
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

  function toggleOverrideScope(instId: string, sc: UserScope) {
    setInstanceScopes((prev) => {
      const current = prev[instId] ?? [...scopes];
      const next = current.includes(sc)
        ? current.filter((item) => item !== sc)
        : [...current, sc];
      return { ...prev, [instId]: next };
    });
  }

  function addInstanceOverride(instId: string) {
    if (!instId) return;
    setInstanceScopes((prev) =>
      prev[instId] ? prev : { ...prev, [instId]: [...scopes] },
    );
    setOverrideTarget("");
  }

  function removeInstanceOverride(instId: string) {
    setInstanceScopes((prev) => {
      const next = { ...prev };
      delete next[instId];
      return next;
    });
  }

  const candidateInstances = restrictInstances
    ? instances.filter((i) => allowedInstances.includes(i.id))
    : instances;
  const availableOverrideInstances = candidateInstances.filter(
    (i) => !Object.prototype.hasOwnProperty.call(instanceScopes, i.id),
  );
  const filteredPickerInstances = instances.filter((i) =>
    `${i.name} ${i.provider}`
      .toLowerCase()
      .includes(instanceSearch.trim().toLowerCase()),
  );
  const instanceNameMap = new Map(instances.map((i) => [i.id, i.name]));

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
    const cleanOverrides: Record<string, UserScope[]> = {};
    for (const [instId, sc] of Object.entries(instanceScopes)) {
      if (!restrictInstances || allowedInstances.includes(instId)) {
        cleanOverrides[instId] = sc;
      }
    }
    const finalInstanceScopes =
      role === "admin" || Object.keys(cleanOverrides).length === 0
        ? null
        : cleanOverrides;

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
          instance_scopes: finalInstanceScopes,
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
            instance_scopes: finalInstanceScopes,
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
              <label className="field-label">
                全局默认操作权限（未单独设置的实例沿用此权限）
              </label>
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
                    onChange={() => {
                      setRestrictInstances(false);
                      setInstancePickerOpen(false);
                    }}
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
                <div style={{ marginBottom: "0.75rem" }}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setInstancePickerOpen((v) => !v)}
                    disabled={busy}
                    style={{
                      width: "100%",
                      justifyContent: "space-between",
                    }}
                  >
                    <span>
                      {allowedInstances.length
                        ? `已选 ${allowedInstances.length} 个实例（${allowedInstances
                            .slice(0, 2)
                            .map((id) => instanceNameMap.get(id) ?? id)
                            .join(
                              "、",
                            )}${allowedInstances.length > 2 ? " 等" : ""}）`
                        : "下拉选择可见存储实例"}
                    </span>
                    <ChevronDown
                      style={{
                        width: 15,
                        height: 15,
                        transform: instancePickerOpen
                          ? "rotate(180deg)"
                          : undefined,
                        transition: "transform 0.15s",
                      }}
                    />
                  </Button>
                  {instancePickerOpen && (
                    <div
                      style={{
                        marginTop: "0.4rem",
                        padding: "0.5rem 0.65rem",
                        borderRadius: "0.5rem",
                        border: "1px solid var(--border)",
                        background: "var(--surface)",
                        display: "grid",
                        gap: "0.4rem",
                      }}
                    >
                      {instances.length > 5 && (
                        <input
                          type="search"
                          placeholder="搜索实例名称或类型…"
                          value={instanceSearch}
                          onChange={(e) => setInstanceSearch(e.target.value)}
                          style={{ marginBottom: "0.2rem" }}
                        />
                      )}
                      <div
                        style={{
                          maxHeight: "8.5rem",
                          overflowY: "auto",
                          display: "grid",
                          gap: "0.35rem",
                        }}
                      >
                        {filteredPickerInstances.length ? (
                          filteredPickerInstances.map((inst) => (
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
                          <span className="file-date">暂无匹配的存储实例</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <label className="field-label">
                按实例单独设置权限（可选，其余沿用全局权限）
              </label>
              {availableOverrideInstances.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    gap: "0.5rem",
                    alignItems: "center",
                    marginBottom: "0.5rem",
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <Select
                      id="override-instance-select"
                      label="选择要单独设置权限的实例"
                      value={overrideTarget}
                      items={[
                        { value: "", label: "选择存储实例以单独设置权限…" },
                        ...availableOverrideInstances.map((inst) => ({
                          value: inst.id,
                          label: `${inst.name} (${inst.provider})`,
                        })),
                      ]}
                      onValueChange={(value) => addInstanceOverride(value)}
                      disabled={busy}
                    />
                  </div>
                </div>
              )}
              {Object.keys(instanceScopes).length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gap: "0.45rem",
                    maxHeight: "9rem",
                    overflowY: "auto",
                    marginBottom: "0.75rem",
                  }}
                >
                  {Object.entries(instanceScopes).map(([instId, instSc]) => (
                    <div
                      key={instId}
                      style={{
                        padding: "0.45rem 0.6rem",
                        borderRadius: "0.45rem",
                        border: "1px solid var(--border)",
                        display: "grid",
                        gap: "0.3rem",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <strong style={{ fontSize: "0.86rem" }}>
                          {instanceNameMap.get(instId) ?? instId}
                        </strong>
                        <button
                          type="button"
                          aria-label={`移除 ${instanceNameMap.get(instId) ?? instId} 的单独权限`}
                          onClick={() => removeInstanceOverride(instId)}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "inherit",
                            cursor: "pointer",
                            padding: 0,
                            display: "inline-flex",
                          }}
                        >
                          <X style={{ width: 14, height: 14 }} />
                        </button>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          gap: "0.65rem",
                          flexWrap: "wrap",
                          fontSize: "0.84rem",
                        }}
                      >
                        {ALL_SCOPES.map((sc) => (
                          <label
                            key={sc}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.3rem",
                              cursor: "pointer",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={instSc.includes(sc)}
                              onChange={() => toggleOverrideScope(instId, sc)}
                              disabled={busy}
                            />
                            <span>{SCOPE_LABELS[sc]}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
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
