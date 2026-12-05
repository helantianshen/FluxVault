import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Select } from "../../components/ui/select";
import { ErrorState, LoadingState } from "../../components/states";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "./auth";
import { useConsoleUser, type ConsoleUser } from "./use-console-user";

export function UsersPage() {
  const { client } = useAuth();
  const current = useConsoleUser().data;
  const cache = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<ConsoleUser | null>(null);
  const users = useQuery({
    queryKey: ["console-users"],
    queryFn: ({ signal }) =>
      client.request<{ items: ConsoleUser[] }>("/users", { signal }),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      client.json(`/users/${encodeURIComponent(id)}`, "DELETE"),
    onSuccess: () => {
      setDeleting(null);
      void cache.invalidateQueries({ queryKey: ["console-users"] });
      toast.success("账号已删除");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>用户管理</h1>
          <p>管理面板登录账号和角色。</p>
        </div>
        <Button onClick={() => setAdding(true)}>
          <Plus /> 添加用户
        </Button>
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
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.data.items.map((user) => (
                <tr key={user.id}>
                  <td>{user.username}</td>
                  <td>{user.role === "admin" ? "管理员" : "普通用户"}</td>
                  <td>
                    {user.id === "root" ? (
                      "受保护"
                    ) : user.id === current?.id ? (
                      "当前账号"
                    ) : (
                      <Button
                        variant="ghost"
                        onClick={() => setDeleting(user)}
                        aria-label={`删除 ${user.username}`}
                      >
                        删除
                      </Button>
                    )}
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
        description="管理员可以管理账号和存储。普通用户管理自己的文件。"
      >
        {adding && <AddUserForm close={() => setAdding(false)} />}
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

function AddUserForm({ close }: { close: () => void }) {
  const { client } = useAuth();
  const cache = useQueryClient();
  const [role, setRole] = useState<ConsoleUser["role"]>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await client.json("/users", "POST", {
        username: String(form.get("username")),
        password: String(form.get("password")),
        role,
      });
      void cache.invalidateQueries({ queryKey: ["console-users"] });
      close();
      toast.success("账号已添加");
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)}>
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
      <label className="field-label" htmlFor="new-user-password">
        密码
      </label>
      <input
        id="new-user-password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        disabled={busy}
      />
      <p className="detail-help">使用 12 至 72 字节的密码。</p>
      <label className="field-label" htmlFor="new-user-role">
        角色
      </label>
      <Select
        id="new-user-role"
        label="角色"
        value={role}
        items={[
          { value: "member", label: "普通用户" },
          { value: "admin", label: "管理员" },
        ]}
        onValueChange={(value) =>
          setRole(value === "admin" ? "admin" : "member")
        }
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
          {busy ? "正在添加…" : "添加用户"}
        </Button>
      </div>
    </form>
  );
}
