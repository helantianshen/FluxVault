# FluxVault

<p align="left">
  <img src="apps/web/public/favicon.svg" alt="FluxVault Logo" width="64" height="64" />
</p>

简体中文 · [English](README_en.md)

FluxVault 支持将文件存放在 Telegram、S3 兼容存储（含 Cloudflare R2）、GitHub Releases、Discord、HuggingFace Datasets 和 WebDAV 中。React 管理台可连接 Go Native 或 TypeScript/Hono Worker（支持单域名一体化 Static Assets 部署、D1 自动建表及自动分片上传）。Go API 支持本地 SQLite 和 Cloudflare D1，Worker 的持久化模式使用 Cloudflare D1。源码开发默认使用 mock。

## 部署方式

| 部署方式 | 安装内容 | 元数据库 |
| --- | --- | --- |
| [Linux 一键安装](#linux-一键安装) | Go API 和面板可同机或分开安装 | SQLite（默认）或 Cloudflare D1 |
| [Docker 部署](#docker-部署) | 单容器内置 Go API + Nginx 托管前端面板 | SQLite（默认）或 Cloudflare D1 |
| [Windows Server](#windows-server) | 运行 Go API 的 EXE，面板由 IIS 等静态服务器托管 | SQLite 或 Cloudflare D1 |
| [Cloudflare](#cloudflare) | Workers 单域一体化托管 API 与前端静态资源（也支持双域/Pages 分离） | Cloudflare D1（首次访问自动建表） |

下面的 SQLite、上传大小菜单和自托管 Telegram Bot API 配置适用于包含这些功能的版本。使用 `v0.1.4` 发行包时，Go API 仍需 D1，单文件上限为 8 MiB。

### Linux 一键安装

独立端口安装适用于 v0.1.6 或更新版本，也可从包含此功能的源码安装。面板默认监听 8080，API 默认监听 8081。同机安装分别填写这两个端口，新装使用各自的 systemd 服务。已有 Nginx 部署升级时沿用原入口。需要域名或 HTTPS 时，可使用现有反向代理。

支持运行 systemd 的 Linux amd64 和 arm64。安装器检查环境，并通过 apt、dnf 或 yum 补装缺少的 Python 3.6+ 和 Nginx。以下两条命令任选一条，已在 root 终端时可省略 `sudo`。

**从 GitHub 直连下载并运行**

```bash
curl -fsSL https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

**通过加速地址下载并运行**

```bash
curl -fsSL https://gh-proxy.com/https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

**同一台服务器安装 API 和面板**

1. 选择「安装 API 和面板」，再选发行包下载源。安装器会校验下载包的 SHA-256。
2. 分别填写面板端口和 API 端口，默认 `8080` 和 `8081`。如有防火墙或云安全组，放行所选 TCP 端口。可以先用服务器 IP 访问。
3. 元数据库选 SQLite，安装器会在 `/var/lib/fluxvault/fluxvault.db` 自动建库。若选 D1，先完成迁移，再填 Account ID、Database ID 和读写 API Token。已有 D1 安装升级时沿用原数据库。 [D1 配置与迁移](docs/specs/d1.md)
4. 填写单文件上传上限（默认 8 MiB）、初始管理员密码（12 至 72 字节）和用户名（默认 `admin`）。安装完成后打开 `http://服务器IP:8080`（替换为实际端口），用刚设置的账号登录。连接已有管理员的数据库时用原账号。面板会预填同一主机上的 API 端口。
5. 登录后按需添加存储实例。使用 Telegram 时，按照下方步骤先配置 Bot，再到面板上传一个文件，确认能下载。 [Telegram 存储](#telegram-存储)

**面板与 API 分开安装**

1. 在 API 服务器选择「只安装 API」，填写对外端口、数据库和管理员账号。在面板服务器选择「只安装面板」，填写面板端口。
2. 在 API 服务器运行 `sudo fluxvault config api`，把 `allowed_origin` 设为浏览器访问面板的完整地址，例如 `http://192.0.2.10:8080`。
3. 打开面板，在登录页点「设置 API 连接」。管理 API 和公开 API 都填 API 服务器的对外地址，例如 `http://192.0.2.20:8080`。填写地址时保留协议和端口，不加 `/admin/v1` 或 `/api/v1`。保存后用 API 服务器上设置的账号登录。

配置域名时先把 DNS 指向服务器。开启 HTTPS 时，从全局菜单「修改设置」填写站点地址和证书。使用 HTTPS 面板时，API 也应提供 HTTPS。源码检出目录可运行 `bash scripts/deploy/install.sh` 构建安装。 [Go API 与网关说明](docs/specs/go-deployment.md)

### Docker 部署

使用单容器一键启动 Go API + React 管理台（同源 `8080` 端口，数据库持久化至 `./data`）：

```bash
# 编辑 docker-compose.yml 中的 FLUXVAULT_JWT_SECRET、FLUXVAULT_ADMIN_PASSWORD 与 FLUXVAULT_ALLOWED_ORIGIN
docker compose up -d --build
```

完整环境变量说明与 D1 模式配置见 [Docker 部署文档](docs/specs/docker-deployment.md)。

### Windows Server

1. 从 [GitHub Releases](https://github.com/helantianshen/FluxVault/releases) 下载并解压 `fluxvault-windows-amd64.zip`。
2. 复制 `config.sqlite.example.yaml` 到 `config.sqlite.local.yaml`，填写数据库绝对路径、管理员密码、JWT 密钥和面板的 `allowed_origin`，然后运行 `.\fluxvault-api.exe -config config.sqlite.local.yaml`。
3. 将压缩包中的 `panel` 目录设为 IIS 或其他静态服务器的站点根目录。用网关公开管理和公开 API，再在面板登录页填写两个地址。 [Windows 完整部署步骤](docs/specs/windows-deployment.md)

### Cloudflare

1. 在 Cloudflare 后台创建 D1 数据库，并配置最小 `wrangler.production.local.jsonc`（仅需 `name`、`account_id` 与 `d1_databases[0]`）。
2. 构建前端并通过 `npm --prefix apps/worker-ts run prepare:assets` 打包为 Worker Static Assets，执行 `wrangler deploy` 部署。
3. 在 Cloudflare Worker 后台绑定 **1 个自定义域名**，并在「变量和机密」设置 `RUNTIME_MODE=d1`、`ADMIN_USERNAME`、`JWT_SECRET`、`ADMIN_PASSWORD`；首次访问自动初始化 D1 表结构，各存储后端直传上限内优先整块单文件上传（Worker 最高 50 MiB），超限或失败时可提示自定义分片大小上传。 [Cloudflare 完整部署步骤](docs/specs/cloudflare-deployment.md#新环境部署推荐单域名一体化)

## 支持的存储后端

登录管理台后在 **「API 节点 → 管理存储实例 → 添加实例」** 直接填写凭据（加密存库），也可引用环境变量 Secret：

| 存储后端 | 所需配置项 | Worker 单文件直传上限 | 超限 / 失败处理 |
| --- | --- | --- | --- |
| **Telegram** | `bot_token`、`chat_id`（Go 版可选自托管 Bot API） | `20 MiB`（≤ 20 MiB 整块直传，不产生分片） | 弹窗提示并可自定义单片大小分片上传、流式拼接下载 |
| **S3 兼容 / Cloudflare R2** | `endpoint`、`region`、`bucket`、`access_key`、`secret_key`、可选 `prefix` | `50 MiB` | 支持自定义分片大小分片上传与流式下载 |
| **GitHub Releases** | `owner`、`repo`、`release_id`、`token` | `50 MiB` | 支持自定义分片大小分片上传与流式下载 |
| **Discord** | `webhook_url` 或 `bot_token` + `channel_id` | `24 MiB` | 下载自动刷新附件 CDN 链接；超限可自定义分片上传 |
| **HuggingFace Datasets** | `repo`（`owner/repo`）、`token`、可选 `prefix` | `35 MiB` | 支持普通提交与 LFS 上传；超限可自定义分片上传 |
| **WebDAV** | `base_url`、`username`+`password` 或 `bearer_token`、可选 `root_path` | `50 MiB` | 自动 `MKCOL` 建目录；超限可自定义分片上传 |

## Telegram 存储

| 上传方式 | 需要准备 | 单文件上限 |
| --- | --- | --- |
| 云端 Bot API | Bot Token、频道或群组的 Chat ID | Go API 最高 20 MiB；Worker ≤ 20 MiB 整块直传不产生分片，超限或失败时可自定义分片大小分片上传并流式拼接下载（不限总大小） |
| 自托管 Bot API（Go API） | 同一台服务器运行官方 `telegram-bot-api --local`，并准备 `api_id`、`api_hash` | FluxVault 可配置至 2000 MiB，实际受 Telegram 和网络限制 |

### 云端 Bot API

1. 在 Telegram 创建 Bot 或使用现有 Bot。把它加入要存文件的频道或群组，给它发文件的权限，准备 Bot Token 和数字 Chat ID。
2. 既可直接在管理台进入「API 节点 → 管理存储实例 → 添加存储实例」选择 Telegram 并填写 Bot Token 与 Chat ID（加密保存在节点数据库）；也可在 Linux 上运行 `sudo fluxvault telegram`（选择「Telegram 云端 Bot API」）、Windows 在 API 进程环境中设置 `TG_ARCHIVE`、Worker 写入同名 Secret，再使用环境变量 `Secret 引用` 接入。 [凭据格式](config/provider-secrets.example.json)
3. Go API 若仍使用默认的 8 MiB，可运行 `sudo fluxvault upload-size 20`。

### 自托管 Bot API（大文件）

1. 在 Go API 所在的服务器安装官方 Telegram Bot API 程序，申请 `api_id` 和 `api_hash`，以 `--local` 模式监听本机，并设置文件目录。FluxVault 的安装脚本负责连接该服务，Bot API 程序需要单独安装。 [安装与启动示例](docs/specs/provider-sdks.md#telegram-大文件)
2. 如果继续用现有 Bot，从云端迁移时按 Telegram 的 `logOut` 流程切换。在 Linux 运行 `sudo fluxvault telegram`，选择「自托管 Bot API」，填服务地址（如 `http://127.0.0.1:8081`）和文件目录。使用原 Bot、Chat ID 和 Secret 引用可继续使用原实例。 [Telegram 切换说明](https://core.telegram.org/bots/api#logout)
3. 运行 `sudo fluxvault upload-size 200`，将 Go API 的上限设为 200 MiB。然后在面板选择该 Telegram 实例，上传后下载原文件检查。Windows 手动设置 `max_upload_mib` 和网关的请求上限。 [Windows 配置](docs/specs/windows-deployment.md)

## 全局管理命令

安装后可在任意目录运行 `sudo fluxvault`，root 用户直接运行 `fluxvault`。菜单可更新（支持在更新前选择直连、默认加速或自定义加速下载源）、启停、重启、查询 / 设置（含面板设置与 API 设置分组）、查看日志和卸载。面板接入的 API 节点列表由「查询 / 设置 → 面板设置 → 设置节点」或 `fluxvault node` 命令统一配置，面板内不再单独增删节点。自定义下载源前缀使用 HTTPS 并以 `/` 结尾。

运行 `fluxvault --help` 查看命令，运行 `fluxvault <子命令> --help` 查看参数。下表以 root 终端为例，普通用户执行管理操作时加 `sudo`。

<details>
<summary>展开全部管理命令</summary>

| 命令 | 用途 |
| --- | --- |
| `fluxvault` | 打开交互菜单 |
| `fluxvault --help` | 查看命令列表 |
| `fluxvault status` | 查看组件地址、版本和服务状态 |
| `fluxvault start` / `fluxvault stop` / `fluxvault restart` | 启动、停止或重启 API |
| `fluxvault panel-start` / `fluxvault panel-stop` | 启用或停用面板 |
| `fluxvault reload` | 检查并重载 Nginx |
| `fluxvault port` | 修改对外服务端口 |
| `fluxvault upload-size [MiB]` | 设置单文件上限并应用到 API |
| `fluxvault logs api [-f]` / `fluxvault logs panel [-f]` | 查看 API 或面板日志，加 `-f` 持续跟踪 |
| `fluxvault config api` / `fluxvault config providers` | 编辑并应用 API 配置或存储凭据 |
| `fluxvault admin` / `fluxvault admin --reset-password` | 查看初始管理员用户名或重置密码 |
| `fluxvault api-keys` | 查看节点连接 API Key（`node_key`，缺失时自动生成）及公开 API Key 元数据 |
| `fluxvault node-key [--reset]` | 查看或重新生成节点连接 API Key（`node_key`） |
| `fluxvault origin [地址]` | 设置允许访问 API 的面板来源（`allowed_origin`） |
| `fluxvault node {list\|add\|remove}` | 查看、添加或删除面板接入的 API 节点列表 |
| `fluxvault telegram [--ref 名称]` | 配置 Bot Token、Chat ID 和 Bot API 模式，默认引用 `TG_ARCHIVE` |
| `fluxvault panel [--admin 地址] [--public 地址]` | 设置面板默认的管理 API 和公开 API 地址 |
| `fluxvault site panel 地址 [--cert 证书 --key 私钥]` | 修改面板站点地址和证书 |
| `fluxvault site api 管理地址 --public 公开地址 [--cert 证书 --key 私钥] [--public-cert 证书 --public-key 私钥]` | 修改 API 对外地址和证书 |
| `fluxvault source` | 从菜单切换发行包下载源 |
| `fluxvault source direct` / `fluxvault source fast` / `fluxvault source custom HTTPS前缀` | 使用官方直连、默认加速或自定义加速 |
| `fluxvault update [api、panel 或 all] [--tag vX.Y.Z]` | 更新已安装的组件，省略组件时更新本机全部已安装组件 |
| `fluxvault uninstall [api、panel 或 all]` | 确认后卸载所选组件，保留私有配置、数据库和远端文件 |

</details>

## 本地开发

需要 Go 1.26+、Node 24、npm 和 Python 3（迁移检查）。从项目根目录安装前端与工具依赖：

```bash
npm ci
npm ci --prefix apps/web
npm ci --prefix apps/worker-ts
```

下面是 Bash 示例。本地演示密码和签名值不是生产凭据。mock 只接受回环地址，元数据和对象会在后端重启后丢失。

### Go Native

```bash
cd apps/server-go
export FLUXVAULT_MOCK_ADMIN_PASSWORD='local-demo-password'
export FLUXVAULT_JWT_SECRET='local-demo-signing-secret-change-before-use-32'
go run ./cmd/server -config config.example.yaml
```

Public API：`http://127.0.0.1:18080`；Admin API：`http://127.0.0.1:18081`。`/healthz` 返回当前后端和 mock 模式。启动必须显式设置演示凭据；未设置会拒绝启动。

另开终端，在项目根目录启动前端：

```bash
npm --prefix apps/web run dev
```

打开 <http://127.0.0.1:5173>，用户名 `admin`，密码为上面设置的值。Token 保存在当前标签页的 sessionStorage 中，刷新后恢复未过期会话；退出、过期或 API 返回 401 时清除。浏览器禁止存储时退回内存登录。

### TypeScript Worker

在 `apps/worker-ts` 中，首次把 `.dev.vars.example` 复制为 `.dev.vars`，然后运行：

```bash
npm run dev
```

本地 Worker：`http://127.0.0.1:8787`。仅本地 mock 将 Public/Admin 两组路由放在同一个入口。前端切换 Worker 时，先停止已运行的前端，再从项目根目录启动：

```bash
VITE_ADMIN_API_URL=http://127.0.0.1:8787 VITE_PUBLIC_API_URL=http://127.0.0.1:8787 npm --prefix apps/web run dev
```

两端数据独立。部署时只选择一种后端；未来真实 Worker 接入需分离 Public/Admin 主机入口，不能直接发布当前本地 mock 配置。

## 数据库配置

Go API 手动部署可使用 SQLite 或 D1 配置，Worker 使用 D1 绑定。请从对应示例复制本地配置后再填写凭据。 [Go 配置](docs/specs/go-deployment.md) · [D1 配置与迁移](docs/specs/d1.md)

## 已有功能

- 管理员 bcrypt 登录、12 小时默认 JWT；Public Key 与 Admin JWT 分离。
- 文件分页、筛选、上传（支持拖放与 `/` 搜索快捷键）、详情、下载、删除与删除重试。
- 上传先建 pending 记录，完成后变为 ready；失败保留错误代码和记录 ID；删除失败保留 deleting。
- Key 的 scope、文件所有权、有效期、禁用、重新启用、轮换和永久撤销。原文只在创建或轮换时返回。
- 存储实例增删、重命名、启停；Secret 引用；公开 GitHub 实例拒绝 private；有关联文件时不能删实例。
- Telegram 仅删元数据，S3/GitHub 先删对象再删元数据。此处执行的是对应语义的 mock。
- React 桌面右侧详情、移动抽屉，表单校验、确认操作、加载与错误状态；短促的页面、详情、弹窗及点击反馈，适配减少动态效果偏好。

mock 每次启动生成三种存储实例和五条示例文件记录，其中 pending/deleting 是明确命名的故障演示数据。可重试删除 deleting 示例；pending 保留供排查，不提供未经远端核验的“强制成功”操作。示例只包含本地文本，没有真实云数据。

## 结构与约束

```text
apps/
  server-go/       Go + Gin + Viper，两个独立监听端口
  worker-ts/       Hono + Zod + JOSE，本地 workerd
  web/             React + Vite + Tailwind + Radix + TanStack Query
contracts/         OpenAPI 3.1，两端接口唯一来源
database/         SQLite 与 D1 的 SQL 迁移
design/prototype/  已获认可的交互原型
docs/specs/        模块组织、业务边界与阶段验收
scripts/           OpenAPI 类型生成
AGENTS.md          项目规则、契约例外与验证入口
```

两种后端按 `modules/{file,storage,identity,auth}` 收拢业务，模块内以 Handler → Service → Repository 接口协作；`app` 负责显式组装，`server` 负责路由，`infra` 实现内存与外部存储。Go 配置和认证中间件分别位于 `config`、`middleware`。HTTP 层不操作数据库或存储 SDK。具体目录与构造入口见 [代码组织](docs/specs/code-organization.md)，业务边界见 [工程 Spec](docs/specs/foundation.md)，术语见 [GLOSSARY.md](GLOSSARY.md)，视觉规范见 [DESIGN.md](DESIGN.md)。

前端按 auth/files/instances/keys/settings 分功能；请求封装、生成契约类型、共享控件与业务页面分开。Radix 提供对话框、下拉选择及焦点管理，React Hook Form/Zod 管理表单，Motion 处理状态过渡。各应用有独立 package/go module 和锁文件，不依赖根目录运行时。

开发前读取 [项目规则](AGENTS.md)。

不要手改 `apps/web/src/api/schema.d.ts`。修改 OpenAPI 后执行 `npm run contracts:types`。

## 真实存储 SDK

两端的 `infra/providers` 提供真实存储适配器。Go 在 SQLite 和 D1 模式下使用这些适配器，Worker 在 D1 模式下启用。Go 使用 AWS SDK v2、go-github、go-telegram/bot；Worker 使用 AWS SDK v3、Octokit、grammY Web。

存储实例的 Secret 引用，对应服务进程环境变量或 Cloudflare Secret 中的同名 JSON 字符串。 [配置示例](config/provider-secrets.example.json) · [存储适配器说明](docs/specs/provider-sdks.md)

## 验证

2026-10-27 按要求清理全部测试源码、测试辅助工具和浏览器测试产物。以下命令只进行静态检查与构建；历史验收记录不代表当前仓库仍提供可执行测试。

```bash
npm run contracts:lint
npm run contracts:types
npm run format:check
npm --prefix apps/worker-ts run lint
npm --prefix apps/worker-ts run typecheck
npm --prefix apps/worker-ts run build
npm --prefix apps/web run lint
VITE_ADMIN_API_URL=http://127.0.0.1:18081 npm --prefix apps/web run build
(cd apps/server-go && go vet ./... && go build ./...)
```


Worker 的 `build` 仅 `wrangler deploy --dry-run`，不会部署。CI 保留格式、静态检查、契约类型生成及构建检查。

面板可单独构建和部署，首次打开时在登录页设置 API 连接，也可通过构建变量预设地址。已登录时可以在「系统设置 → API 连接」更换地址。HTTPS 站点使用 HTTPS API，并在后端允许面板的 Origin。预览本地构建产物：`npm --prefix apps/web run preview`（需停止占用 5173 的开发服务）。静态托管需为客户端路由提供回退到 `index.html`；`public/_redirects` 提供支持该格式的平台规则。

管理员可以在「用户管理」添加或删除管理员和普通用户。普通用户可以上传、查看和删除自己的文件。初始管理员受保护。删除账号后，其会话失效，文件归管理员继续管理。已有 D1 部署升级前需应用 `0003_console_users.sql`。

## 当前阶段边界

mock 每个文件最大 8 MiB、对象总量最多 32 MiB，上传预留配额并限制读取；Go 对象写入专用临时目录，Worker 对象在内存中。它们是本地资源保护值，不是实际 Provider 限制。浏览器下载当前有界 mock 文件使用 Blob，真实大文件需在下一阶段确认流式下载方案。

SQLite 和 D1 均支持首次初始化持久化管理员，配置见 [Go 部署说明](docs/specs/go-deployment.md)。S3 直传和完成核验仍待实现。Linux 自托管通过全局脚本应用配置并重启 API。开发入口默认使用 mock。退出只清除浏览器会话，删除面板账号会使该账号的已有会话失效。

下一阶段需配置 D1 与相应 Provider Secrets，再分别验收流式读写、平台限制、限流/超时、远端删除失败补偿、并发条件更新与生产入口隔离。[工程 Spec](docs/specs/foundation.md) 保留了需要单独确认的 S3 直传契约取舍。

### 公开文件直链

在面板的 API 连接中设置公开 API 的 origin（不含路径），例如 `https://files.example.com`，即可生成公开文件直链。Go 本地入口为 `http://127.0.0.1:18080`，Worker 本地入口为 `http://127.0.0.1:8787`。构建变量 `VITE_PUBLIC_API_URL` 可预设该地址。

公开文件详情可复制下载短链 `/s/<短码>`，支持预览的图片还可复制 `/p/<短码>`。短码由文件 ID 生成，在公开 API 的域名下转到下载或预览接口。

「复制图片分享链接」生成独立网页 `/i/<短码>`。页面包含缩略预览、原图下载和 Powered by FluxVault 页脚。Markdown 内嵌图片继续使用图片预览链接。

公开且 ready 的文件在详情中提供可复制地址：`{public-origin}/api/v1/files/{id}/content`。上传成功后选中该文件，移动端打开详情。API 上传响应保持原契约，调用方也可用响应的 `id` 组合上述地址；private 文件不提供匿名分享。

TS Worker 的 D1 模式对 Public 下载入口启用 Cache API，公开文件正文内部缓存 1 小时；每次请求仍先检查身份、文件权限与 ready 状态。管理下载和私有下载不缓存，浏览器响应保持 `Cache-Control: no-store`。缓存失败退回正常代理下载，Telegram 凭据和远端地址不进入公开链接。mock 不启用此缓存。

Go 持久化模式同样缓存公开正文一小时，总正文上限 32 MiB、256 项。私有、管理和 mock 入口跳过缓存。附件流式转发，完整成功后才保存副本。

缓存按当前请求主机（Worker 还区分协议）、文件路径和元数据更新时间隔离，查询参数不创建额外正文副本。删除后新请求通过元数据检查被拒绝，不依赖各节点立即清除缓存；已经开始的下载和已保存副本无法撤回。不要在网关前再配置绕过业务检查的整页缓存规则。文件仍按附件下载，不增加 Range 或私有签名分享。

历史定向检查验证了内存仓储和模拟缓存下的真实路由与服务逻辑，记录见 [验证记录](docs/specs/verification.md)；检查脚本已按要求清理，历史结果不代表 Cloudflare 边缘缓存或 Telegram 线上验收。

### 管理台图片预览

就绪图片在文件详情中自动预览，支持 JPEG、PNG、GIF、WebP、AVIF、BMP。公开和私有图片都通过当前管理员会话鉴权获取正文；请求失败或图片损坏时可重试。关闭详情或切换图片后释放临时地址，其他格式仍可下载查看。此功能不改变公开直链的附件下载行为。

### 图片内嵌与格式识别

Go Native 与 TS Worker 均提供独立 `/api/v1/files/{id}/preview` 和管理员 `/admin/v1/files/{id}/preview`，共享契约保留在 `contracts/worker-preview.openapi.yaml`。原 content 下载入口继续返回原始字节。预览按文件头识别 PNG、JPEG、GIF、WebP、AVIF、BMP；HEIC/HEIF、TIFF、ICO、SVG、PDF、ZIP 可以识别但不提供预览。其他内容显示未知格式，不把后缀或上传 MIME 当成实际格式。损坏的受支持位图由浏览器报告解码失败，并显示实际格式；请求失败时只能显示上传声明格式，明确标注尚未验证。

文件区支持列表、详细、小图标和大图标，当前浏览器会记住选择。列表按可见范围加载最长边 160 像素的缩略图，详情和新复制的公开图片预览链接使用最长边 960 像素的缩图。点击「查看原图」才加载原尺寸图片。Go 与 Worker 会在首个请求时生成相应尺寸，并缓存有界副本；请求仍先校验访问权限及文件状态。缩图支持 JPEG、PNG、GIF、WebP、BMP，输入最多 8 MiB、约 1200 万像素且边长不超过 8192。GIF 缩图是静态画面。原来的 `/preview` 地址继续返回原尺寸预览，下载始终保留原文件。

公开预览缓存与原下载缓存分离，命中前仍检查文件权限和状态，客户端 no-store；不要配置绕过后端的整页缓存。真实边缘缓存命中须另行验收。

Go 支持通过服务端 IP 或域名中转访问；外部 HTTP 和 HTTPS 均可用，HTTPS 在 Nginx 等网关终止后通过 HTTP 回源。构建时将 API 地址设为外部 origin，HTTPS 管理台使用 HTTPS API。监听配置、双协议网关示例和验证入口见 [Go 部署说明](docs/specs/go-deployment.md)。
