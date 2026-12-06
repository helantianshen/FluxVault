# Cloudflare 部署

## 新环境部署

准备一个 Cloudflare 账号、一个 D1 数据库、两个 Worker 自定义域名和一个面板地址。以下用 `admin.example.com`、`files.example.com` 和 `panel.example.com` 举例。D1 保存账号和文件索引，文件正文存入面板中配置的存储实例。

### 1. 准备 Worker 配置和 D1

在仓库根目录安装依赖，复制生产配置为本地文件。把示例中的账号、数据库和域名全部替换成你自己的值。

```bash
npm ci --prefix apps/worker-ts
npm ci --prefix apps/web
cd apps/worker-ts
cp wrangler.production.jsonc wrangler.production.local.jsonc
npx wrangler login
```

| 配置项 | 填写内容 |
| --- | --- |
| `name`、`account_id` | 你的 Worker 名称和 Cloudflare Account ID |
| `d1_databases[0]` | 保留绑定名 `DB` 和迁移路径，替换 `database_name`、`database_id` |
| `routes` | 两个自定义域名的 `pattern`，保留 `custom_domain: true` |
| `vars.ADMIN_HOST`、`vars.PUBLIC_HOST` | 与路由对应的主机名，如 `admin.example.com` 和 `files.example.com` |
| `vars.ALLOWED_ORIGIN` | 浏览器打开面板的完整来源，如 `https://panel.example.com` |
| `vars.ADMIN_USERNAME` | 首次初始化时的管理员用户名，默认 `admin` |

核对 D1 绑定指向自己的数据库后应用迁移并部署。已有数据的 D1 先查阅迁移说明。 [D1 迁移说明](d1.md#迁移与启动)

```bash
npx wrangler d1 migrations apply DB --config wrangler.production.local.jsonc --remote
npx wrangler deploy --config wrangler.production.local.jsonc
```

### 2. 设置 Secret

在 `apps/worker-ts` 目录执行以下命令，按提示输入随机 JWT 密钥（至少 32 字节）和初始管理员密码（12 至 72 字节）。已有管理员时可保留原密码。

```bash
npx wrangler secret put JWT_SECRET --config wrangler.production.local.jsonc
npx wrangler secret put ADMIN_PASSWORD --config wrangler.production.local.jsonc
```

使用 Telegram 存储时，通过同样的命令写入 `TG_ARCHIVE`，输入包含 `bot_token` 和 `chat_id` 的 JSON。Worker 使用云端 Bot API，上传上限为 8 MiB。 [凭据格式](../../config/provider-secrets.example.json)

### 3. 发布面板并登录

回到仓库根目录，构建面板。将 `apps/web/dist` 通过 Direct Upload 发布到 Cloudflare Pages，把面板域名设为和 `ALLOWED_ORIGIN` 相同的地址。

```bash
VITE_ADMIN_API_URL=https://admin.example.com \
VITE_PUBLIC_API_URL=https://files.example.com \
npm --prefix apps/web run build
```

打开面板，核对 API 连接中的两个地址，用管理员账号登录。配置了 Telegram 凭据后，在「存储实例 → 添加实例」选择 Telegram，Secret 引用填 `TG_ARCHIVE`，上传并下载小文件验证。 [Wrangler 命令文档](https://developers.cloudflare.com/workers/wrangler/commands/)

## 部署记录

2026-10-24 用户授权部署 Worker 与 Cloudflare Pages，复用远程 D1 `test`。根域名及原站保留。

### 已部署资源

- Worker：`fluxvault-api`，配置为 `apps/worker-ts/wrangler.production.jsonc`
- 管理入口：`https://vault-admin.gyvv.top`，只接受 `/admin/v1` 路径和 `/healthz`
- Public 入口：`https://vault-api.gyvv.top`，只接受 `/api/v1` 路径和 `/healthz`
- Pages：`fluxvault-console`，通过 Direct Upload 发布 `apps/web/dist`
- D1：`test`；0001/0002 已在远程完成迁移，已有管理员，不重复初始化

Worker 通过 Secret 保存 `JWT_SECRET` 和 Telegram 配置 `TG_ARCHIVE`；不上传 Go 的 D1 API Token 或管理员初始化密码。`workers_dev`、预览 URL 均关闭。域名限制在数据库初始化和 CORS 之前执行，未知主机及交叉 API 路径返回 404；未配置域名的 D1 本地调试仍仅允许回环主机。

### 当前域名与验收状态

FluxVault 前端使用 `https://fluxvault.gyvv.top`。Pages 已添加新自定义域名，Worker `ALLOWED_ORIGIN` 已更新并重新部署。用户已添加 `fluxvault` → `fluxvault-console.pages.dev` 的 CNAME。Cloudflare 已确认域名、verification 和证书 validation 均 active。直连正式域名 HTTPS 返回 200；首页标题、JS/CSS 与本地部署产物哈希匹配，`/settings` 返回同一应用入口和资源。

用户调整 API 挑战规则后，线上管理员登录和 system/files/instances/keys 均返回 200，系统报告 `worker-ts` / `d1`。交叉入口返回 404，Public API 未认证返回 401。新前端 Origin 的预检通过，旧站 Origin 不获准。Pages 默认域名首页返回 200 和预期 HTML。Python HTTP 客户端仍可能收到 Cloudflare 1010，curl 实际请求成功，不能将此客户端差异归因为应用故障。

内置浏览器访问正式域名仍报 ERR_CONNECTION_CLOSED；本机代理线路同样 TLS 失败，但仅对验证请求不使用代理后 HTTPS 和资源校验成功。尚未实际渲染新域名页面，也未声称完整浏览器交互验收。Telegram Token 与私聊目标已校验，`Telegram 归档` 实例已创建并启用；尚未执行独立的上传下载验收。

### 后续发布

从仓库根目录执行 Worker 静态检查，然后发布：

```bash
npm --prefix apps/worker-ts run lint
npm --prefix apps/worker-ts run typecheck
(cd apps/worker-ts && npx wrangler deploy --config wrangler.production.jsonc)
```

已有 Secret 在正常发布中保留；需要更换时使用 Wrangler Secret 命令，不把原文写入配置或脚本。

前端构建与上传：

```bash
VITE_ADMIN_API_URL=https://vault-admin.gyvv.top VITE_PUBLIC_API_URL=https://vault-api.gyvv.top npm --prefix apps/web run build
(cd apps/web && ../worker-ts/node_modules/.bin/wrangler pages deploy dist --project-name fluxvault-console --branch main --commit-dirty=true)
```

仅上传 `dist`。`public/_redirects` 提供 SPA 路由回退。前端域名必须与 Worker 的 `ALLOWED_ORIGIN` 完全一致。更新已有 Pages 项目时，可继续用上面的命令发布。

### 历史验证

Worker lint、typecheck、dry-run、入口隔离临时检查，Web lint/build，以及根 format:check 通过。前端产物已检查不含 JWT、管理员密码或 D1 Token。保留既有 chunk 大小提示，无依赖升级、Git 提交或推送。

首次 Worker 版本：`e35a4c4c-1685-4aa8-b875-07c9907e9661`。
首次 Pages 部署：`https://c8be609e.fluxvault-console.pages.dev`。
这证明发布完成，不代表自定义域名或线上业务验收完成。Telegram Secret 和实例已配置；上传下载不在此次独立验收结果中。

跨域更新后的 Worker 版本：`44d67071-7bf4-4bf5-8202-c5b67e85c542`。

2026-10-25 用户确认使用无问题并授权提交及推送。该确认不替代上述未执行的独立检查。
