import { useEffect, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight } from "lucide-react";
import { motion } from "motion/react";
import { useAuth } from "./auth";
import { Button } from "../../components/ui/button";
import { BrandLogo } from "../../components/ui/brand-logo";
import { ThemeSwitcher } from "../../components/ui/theme-switcher";
import type { LoginResult } from "../../api/types";
import {
  apiOrigin,
  checkConnection,
  pairNodeStatus,
  pairNodeSync,
} from "../../api/connection";
import { errorMessage } from "../../lib/utils";

const schema = z.object({
  username: z.string().min(1, "请输入用户名"),
  password: z.string().min(1, "请输入密码"),
});

export function LoginPage() {
  const {
    client,
    login,
    connection,
    nodes,
    changeConnection,
    setPanelCredentials,
  } = useAuth();
  const hasConfiguredNode = nodes.some((n) => n.builtin);
  const [step, setStep] = useState<"connect" | "setup" | "login">(
    connection.admin || hasConfiguredNode ? "login" : "connect",
  );
  const [adminUrl, setAdminUrl] = useState(connection.admin);
  const [publicUrl, setPublicUrl] = useState(connection.public);
  const [apiKey, setApiKey] = useState("");
  const [setupUsername, setSetupUsername] = useState("admin");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupConfirm, setSetupConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shake, setShake] = useState(0);

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { username: "admin", password: "" },
  });

  const activeStep =
    !connection.admin && !hasConfiguredNode
      ? "connect"
      : hasConfiguredNode && step === "connect"
        ? "login"
        : step;

  useEffect(() => {
    if (!connection.admin || step !== "login") return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(5000),
    ]);
    checkConnection(
      { admin: connection.admin, public: connection.public },
      signal,
    ).catch((cause) => {
      if (controller.signal.aborted) return;
      setAdminUrl(connection.admin);
      setPublicUrl(connection.public);
      setError(errorMessage(cause));
      if (!hasConfiguredNode) {
        setStep("connect");
      }
    });
    return () => controller.abort();
  }, [connection.admin, connection.public, step, hasConfiguredNode]);

  async function handleConnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const normalized = {
        admin: apiOrigin(adminUrl),
        public: publicUrl.trim() ? apiOrigin(publicUrl) : "",
      };
      const key = apiKey.trim();
      if (!key) throw new Error("请输入节点 API Key");
      const signal = AbortSignal.timeout(8000);
      await checkConnection(normalized, signal);
      const status = await pairNodeStatus(normalized.admin, key, signal);
      changeConnection(normalized);
      if (status.initialized) {
        if (status.username) form.setValue("username", status.username);
        setStep("login");
      } else {
        setStep("setup");
      }
    } catch (cause) {
      const message = errorMessage(cause);
      if (
        !hasConfiguredNode &&
        (message.includes("无法连接管理 API") ||
          message.includes("未返回 FluxVault"))
      ) {
        setAdminUrl(connection.admin);
        setPublicUrl(connection.public);
        setStep("connect");
      }
      setError(message);
      setShake((count) => count + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const username = setupUsername.trim();
    if (!username) {
      setError("请输入管理员用户名");
      setShake((count) => count + 1);
      return;
    }
    if (setupPassword.length < 8 || setupPassword.length > 72) {
      setError("密码长度需在 8 至 72 字符之间");
      setShake((count) => count + 1);
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError("两次输入的密码不一致");
      setShake((count) => count + 1);
      return;
    }
    setBusy(true);
    try {
      const session = await pairNodeSync(
        connection.admin,
        {
          api_key: apiKey.trim(),
          username,
          password: setupPassword,
          reset: false,
        },
        AbortSignal.timeout(8000),
      );
      setPanelCredentials({ username, password: setupPassword });
      login(session.token, new Date(session.expiresAt).toISOString());
    } catch (cause) {
      const message = errorMessage(cause);
      if (
        !hasConfiguredNode &&
        (message.includes("无法连接管理 API") ||
          message.includes("未返回 FluxVault"))
      ) {
        setAdminUrl(connection.admin);
        setPublicUrl(connection.public);
        setStep("connect");
      }
      setError(message);
      setShake((count) => count + 1);
    } finally {
      setBusy(false);
    }
  }

  const submit = form.handleSubmit(async (values) => {
    setError("");
    try {
      const result = await client.json<LoginResult>(
        "/auth/login",
        "POST",
        values,
      );
      setPanelCredentials({
        username: values.username.trim(),
        password: values.password,
      });
      login(result.access_token, result.expires_at);
    } catch (cause) {
      const message = errorMessage(cause);
      if (
        !hasConfiguredNode &&
        (message.includes("无法连接管理 API") ||
          message.includes("未返回 FluxVault"))
      ) {
        setAdminUrl(connection.admin);
        setPublicUrl(connection.public);
        setStep("connect");
      }
      setError(message);
      setShake((count) => count + 1);
    }
  });

  const title =
    activeStep === "connect"
      ? "连接 API 节点"
      : activeStep === "setup"
        ? "创建管理员账号"
        : "登录管理台";
  const subtitle =
    activeStep === "connect"
      ? "请先填写后端 API 地址与 API Key，验证后进入账号设置或登录。"
      : activeStep === "setup"
        ? "该 API 节点尚未初始化管理员，请设置用户名和密码。"
        : "登录后访问你的文件工作区。";

  return (
    <div className="login-shell">
      <div className="login-theme-bar">
        <ThemeSwitcher />
      </div>
      <motion.div
        className="login-brand brand"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      >
        <BrandLogo />
        FluxVault
      </motion.div>
      <motion.main
        className="login-panel"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, delay: 0.07, ease: [0.16, 1, 0.3, 1] }}
      >
        <h1>{title}</h1>
        <p>{subtitle}</p>
        {activeStep === "connect" && (
          <form
            onSubmit={(event) => void handleConnect(event)}
            autoComplete="off"
          >
            <label className="field-label" htmlFor="connect-admin">
              管理 API 地址
            </label>
            <input
              id="connect-admin"
              type="url"
              required
              placeholder="https://vault-admin.example.com"
              value={adminUrl}
              onChange={(event) => setAdminUrl(event.target.value)}
              disabled={busy}
            />
            <label className="field-label" htmlFor="connect-public">
              公开 API 地址（可选）
            </label>
            <input
              id="connect-public"
              type="url"
              placeholder="https://vault-api.example.com"
              value={publicUrl}
              onChange={(event) => setPublicUrl(event.target.value)}
              disabled={busy}
            />
            <label className="field-label" htmlFor="connect-key">
              API Key
            </label>
            <input
              id="connect-key"
              type="password"
              required
              placeholder="输入后端配置的 NODE_KEY"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              disabled={busy}
            />
            {error && (
              <motion.p
                key={shake}
                className="form-error"
                role="alert"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, x: [0, -7, 7, -4, 4, 0] }}
                transition={{ duration: 0.32, ease: "easeInOut" }}
              >
                {error}
              </motion.p>
            )}
            <Button className="login-submit" disabled={busy} type="submit">
              {busy && <span className="spinner" aria-hidden="true" />}
              {busy ? "正在连接…" : "连接并继续"}
              {!busy && <ArrowRight />}
            </Button>
          </form>
        )}
        {activeStep === "setup" && (
          <form
            onSubmit={(event) => void handleSetup(event)}
            autoComplete="off"
          >
            <label className="field-label" htmlFor="setup-username">
              管理员用户名
            </label>
            <input
              id="setup-username"
              type="text"
              required
              value={setupUsername}
              onChange={(event) => setSetupUsername(event.target.value)}
              disabled={busy}
            />
            <label className="field-label" htmlFor="setup-password">
              管理员密码（8 至 72 位）
            </label>
            <input
              id="setup-password"
              type="password"
              required
              value={setupPassword}
              onChange={(event) => setSetupPassword(event.target.value)}
              disabled={busy}
            />
            <label className="field-label" htmlFor="setup-confirm">
              确认密码
            </label>
            <input
              id="setup-confirm"
              type="password"
              required
              value={setupConfirm}
              onChange={(event) => setSetupConfirm(event.target.value)}
              disabled={busy}
            />
            {error && (
              <motion.p
                key={shake}
                className="form-error"
                role="alert"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, x: [0, -7, 7, -4, 4, 0] }}
                transition={{ duration: 0.32, ease: "easeInOut" }}
              >
                {error}
              </motion.p>
            )}
            <Button className="login-submit" disabled={busy} type="submit">
              {busy && <span className="spinner" aria-hidden="true" />}
              {busy ? "正在创建…" : "创建账号并进入"}
              {!busy && <ArrowRight />}
            </Button>
            <div className="login-connection">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setStep("connect");
                }}
              >
                更换 API 连接
              </Button>
            </div>
          </form>
        )}
        {activeStep === "login" && (
          <form onSubmit={submit}>
            <label className="field-label" htmlFor="username">
              用户名
            </label>
            <input
              id="username"
              autoComplete="username"
              {...form.register("username")}
            />
            <label className="field-label" htmlFor="password">
              密码
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              {...form.register("password")}
            />
            {(error ||
              form.formState.errors.password ||
              form.formState.errors.username) && (
              <motion.p
                key={shake}
                className="form-error"
                role="alert"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, x: [0, -7, 7, -4, 4, 0] }}
                transition={{ duration: 0.32, ease: "easeInOut" }}
              >
                {error ||
                  form.formState.errors.password?.message ||
                  form.formState.errors.username?.message}
              </motion.p>
            )}
            <Button
              className="login-submit"
              disabled={form.formState.isSubmitting}
              type="submit"
            >
              {form.formState.isSubmitting && (
                <span className="spinner" aria-hidden="true" />
              )}
              {form.formState.isSubmitting ? "正在登录…" : "进入工作空间"}
              {!form.formState.isSubmitting && <ArrowRight />}
            </Button>
          </form>
        )}
      </motion.main>
      <motion.footer
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.24, delay: 0.14 }}
      >
        Powered by{" "}
        <a href="https://github.com/helantianshen/FluxVault">FluxVault</a>
      </motion.footer>
    </div>
  );
}
