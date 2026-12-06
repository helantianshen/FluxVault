import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  apiOrigin,
  checkConnection,
  loginNodeAccount,
  type ApiNode,
} from "../../api/connection";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "../auth/auth";

export function ConnectionDialog({
  open,
  onOpenChange,
  mode = "initial",
  node,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: "initial" | "add" | "edit";
  node?: ApiNode | null;
  onAdded?: (node: ApiNode) => void;
}) {
  const title =
    mode === "add"
      ? "添加 API 节点"
      : mode === "edit"
        ? "编辑 API 节点"
        : "API 连接";
  const description =
    mode === "add"
      ? "添加新的 FluxVault API 服务地址。若填写账号和密码，保存时会一并完成登录验证。"
      : mode === "edit"
        ? "修改节点名称或服务地址。更改管理 API 地址后需要重新登录该节点。"
        : "连接你部署的 FluxVault API，然后使用该服务的管理员账号登录。";

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
    >
      {open && (
        <ConnectionForm
          mode={mode}
          node={node ?? null}
          onAdded={onAdded}
          close={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

function ConnectionForm({
  mode,
  node,
  onAdded,
  close,
}: {
  mode: "initial" | "add" | "edit";
  node: ApiNode | null;
  onAdded?: (node: ApiNode) => void;
  close: () => void;
}) {
  const { connection, changeConnection, addNode, updateNode } = useAuth();
  const [name, setName] = useState(
    mode === "edit" ? (node?.name ?? "") : mode === "add" ? "" : "默认节点",
  );
  const [admin, setAdmin] = useState(
    mode === "edit"
      ? (node?.admin ?? "")
      : mode === "initial"
        ? connection.admin
        : "",
  );
  const [publicAddress, setPublicAddress] = useState(
    mode === "edit"
      ? (node?.public ?? "")
      : mode === "initial"
        ? connection.public
        : "",
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const normalized = {
        admin: apiOrigin(admin),
        public: publicAddress.trim() ? apiOrigin(publicAddress) : "",
      };
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(8000),
      ]);
      await checkConnection(normalized, signal);
      if (controller.signal.aborted) return;

      if (mode === "add") {
        const trimmedUser = username.trim();
        if (trimmedUser || password) {
          if (!trimmedUser || !password) {
            throw new Error("如需同时登录该节点，请完整填写用户名和密码");
          }
          await loginNodeAccount(
            normalized.admin,
            { username: trimmedUser, password },
            signal,
          );
          if (controller.signal.aborted) return;
        }
        const created = addNode({
          name: name.trim() || new URL(normalized.admin).host,
          ...normalized,
        });
        close();
        toast.success(trimmedUser ? "API 节点已添加并登录" : "API 节点已添加");
        onAdded?.(created);
        return;
      }

      if (mode === "edit" && node) {
        updateNode(node.id, {
          name: name.trim() || node.name,
          ...normalized,
        });
        close();
        toast.success("API 节点已更新");
        return;
      }

      changeConnection(normalized);
      close();
      toast.success("API 连接已保存");
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} autoComplete="off">
      {mode !== "initial" && (
        <>
          <label className="field-label" htmlFor="connection-name">
            节点名称
          </label>
          <input
            id="connection-name"
            type="text"
            placeholder="例如：北京节点 / 备用节点"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
        </>
      )}
      <label className="field-label" htmlFor="connection-admin">
        管理 API 地址
      </label>
      <input
        id="connection-admin"
        type="url"
        required
        placeholder="http://192.168.1.10:9201"
        value={admin}
        onChange={(event) => setAdmin(event.target.value)}
        disabled={busy}
      />
      <label className="field-label" htmlFor="connection-public">
        公开 API 地址（可选）
      </label>
      <input
        id="connection-public"
        type="url"
        placeholder="留空则仅使用管理 API"
        value={publicAddress}
        onChange={(event) => setPublicAddress(event.target.value)}
        disabled={busy}
      />
      <p className="detail-help">
        公开地址用于生成下载和图片预览链接；远程 API 需在后端允许当前面板来源。
      </p>
      {mode === "add" && (
        <>
          <label className="field-label" htmlFor="connection-username">
            管理员用户名（可选，填写后自动登录）
          </label>
          <input
            id="connection-username"
            type="text"
            placeholder="admin"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            disabled={busy}
          />
          <label className="field-label" htmlFor="connection-password">
            管理员密码（可选）
          </label>
          <input
            id="connection-password"
            type="password"
            placeholder="留空则稍后切换时登录"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
          />
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={close}>
          取消
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "正在检查…" : "检查并保存"}
        </Button>
      </div>
    </form>
  );
}

export function NodeLoginDialog({
  node,
  open,
  onOpenChange,
  onSuccess,
}: {
  node: ApiNode | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (node: ApiNode) => void;
}) {
  return (
    <Dialog
      open={open && node !== null}
      onOpenChange={onOpenChange}
      title={node ? `登录节点：${node.name}` : "登录节点"}
      description={
        node
          ? `输入 ${node.admin} 的账号和密码以切换到该节点。`
          : "输入目标节点的账号和密码。"
      }
    >
      {open && node && (
        <NodeLoginForm
          node={node}
          close={() => onOpenChange(false)}
          onSuccess={onSuccess}
        />
      )}
    </Dialog>
  );
}

function NodeLoginForm({
  node,
  close,
  onSuccess,
}: {
  node: ApiNode;
  close: () => void;
  onSuccess: (node: ApiNode) => void;
}) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    if (!username.trim() || !password) {
      setError("请输入用户名和密码");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      await loginNodeAccount(
        node.admin,
        { username: username.trim(), password },
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      );
      if (controller.signal.aborted) return;
      close();
      onSuccess(node);
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} autoComplete="off">
      <label className="field-label" htmlFor="node-login-username">
        用户名
      </label>
      <input
        id="node-login-username"
        type="text"
        required
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        disabled={busy}
      />
      <label className="field-label" htmlFor="node-login-password">
        密码
      </label>
      <input
        id="node-login-password"
        type="password"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={busy}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={close}>
          取消
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "正在登录…" : "登录并切换"}
        </Button>
      </div>
    </form>
  );
}
