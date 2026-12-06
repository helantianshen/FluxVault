# 存储 SDK 适配器

日期：2026-10-18。用户已确认真实适配器参与编译和测试，只注释启用示例，保留 mock 为默认运行模式。

## 当前交付范围

Go 和 Worker 均通过现有 `ObjectStore` 端口实现真实 SDK 的上传、代理下载与删除行为。实现位于 `infra/providers`；模型、配置校验、实例分发、流处理及各 Provider 分文件。业务 Service、HTTP 契约和前端不引用 SDK。

默认 mock 使用演示对象存储。Go 的 SQLite、D1 和 Worker 的 D1 模式将真实存储适配器与持久化仓储组装。启用后按实例填写 Provider Secret。SQLite 启动时自动迁移，D1 需要提前迁移。[Go 部署](go-deployment.md) · [D1 接入](d1.md)

本轮不创建 bucket、GitHub repository/release、Telegram chat，不启动机器人轮询、不注册 webhook，不实施远程部署，也不加入 S3 直传或分片上传。

## SDK 与运行时

| Provider | Go Native | TypeScript Worker |
| --- | --- | --- |
| S3 / RustFS / MinIO | AWS SDK Go v2，S3 v1.114.3、credentials v1.20.9 | `@aws-sdk/client-s3` 3.1152.0、`@smithy/fetch-http-handler` 5.8.0 |
| GitHub Release | `google/go-github/v93` v93.0.0 | `@octokit/core` 7.0.8 |
| Telegram Bot API | `go-telegram/bot` v1.27.0 | `grammy` 1.46.0 的 `grammy/web` 入口 |

实际依赖及传递依赖以各应用锁文件为准。Go 模块最低版本仍为 1.26；本地验证版本为 1.27.1。Worker 显式使用 Fetch HTTP handler 与 grammY Web 入口；隔离 workerd 测试不启用 Node compatibility，也不借用 Node 的文件系统或网络模块。

S3 使用自定义 endpoint、静态凭据、明确 region 和 path-style 寻址。RustFS 与 MinIO 共用该适配器；不调用 AWS 的默认凭据探测链。SDK 的可选自动 checksum 设置为 `WHEN_REQUIRED`，避免默认附加功能影响兼容端点；服务本身要求的校验仍由 SDK 执行。S3 SDK 自动重试次数设为一次请求，应用保留失败记录，不对未知上传结果自动重发。

## Secret 格式

实例依旧只保存 `secret_ref`。该名称指向一个 JSON 字符串：Native 从对应环境变量读取，Worker 从同名 Secret binding 读取。共享占位示例见 [provider-secrets.example.json](../../config/provider-secrets.example.json)。该文件不会自动加载，不能填入真实凭据后提交仓库。

| Secret 示例名 | 必填字段 | 可选字段 / 条件 |
| --- | --- | --- |
| `S3_PRIMARY` | `endpoint`、`region`、`bucket`、`access_key`、`secret_key` | `prefix` 默认空；`session_token` 用于临时凭据 |
| `GITHUB_RELEASE` | `owner`、`repo`、`release_id`、`token` | `release_id` 为已有发行的正整数 ID |
| `TG_ARCHIVE` | `bot_token`、`chat_id` | `chat_id` 为十进制数字字符串。Go 自托管 Bot API 还需同时填写 `api_url` 和 `files_root` |

配置拒绝未知字段、空 Secret 与无效目标。S3 endpoint 指向对象 API 端口，例如 `http://127.0.0.1:9000`，地址应为根地址且不带用户名、密码或查询参数。公共网络使用 HTTPS。GitHub 和 Worker 的 Telegram 适配器使用官方 API。

GitHub Token 需要所选仓库的 Contents 读写权限，Release 必须预先存在。当前实例策略只允许 GitHub 公开文件。Telegram Bot 需要具备目标 chat 的发文件权限。应用不赋予这些外部权限。

## Telegram 大文件

Go API 的 `max_upload_mib` 默认 8 MiB，可设置为 1 至 2000 MiB。云端 Telegram 实例还受 20 MiB 下载限制，因此上传也限制为 20 MiB。

### 1. 安装官方 Bot API 服务

