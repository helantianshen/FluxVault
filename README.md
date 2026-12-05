# FluxVault

简体中文 · [English](README_en.md)

多存储源文件托管服务的首阶段工程基础。Go Native 与 TypeScript/Hono Worker 独立运行，使用相同的 Public/Admin OpenAPI；React 管理台对接其中任意一个后端。默认运行本地 mock 闭环；S3（RustFS/MinIO）、GitHub Release、Telegram 的 SDK 适配器已实现，仅在显式 D1 模式启用，RustFS S3 曾完成显式真实往返验证，D1 仓储已实现，远程账户连接待填写配置后单独验收。

## 快速运行

### Linux 自托管

支持运行 systemd 的 Linux amd64 和 arm64。脚本先检查环境，并使用可用的 apt、dnf 或 yum 补装缺少的 Python 3.6+ 和 Nginx。安装 API 前准备已完成迁移的 Cloudflare D1 数据库和 API Token。使用 HTTPS 时，准备域名和证书。[D1 配置与迁移](docs/specs/d1.md)

从 GitHub 直连下载并运行：

```bash
curl -fsSL https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

通过加速地址下载并运行：

```bash
curl -fsSL https://gh-proxy.com/https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

已在 root 终端时可省略 `sudo`。在菜单中选择「只安装面板」「只安装 API」或「安装两者」，然后选择发行包下载源。分开部署时，两台服务器运行同一个脚本，各自选择所需组件。也可在源码目录运行 `bash scripts/deploy/install.sh`。

安装时填写对外端口（默认 `8080`），完成后打开 `http://服务器IP:8080`。同机安装的面板与 API 共用该端口。域名可稍后添加 A 记录指向服务器，使用同一端口访问；配置 HTTPS 时再通过「修改设置」填写域名和证书。分开部署时，在面板填写另一台服务器的 API 地址，并在 API 配置中将 `allowed_origin` 设为面板的访问地址。

安装后，在任意目录运行 `sudo fluxvault`，root 用户直接运行 `fluxvault`。菜单显示版本、状态和地址，提供更新、启停、重启、修改设置、日志和卸载。官方直连、默认加速和自定义加速在「修改设置 → 下载源」中切换。

#### 查看命令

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
| `fluxvault logs api [-f]` / `fluxvault logs panel [-f]` | 查看 API 或面板日志，加 `-f` 持续跟踪 |
| `fluxvault config api` / `fluxvault config providers` | 编辑并应用 API 配置或存储凭据 |
| `fluxvault telegram [--ref 名称]` | 交互配置 Bot Token 和 Chat ID，默认引用 `TG_ARCHIVE` |
| `fluxvault panel [--admin 地址] [--public 地址]` | 设置面板默认的管理 API 和公开 API 地址 |
| `fluxvault site panel 地址 [--cert 证书 --key 私钥]` | 修改面板站点地址和证书 |
| `fluxvault site api 管理地址 --public 公开地址 [--cert 证书 --key 私钥] [--public-cert 证书 --public-key 私钥]` | 修改 API 对外地址和证书 |
| `fluxvault source` | 从菜单切换发行包下载源 |
| `fluxvault source direct` / `fluxvault source fast` / `fluxvault source custom HTTPS前缀` | 使用官方直连、默认加速或自定义加速 |
| `fluxvault update [api、panel 或 all] [--tag vX.Y.Z]` | 更新已安装的组件，省略组件时更新本机全部已安装组件 |
| `fluxvault uninstall [api、panel 或 all]` | 确认后卸载所选组件，保留私有配置、D1 数据和远端文件 |

</details>

自定义加速前缀使用 HTTPS 并以 `/` 结尾。发行包下载后校验 SHA-256。在面板创建 Telegram 存储实例时，Secret 引用填服务器上配置的名称。

### Windows Server 自托管

