import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiOrigin, checkConnection } from "../../api/connection";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "../auth/auth";

export function ConnectionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { token } = useAuth();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="API 连接"
      description={
        token
          ? "更改地址后需要在目标服务重新登录。"
          : "连接你部署的 FluxVault API，然后使用该服务的管理员账号登录。"
      }
    >
      {open && <ConnectionForm close={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function ConnectionForm({ close }: { close: () => void }) {
  const { connection, changeConnection } = useAuth();
  const [admin, setAdmin] = useState(connection.admin);
  const [publicAddress, setPublicAddress] = useState(connection.public);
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
      const next = {
        admin: apiOrigin(admin),
        public: publicAddress.trim() ? apiOrigin(publicAddress) : "",
      };
      await checkConnection(
        next,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      );
      if (controller.signal.aborted) return;
      changeConnection(next);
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
      <label className="field-label" htmlFor="connection-admin">
        管理 API 地址
      </label>
      <input
        id="connection-admin"
        type="url"
        required
        placeholder="https://admin.example.com"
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
        placeholder="https://files.example.com"
        value={publicAddress}
        onChange={(event) => setPublicAddress(event.target.value)}
        disabled={busy}
      />
      <p className="detail-help">公开地址用于生成下载和图片预览链接。</p>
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