在 Go API 所在服务器安装 `telegram-bot-api`，按系统选择官方构建步骤。登录 `my.telegram.org`，进入 API development tools 获取 `api_id` 和 `api_hash`。同时保留要使用的 Bot Token 和数字 Chat ID。现有 Bot 从云端切换前，调用云端的 `logOut`。 [官方安装步骤](https://tdlib.github.io/telegram-bot-api/build.html) · [申请 API 凭据](https://core.telegram.org/api/obtaining_api_id) · [切换 Bot](https://core.telegram.org/bots/api#logout)

### 2. 启动本机服务

以下以 Linux 为例。先给运行 Bot API 的服务账号准备可写的工作目录和文件目录，并在该进程的环境中设置 `TELEGRAM_API_ID` 和 `TELEGRAM_API_HASH`。把 `8081` 换成未被占用的端口。

```bash
telegram-bot-api --local --http-ip-address=127.0.0.1 --http-port=8081 \
  --dir=/var/lib/telegram-bot-api/state \
  --files-dir=/var/lib/telegram-bot-api/files
```

Linux 长期运行时可用 systemd 托管此命令。给 FluxVault 服务账号（Linux 安装器创建的 `fluxvault` 用户）文件目录和子目录的访问权限及文件只读权限，确保新下载的文件也能被读取。Bot API 的工作目录和凭据仍由它自己的服务账号管理。 [Bot API 运行参数](https://github.com/tdlib/telegram-bot-api#usage)

### 3. 在 FluxVault 中配置并验证

在 Linux 运行 `sudo fluxvault telegram`，选择「自托管 Bot API」，填写以下值。Windows 把相同的字段填入 API 进程的 Telegram Secret，`files_root` 使用 Windows 绝对路径。

| 提示 | Secret 字段 | 示例 |
| --- | --- | --- |
| Bot Token | `bot_token` | 使用 BotFather 提供的 Token |
| Telegram Chat ID | `chat_id` | `-1001234567890` |
| Bot API 地址 | `api_url` | `http://127.0.0.1:8081` |
| Bot API 文件目录 | `files_root` | `/var/lib/telegram-bot-api/files` |

用同一 Bot、Chat ID 和 Secret 引用可复用原存储实例。新建实例时，在面板选择 Telegram，Secret 引用填 `TG_ARCHIVE`。Linux 可运行 `sudo fluxvault upload-size 200`，将在 API 和 Nginx 同时设置 200 MiB。Windows 手动同步 `max_upload_mib` 与网关限制。

上传一个超过 20 MiB 的文件，再下载原件并核对大小或 SHA-256。出现 413 时检查 API 和网关上限。上传成功但取回失败时，检查 Bot API 是否以 `--local` 运行，以及它返回的路径是否位于 `files_root` 内并可被 FluxVault 读取。超过 20 MiB 的文件需继续通过自托管 Bot API 取回。 [本地模式能力](https://core.telegram.org/bots/api#using-a-local-bot-api-server)

## 数据与失败语义

Go 先将正文写入私有临时文件，以提供准确长度。Telegram multipart 正文从磁盘流式发送，上传完成或失败后清理临时文件。临时磁盘需容纳并发上传的文件。Worker 保持 8 MiB 上传上限。

下载保留流式正文。GitHub 处理 200 和 302，CDN 只接受 HTTPS 的 GitHub 内容域名。Telegram 使用 `file_id` 调用 `getFile`，在服务端取回云端正文或读取本地文件。响应和正文读取失败返回安全的 `storage_failure`。Go 的传输超时根据配置的上传上限调整。

`Locator.objectKey` 在真实适配器中保存版本化内部 JSON：`v`、`provider`、`instance`、`target`、`key`。最后一个字段分别是 S3 object key、GitHub asset ID、Telegram file ID。定位符不含凭据；目标绑定覆盖 S3 endpoint/bucket/prefix、GitHub owner/repo/release、Telegram bot ID/chat ID。更换访问密钥可继续使用原定位符，修改目标则拒绝读删，必须建立新实例。mock 定位符不会被当成真实定位符使用。

S3 执行 `DeleteObject`。GitHub 删除返回 404 时，还需确认资产不存在且 Release 可访问，才视为幂等成功，避免把权限问题当成删除完成。Telegram 不调用消息删除或远端文件删除，沿用仅删除元数据的规则。

上传/元数据确认失败继续由应用保留 pending；远端删除/元数据清理失败继续保留 deleting。真实服务联调和 D1 失败恢复未由本轮测试覆盖。

## 当前验证入口

2026-10-24 已按用户要求移除 Go/TS 测试、workerd 辅助入口及真实 S3 联调脚本。当前仅提供静态检查和构建：

```bash
(cd apps/server-go && go vet ./... && go build ./...)
npm --prefix apps/worker-ts run lint
npm --prefix apps/worker-ts run typecheck
npm --prefix apps/worker-ts run build
npm run format:check
```

此前 SDK 隔离测试和 2026-10-21 RustFS 联调结果保留在 [验证记录](verification.md)，只证明对应日期与范围，不代表当前仍有测试入口或生产验收。后续真实联调需重新准备工具并取得对应实例操作授权。

## 官方依据

- [RustFS SDK 概览](https://docs.rustfs.com/en/developer/sdk)：推荐 AWS S3 SDK，也支持 MinIO SDK。
- [RustFS Go SDK 指南](https://docs.rustfs.com/en/developer/sdk/go)：AWS Go v2 与自定义 endpoint。
- [MinIO S3 HTTP 端点](https://docs.min.io/aistor/reference/aistor-server/http-endpoints/)：S3 客户端使用对象 API 端口与 Signature V4。
- [Cloudflare AWS JS v3 示例](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/)：S3 客户端的 endpoint 与凭据配置。
- [GitHub Release Assets API](https://docs.github.com/en/rest/releases/assets)：二进制上传、资产 ID、200/302 下载和删除。
- [go-github](https://github.com/google/go-github)、[Octokit Core](https://github.com/octokit/core.js)：GitHub SDK。
- [Telegram Bot API](https://core.telegram.org/bots/api#getfile)、[go-telegram/bot](https://github.com/go-telegram/bot)、[grammY 文件处理](https://grammy.dev/guide/files)：文档上传、文件 ID 与临时下载路径。