从 [GitHub Releases](https://github.com/helantianshen/FluxVault/releases) 下载 `fluxvault-windows-amd64.zip`。包内包含 `fluxvault-api.exe` 和完整的 `panel` 静态面板，两者可以部署在同一台 Windows Server 上。[Windows 部署说明](docs/specs/windows-deployment.md)

### 本地开发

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

## D1 配置

填写 `apps/server-go/config.d1.local.yaml`（Go），或 `apps/worker-ts/wrangler.d1.local.jsonc` 与 `.dev.vars.d1`（Worker）。本机私密副本已创建并被 Git 忽略；新检出从相邻 example 文件复制。完整字段、迁移及启动说明见 [D1 接入](docs/specs/d1.md)。本轮尚未连接远程 D1。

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
database/         D1 SQL migrations（远程迁移需显式执行）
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

两端的 `infra/providers` 包含可编译、可测试的真实 SDK 适配器。`app/sdk.go` / `app/sdk.ts` 提供工厂，由显式 D1 组装入口调用，默认入口保持 mock。Go 使用 AWS SDK v2、go-github、go-telegram/bot；Worker 使用 AWS SDK v3、Octokit、grammY Web。

实例的 Secret 引用对应一个环境变量/Cloudflare Secret 中的 JSON 字符串，格式见 [配置示例](config/provider-secrets.example.json)。填入 Secret 不会自动启用 SDK；真实运行需显式选择 D1 配置、完成迁移和独立联调。范围、目标绑定、错误处理与限制见 [SDK 接入说明](docs/specs/provider-sdks.md)。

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

D1 Repository 与持久化管理员首次初始化已实现，配置填写入口及迁移步骤见 [D1 接入说明](docs/specs/d1.md)。S3 直传和完成核验仍待实现。Linux 自托管通过全局脚本应用配置并重启 API。开发入口默认使用 mock。退出只清除浏览器会话，删除面板账号会使该账号的已有会话失效。

下一阶段需配置 D1 与相应 Provider Secrets，再分别验收流式读写、平台限制、限流/超时、远端删除失败补偿、并发条件更新与生产入口隔离。[工程 Spec](docs/specs/foundation.md) 保留了需要单独确认的 S3 直传契约取舍。

### 公开文件直链

在面板的 API 连接中设置公开 API 的 origin（不含路径），例如 `https://files.example.com`，即可生成公开文件直链。Go 本地入口为 `http://127.0.0.1:18080`，Worker 本地入口为 `http://127.0.0.1:8787`。构建变量 `VITE_PUBLIC_API_URL` 可预设该地址。

公开文件详情可复制下载短链 `/s/<短码>`，支持预览的图片还可复制 `/p/<短码>`。短码由文件 ID 生成，在公开 API 的域名下转到下载或预览接口。

「复制图片分享链接」生成独立网页 `/i/<短码>`。页面包含缩略预览、原图下载和 Powered by FluxVault 页脚。Markdown 内嵌图片继续使用图片预览链接。

公开且 ready 的文件在详情中提供可复制地址：`{public-origin}/api/v1/files/{id}/content`。上传成功后选中该文件，移动端打开详情。API 上传响应保持原契约，调用方也可用响应的 `id` 组合上述地址；private 文件不提供匿名分享。

TS Worker 的 D1 模式对 Public 下载入口启用 Cache API，公开文件正文内部缓存 1 小时；每次请求仍先检查身份、文件权限与 ready 状态。管理下载和私有下载不缓存，浏览器响应保持 `Cache-Control: no-store`。缓存失败退回正常代理下载，Telegram 凭据和远端地址不进入公开链接。mock 不启用此缓存。

Go 的 D1 模式提供同样的公开正文缓存边界，使用进程内一小时缓存，总正文上限 32 MiB、256 项；私有、管理和 mock 入口不缓存。附件仍流式转发，完整成功后才保存副本。

缓存按当前请求主机（Worker 还区分协议）、文件路径和元数据更新时间隔离，查询参数不创建额外正文副本。删除后新请求通过元数据检查被拒绝，不依赖各节点立即清除缓存；已经开始的下载和已保存副本无法撤回。不要在网关前再配置绕过业务检查的整页缓存规则。文件仍按附件下载，不增加 Range 或私有签名分享。

历史定向检查验证了内存仓储和模拟缓存下的真实路由与服务逻辑，记录见 [验证记录](docs/specs/verification.md)；检查脚本已按要求清理，历史结果不代表 Cloudflare 边缘缓存或 Telegram 线上验收。

### 管理台图片预览

就绪图片在文件详情中自动预览，支持 JPEG、PNG、GIF、WebP、AVIF、BMP。公开和私有图片都通过当前管理员会话鉴权获取正文；请求失败或图片损坏时可重试。关闭详情或切换图片后释放临时地址，其他格式仍可下载查看。此功能不改变公开直链的附件下载行为。

### 图片内嵌与格式识别

Go Native 与 TS Worker 均提供独立 `/api/v1/files/{id}/preview` 和管理员 `/admin/v1/files/{id}/preview`，共享契约保留在 `contracts/worker-preview.openapi.yaml`。原 content 下载入口继续返回原始字节。预览按文件头识别 PNG、JPEG、GIF、WebP、AVIF、BMP；HEIC/HEIF、TIFF、ICO、SVG、PDF、ZIP 可以识别但不提供预览。其他内容显示未知格式，不把后缀或上传 MIME 当成实际格式。损坏的受支持位图由浏览器报告解码失败，并显示实际格式；请求失败时只能显示上传声明格式，明确标注尚未验证。

文件区支持列表、详细、小图标和大图标，当前浏览器会记住选择。列表按可见范围加载最长边 160 像素的缩略图，详情和新复制的公开图片预览链接使用最长边 960 像素的缩图。点击「查看原图」才加载原尺寸图片。Go 与 Worker 会在首个请求时生成相应尺寸，并缓存有界副本；请求仍先校验访问权限及文件状态。缩图支持 JPEG、PNG、GIF、WebP、BMP，输入最多 8 MiB、约 1200 万像素且边长不超过 8192。GIF 缩图是静态画面。原来的 `/preview` 地址继续返回原尺寸预览，下载始终保留原文件。

公开预览缓存与原下载缓存分离，命中前仍检查文件权限和状态，客户端 no-store；不要配置绕过后端的整页缓存。真实边缘缓存命中须另行验收。

Go 支持通过服务端 IP 或域名中转访问；外部 HTTP 和 HTTPS 均可用，HTTPS 在 Nginx 等网关终止后通过 HTTP 回源。构建时将 API 地址设为外部 origin，HTTPS 管理台使用 HTTPS API。监听配置、双协议网关示例和验证入口见 [Go 部署说明](docs/specs/go-deployment.md)。
