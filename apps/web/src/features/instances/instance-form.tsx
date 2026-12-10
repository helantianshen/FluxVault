import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Select } from "../../components/ui/select";
import type { ApiClient } from "../../api/client";
import type { Instance } from "../../api/types";
import { useAuth } from "../auth/auth";
import { errorMessage } from "../../lib/utils";

type Provider =
  "s3" | "telegram" | "github" | "discord" | "huggingface" | "webdav";

export function InstanceForm({
  open,
  onOpenChange,
  targetClient,
  nodeName,
  editing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetClient?: ApiClient;
  nodeName?: string;
  editing?: Instance | null;
}) {
  const { client: defaultClient } = useAuth();
  const activeClient = targetClient ?? defaultClient;
  const cache = useQueryClient();
  const isEdit = Boolean(editing);

  const [name, setName] = useState(editing?.name ?? "");
  const [provider, setProvider] = useState<Provider>(
    editing?.provider ?? "telegram",
  );
  const [privateSupported, setPrivateSupported] = useState(
    editing?.private_supported ?? true,
  );
  const [useEnvRef, setUseEnvRef] = useState(false);
  const [secretRef, setSecretRef] = useState(editing?.secret_ref ?? "");

  // Telegram fields
  const [tgToken, setTgToken] = useState("");
  const [tgChatId, setTgChatId] = useState("");
  const [tgApiUrl, setTgApiUrl] = useState("");
  const [tgFilesRoot, setTgFilesRoot] = useState("");

  // S3 fields
  const [s3Endpoint, setS3Endpoint] = useState("");
  const [s3Region, setS3Region] = useState("us-east-1");
  const [s3Bucket, setS3Bucket] = useState("");
  const [s3AccessKey, setS3AccessKey] = useState("");
  const [s3SecretKey, setS3SecretKey] = useState("");
  const [s3Prefix, setS3Prefix] = useState("");

  // GitHub fields
  const [ghOwner, setGhOwner] = useState("");
  const [ghRepo, setGhRepo] = useState("");
  const [ghReleaseId, setGhReleaseId] = useState("");
  const [ghToken, setGhToken] = useState("");

  // Discord fields
  const [dcWebhook, setDcWebhook] = useState("");
  const [dcBotToken, setDcBotToken] = useState("");
  const [dcChannelId, setDcChannelId] = useState("");

  // HuggingFace fields
  const [hfToken, setHfToken] = useState("");
  const [hfRepo, setHfRepo] = useState("");
  const [hfPrefix, setHfPrefix] = useState("");

  // WebDAV fields
  const [davUrl, setDavUrl] = useState("");
  const [davUser, setDavUser] = useState("");
  const [davPass, setDavPass] = useState("");
  const [davToken, setDavToken] = useState("");
  const [davRoot, setDavRoot] = useState("");

  const [error, setError] = useState("");

  function resetAll() {
    setName("");
    setProvider("telegram");
    setPrivateSupported(true);
    setUseEnvRef(false);
    setSecretRef("");
    setTgToken("");
    setTgChatId("");
    setTgApiUrl("");
    setTgFilesRoot("");
    setS3Endpoint("");
    setS3Region("us-east-1");
    setS3Bucket("");
    setS3AccessKey("");
    setS3SecretKey("");
    setS3Prefix("");
    setGhOwner("");
    setGhRepo("");
    setGhReleaseId("");
    setGhToken("");
    setDcWebhook("");
    setDcBotToken("");
    setDcChannelId("");
    setHfToken("");
    setHfRepo("");
    setHfPrefix("");
    setDavUrl("");
    setDavUser("");
    setDavPass("");
    setDavToken("");
    setDavRoot("");
    setError("");
  }

  function buildCredentials(activeProvider: Provider) {
    if (activeProvider === "telegram") {
      const bot_token = tgToken.trim();
      const chat_id = tgChatId.trim();
      if (!bot_token || !chat_id) {
        throw new Error("请填写 Telegram Bot Token 和 Chat ID");
      }
      const result: Record<string, unknown> = { bot_token, chat_id };
      if (tgApiUrl.trim()) result.api_url = tgApiUrl.trim();
      if (tgFilesRoot.trim()) result.files_root = tgFilesRoot.trim();
      return result;
    }
    if (activeProvider === "s3") {
      const endpoint = s3Endpoint.trim();
      const region = s3Region.trim();
      const bucket = s3Bucket.trim();
      const access_key = s3AccessKey.trim();
      const secret_key = s3SecretKey.trim();
      if (!endpoint || !region || !bucket || !access_key || !secret_key) {
        throw new Error(
          "请完整填写 S3 Endpoint、Region、Bucket、Access Key 和 Secret Key",
        );
      }
      const result: Record<string, unknown> = {
        endpoint,
        region,
        bucket,
        access_key,
        secret_key,
      };
      if (s3Prefix.trim()) result.prefix = s3Prefix.trim();
      return result;
    }
    if (activeProvider === "discord") {
      const webhook_url = dcWebhook.trim();
      const bot_token = dcBotToken.trim();
      const channel_id = dcChannelId.trim();
      if (!webhook_url && (!bot_token || !channel_id)) {
        throw new Error("请填写 Discord Webhook URL 或 Bot Token + Channel ID");
      }
      const result: Record<string, unknown> = {};
      if (webhook_url) result.webhook_url = webhook_url;
      if (bot_token) result.bot_token = bot_token;
      if (channel_id) result.channel_id = channel_id;
      return result;
    }
    if (activeProvider === "huggingface") {
      const token = hfToken.trim();
      const repo = hfRepo.trim();
      if (!token || !repo) {
        throw new Error(
          "请填写 HuggingFace Token 和 Datasets 仓库（owner/repo）",
        );
      }
      const result: Record<string, unknown> = { token, repo };
      if (hfPrefix.trim()) result.prefix = hfPrefix.trim();
      return result;
    }
    if (activeProvider === "webdav") {
      const base_url = davUrl.trim();
      const bearer_token = davToken.trim();
      const username = davUser.trim();
      const password = davPass;
      if (!base_url || (!bearer_token && !username && !password)) {
        throw new Error("请填写 WebDAV 地址及 Bearer Token 或用户名密码");
      }
      const result: Record<string, unknown> = { base_url };
      if (bearer_token) result.bearer_token = bearer_token;
      if (username) result.username = username;
      if (password) result.password = password;
      if (davRoot.trim()) result.root_path = davRoot.trim();
      return result;
    }
    const owner = ghOwner.trim();
    const repo = ghRepo.trim();
    const releaseNum = Number(ghReleaseId.trim());
    const token = ghToken.trim();
    if (
      !owner ||
      !repo ||
      !Number.isInteger(releaseNum) ||
      releaseNum <= 0 ||
      !token
    ) {
      throw new Error(
        "请完整填写 GitHub Owner、Repo、正整数 Release ID 和 Token",
      );
    }
    return { owner, repo, release_id: releaseNum, token };
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedName = name.trim();
      if (!trimmedName || trimmedName.length > 120) {
        throw new Error("请输入 1 至 120 字符的实例名称");
      }
      if (isEdit && editing) {
        const hasCredInput = Boolean(
          tgToken.trim() ||
          tgChatId.trim() ||
          s3Endpoint.trim() ||
          s3AccessKey.trim() ||
          ghOwner.trim() ||
          ghToken.trim() ||
          dcWebhook.trim() ||
          dcBotToken.trim() ||
          hfToken.trim() ||
          hfRepo.trim() ||
          davUrl.trim() ||
          davToken.trim(),
        );
        const payload: Record<string, unknown> = { name: trimmedName };
        if (hasCredInput) {
          payload.credentials = buildCredentials(editing.provider);
        }
        return activeClient.json(`/instances/${editing.id}`, "PATCH", payload);
      }

      if (useEnvRef) {
        const ref = secretRef.trim();
        if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(ref)) {
          throw new Error("Secret 引用需使用大写字母、数字和下划线");
        }
        return activeClient.json("/instances", "POST", {
          name: trimmedName,
          provider,
          secret_ref: ref,
          private_supported: privateSupported,
        });
      }

      const credentials = buildCredentials(provider);
      return activeClient.json("/instances", "POST", {
        name: trimmedName,
        provider,
        private_supported: privateSupported,
        credentials,
      });
    },
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ["instances"] });
      void cache.invalidateQueries({ queryKey: ["all-instances"] });
      toast.success(isEdit ? "存储实例已更新" : "存储实例已添加");
      resetAll();
      onOpenChange(false);
    },
    onError: (cause) => setError(errorMessage(cause)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    mutation.mutate();
  }

  const currentProvider = editing?.provider ?? provider;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          onOpenChange(value);
          setError("");
        }
      }}
      title={
        isEdit
          ? `编辑实例：${editing?.name ?? ""}`
          : nodeName
            ? `在节点「${nodeName}」添加存储实例`
            : "添加存储实例"
      }
      description={
        isEdit
          ? "修改实例名称，或重新填写以覆盖更新存储凭据（仅加密写入，不回显旧密钥）。"
          : "直接填写对应存储源的 ID / Token / 密钥参数，提交后将加密保存在该节点数据库中。"
      }
    >
      <form onSubmit={handleSubmit} autoComplete="off">
        <label className="field-label" htmlFor="instance-name">
          实例名称
        </label>
        <input
          id="instance-name"
          required
          placeholder="例如：Telegram 主归档 / R2 存储"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={mutation.isPending}
        />

        {!isEdit && (
          <>
            <label className="field-label" htmlFor="instance-provider">
              存储源
            </label>
            <Select
              id="instance-provider"
              label="存储源"
              value={provider}
              onValueChange={(value) => {
                const next = value as Provider;
                setProvider(next);
                if (next === "github") setPrivateSupported(false);
              }}
              items={[
                { value: "telegram", label: "Telegram" },
                {
                  value: "s3",
                  label: "S3 兼容（Cloudflare R2 / MinIO / OSS）",
                },
                { value: "github", label: "GitHub Releases" },
                { value: "discord", label: "Discord（Webhook / Bot）" },
                { value: "huggingface", label: "HuggingFace Datasets" },
                { value: "webdav", label: "WebDAV" },
              ]}
            />
          </>
        )}

        {!isEdit && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={useEnvRef}
              onChange={(event) => setUseEnvRef(event.target.checked)}
              disabled={mutation.isPending}
            />
            <span>改为引用节点本地环境变量 Secret（高级）</span>
          </label>
        )}

        {useEnvRef && !isEdit ? (
          <>
            <label className="field-label" htmlFor="secret-ref">
              Secret 引用名称
            </label>
            <input
              id="secret-ref"
              placeholder="例如 TG_ARCHIVE / S3_PRIMARY"
              value={secretRef}
              onChange={(event) => setSecretRef(event.target.value)}
              disabled={mutation.isPending}
            />
          </>
        ) : (
          <>
            {currentProvider === "telegram" && (
              <>
                <label className="field-label" htmlFor="tg-token">
                  Bot Token{isEdit ? "（留空则保留原凭据）" : ""}
                </label>
                <input
                  id="tg-token"
                  type="password"
                  placeholder="123456789:AAH..."
                  value={tgToken}
                  onChange={(event) => setTgToken(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="tg-chat-id">
                  频道 / 群组 Chat ID
                </label>
                <input
                  id="tg-chat-id"
                  type="text"
                  placeholder="-1001234567890"
                  value={tgChatId}
                  onChange={(event) => setTgChatId(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="tg-api-url">
                  自托管 Bot API 地址（可选，留空用云端）
                </label>
                <input
                  id="tg-api-url"
                  type="url"
                  placeholder="http://127.0.0.1:8081"
                  value={tgApiUrl}
                  onChange={(event) => setTgApiUrl(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="tg-files-root">
                  自托管本地文件目录（可选）
                </label>
                <input
                  id="tg-files-root"
                  type="text"
                  placeholder="/var/lib/telegram-bot-api/files"
                  value={tgFilesRoot}
                  onChange={(event) => setTgFilesRoot(event.target.value)}
                  disabled={mutation.isPending}
                />
              </>
            )}

            {currentProvider === "s3" && (
              <>
                <label className="field-label" htmlFor="s3-endpoint">
                  Endpoint 地址
                </label>
                <input
                  id="s3-endpoint"
                  type="url"
                  placeholder="https://xxx.r2.cloudflarestorage.com"
                  value={s3Endpoint}
                  onChange={(event) => setS3Endpoint(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="s3-region">
                  Region
                </label>
                <input
                  id="s3-region"
                  type="text"
                  placeholder="us-east-1 或 auto"
                  value={s3Region}
                  onChange={(event) => setS3Region(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="s3-bucket">
                  Bucket 名称
                </label>
                <input
                  id="s3-bucket"
                  type="text"
                  placeholder="fluxvault"
                  value={s3Bucket}
                  onChange={(event) => setS3Bucket(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="s3-ak">
                  Access Key
                </label>
                <input
                  id="s3-ak"
                  type="text"
                  value={s3AccessKey}
                  onChange={(event) => setS3AccessKey(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="s3-sk">
                  Secret Key
                </label>
                <input
                  id="s3-sk"
                  type="password"
                  value={s3SecretKey}
                  onChange={(event) => setS3SecretKey(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="s3-prefix">
                  对象路径前缀（可选）
                </label>
                <input
                  id="s3-prefix"
                  type="text"
                  placeholder="files"
                  value={s3Prefix}
                  onChange={(event) => setS3Prefix(event.target.value)}
                  disabled={mutation.isPending}
                />
              </>
            )}

            {currentProvider === "github" && (
              <>
                <label className="field-label" htmlFor="gh-owner">
                  仓库所有者 (Owner)
                </label>
                <input
                  id="gh-owner"
                  type="text"
                  placeholder="your-name"
                  value={ghOwner}
                  onChange={(event) => setGhOwner(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="gh-repo">
                  仓库名称 (Repo)
                </label>
                <input
                  id="gh-repo"
                  type="text"
                  placeholder="storage-repo"
                  value={ghRepo}
                  onChange={(event) => setGhRepo(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="gh-release">
                  Release ID（数字）
                </label>
                <input
                  id="gh-release"
                  type="number"
                  placeholder="12345678"
                  value={ghReleaseId}
                  onChange={(event) => setGhReleaseId(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="gh-token">
                  GitHub Token
                </label>
                <input
                  id="gh-token"
                  type="password"
                  placeholder="ghp_..."
                  value={ghToken}
                  onChange={(event) => setGhToken(event.target.value)}
                  disabled={mutation.isPending}
                />
              </>
            )}

            {currentProvider === "discord" && (
              <>
                <label className="field-label" htmlFor="dc-webhook">
                  Webhook URL（与 Bot 二选一）
                </label>
                <input
                  id="dc-webhook"
                  type="url"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={dcWebhook}
                  onChange={(event) => setDcWebhook(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="dc-bot">
                  Bot Token（可选，优先使用 Bot）
                </label>
                <input
                  id="dc-bot"
                  type="password"
                  placeholder="MTI..."
                  value={dcBotToken}
                  onChange={(event) => setDcBotToken(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="dc-channel">
                  频道 Channel ID（使用 Bot 时必填）
                </label>
                <input
                  id="dc-channel"
                  type="text"
                  placeholder="123456789012345678"
                  value={dcChannelId}
                  onChange={(event) => setDcChannelId(event.target.value)}
                  disabled={mutation.isPending}
                />
              </>
            )}

            {currentProvider === "huggingface" && (
              <>
                <label className="field-label" htmlFor="hf-repo">
                  Datasets 仓库（owner/repo）
                </label>
                <input
                  id="hf-repo"
                  type="text"
                  placeholder="username/my-vault"
                  value={hfRepo}
                  onChange={(event) => setHfRepo(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="hf-token">
                  Access Token（需写权限）
                </label>
                <input
                  id="hf-token"
                  type="password"
                  placeholder="hf_..."
                  value={hfToken}
                  onChange={(event) => setHfToken(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="hf-prefix">
                  仓库内目录前缀（可选）
                </label>
                <input
                  id="hf-prefix"
                  type="text"
                  placeholder="fluxvault"
                  value={hfPrefix}
                  onChange={(event) => setHfPrefix(event.target.value)}
                  disabled={mutation.isPending}
                />
              </>
            )}

            {currentProvider === "webdav" && (
              <>
                <label className="field-label" htmlFor="dav-url">
                  WebDAV 根地址
                </label>
                <input
                  id="dav-url"
                  type="url"
                  placeholder="https://dav.example.com/remote.php/dav/files/user"
                  value={davUrl}
                  onChange={(event) => setDavUrl(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="dav-user">
                  用户名（Basic 认证）
                </label>
                <input
                  id="dav-user"
                  type="text"
                  placeholder="admin"
                  value={davUser}
                  onChange={(event) => setDavUser(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="dav-pass">
                  密码（Basic 认证）
                </label>
                <input
                  id="dav-pass"
                  type="password"
                  placeholder="••••••••"
                  value={davPass}
                  onChange={(event) => setDavPass(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="dav-token">
                  Bearer Token（可选，优先于用户名密码）
                </label>
                <input
                  id="dav-token"
                  type="password"
                  placeholder="可选"
                  value={davToken}
                  onChange={(event) => setDavToken(event.target.value)}
                  disabled={mutation.isPending}
                />
                <label className="field-label" htmlFor="dav-root">
                  子目录前缀（可选）
                </label>
                <input
                  id="dav-root"
                  type="text"
                  placeholder="fluxvault"
                  value={davRoot}
                  onChange={(event) => setDavRoot(event.target.value)}
                  disabled={mutation.isPending}
                />
              </>
            )}
          </>
        )}

        {!isEdit && (
          <>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={privateSupported}
                onChange={(event) => setPrivateSupported(event.target.checked)}
                disabled={mutation.isPending}
              />
              <span>此实例具备私有访问控制</span>
            </label>
            <p className="field-hint">
              公开 GitHub 仓库不能承载私有文件，请取消此项。
            </p>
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
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            取消
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && (
              <span className="spinner" aria-hidden="true" />
            )}
            {mutation.isPending ? "保存中…" : isEdit ? "保存修改" : "添加实例"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
