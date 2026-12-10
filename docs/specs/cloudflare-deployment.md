# Cloudflare 部署

## 新环境部署（推荐：单域名一体化）

FluxVault Worker 版内置前端静态资源（Static Assets）与数据库自动建表，只需要 **1 个 Cloudflare 账号 + 1 个 D1 数据库 + 1 个自定义域名**（如 `vault.example.com`）即可部署完整前后端：

- 单域名同源访问：管理台、API 与分享链接共用同一域名；
- 自动初始化：首次访问时自动建表并初始化；
- 后台管理凭据：存储实例凭据（Telegram / S3·R2 / GitHub / Discord / HuggingFace / WebDAV）可在登录后直接加密保存在 D1，也可选用环境变量 Secret；
- 灵活上传：Worker 代理单次直传上限 `50 MiB`（可在环境变量 `MAX_UPLOAD_MIB` 调整，设为 `0` 不限制），按各后端实际直传上限（Telegram `20 MiB`、Discord `24 MiB`、HuggingFace `35 MiB`、S3/R2·GitHub·WebDAV `50 MiB`）优先整块直传；超限或直传失败时弹窗提示，支持自定义单个分片大小（默认 `5 MiB`）分片上传与流式拼接下载。

---

### 1. 在 Cloudflare 后台创建 D1 数据库并获取 Account ID

1. 登录 Cloudflare 控制台，点击左侧 **「Workers 和 Pages」**，在右侧边栏复制 **`账户 ID（Account ID）`**。
2. 点击左侧 **「存储和数据库（Storage & Databases）」->「D1 SQL 数据库」->「创建（Create）」**：
   - 输入数据库名称（如 `fluxvault-db`）并创建。
   - 点进创建好的数据库，复制并记下 **`Database ID`**（UUID）。

### 2. 构建前端资源并部署一体化 Worker

在仓库根目录安装依赖、打包前端并复制最小配置（不要直接提交敏感配置）：

```bash
npm ci --prefix apps/web
npm --prefix apps/web run build
npm ci --prefix apps/worker-ts
npm --prefix apps/worker-ts run prepare:assets

cd apps/worker-ts
cp wrangler.production.jsonc wrangler.production.local.jsonc
npx wrangler login
```

打开 `apps/worker-ts/wrangler.production.local.jsonc`，**只需补充这 3 项绑定**（建议删掉多余注释或字段，环境变量统一在下一步网页后台配置）：

| 配置项 | 填写内容 |
| --- | --- |
| `name` | 你的 Worker 名称（如 `fluxvault`） |
| `account_id` | 第 1 步复制的 Cloudflare Account ID |
| `d1_databases[0]` | `binding` 保持 `"DB"` 与 `migrations_dir` 不变，替换 `database_name` 和 `database_id` |

完整示例（`apps/worker-ts/wrangler.production.local.jsonc`，把尖括号部分替换成你自己的即可）：

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "fluxvault",
  "main": "src/index.ts",
  "compatibility_date": "2026-10-12",
  "account_id": "<你的 Cloudflare Account ID>",
  "workers_dev": false,
  "preview_urls": false,
  "assets": {
    "directory": "./dist-assets",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": [
      "/admin/*",
      "/api/*",
      "/s/*",
      "/p/*",
      "/i/*",
      "/g/*",
      "/healthz",
      "/fluxvault-config.js"
    ]
  },
  "vars": {
    "RUNTIME_MODE": "d1",
    "ADMIN_USERNAME": "admin"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "fluxvault-db",
      "database_id": "<你的 D1 Database ID>",
      "migrations_dir": "../../database/migrations"
    }
  ]
}
```

保存后直接部署：

```bash
npx wrangler deploy --config wrangler.production.local.jsonc
```

### 3. 在 Cloudflare 网页后台绑定域名与设置环境变量

进入 Cloudflare 控制台 **「Workers 和 Pages」-> 点进刚部署的 Worker ->「设置」**：

1. **「域和路由（Domains & Routes）」-> 添加自定义域**：
   - 绑定你的域名（如 `vault.example.com`）。单域名模式下前端页面、管理接口与分享外链共用这一个域名，自动同源访问。
   - *(可选)* 如需把管理 API 与公开分享域名拆开隔离，可绑定两个域名，并在下方变量中分别填入 `ADMIN_HOST`、`PUBLIC_HOST` 和 `ALLOWED_ORIGIN`。

2. **「变量和机密（Variables and Secrets）」-> 点「+ 添加变量」**：

| 类型 | 名称 | 是否必填 | 填写内容 |
| --- | --- | --- | --- |
| 变量（Text） | `RUNTIME_MODE` | 必填 | 固定填 `d1`（生产持久化模式） |
| 变量（Text） | `ADMIN_USERNAME` | 必填 | 管理员用户名（1～120 字符，默认 `admin`，可自定义） |
| 密钥（Secret） | `JWT_SECRET` | 必填 | 自己随机生成一串 **至少 32 字节** 的字符（用于登录签名与存储凭据加密） |
| 密钥（Secret） | `ADMIN_PASSWORD` | 初始化必填（二选一） | 自定管理员登录密码（**12～72 字节**；首次请求写入 D1 管理员表） |
| 变量（Text） | `ADMIN_HOST` | 仅双域隔离时必填 | 管理 API 域名（不含 `https://`；单域模式留空不填） |
| 变量（Text） | `PUBLIC_HOST` | 仅双域隔离时必填 | 公开 API 域名（不含 `https://`，须与 `ADMIN_HOST` 不同；单域模式留空不填） |
| 变量（Text） | `ALLOWED_ORIGIN` | 仅跨域/双域时必填 | 面板完整来源（必须带 `https://` 且末尾不加 `/`；单域一体化模式留空不填） |
| 变量（Text） | `MAX_UPLOAD_MIB` | 可选 | Worker 单次直传大小上限（单位 MiB，默认 `50`；设为 **`0` 表示不限制**，直接尝试整块上传，失败时提示改用自定义分片） |
| 密钥（Secret） | `NODE_KEY` | 可选 | 节点连接校验 Key（若未设 `ADMIN_PASSWORD`，可用于首次在面板配对初始化管理员） |
| 密钥（Secret） | 自定义名称（如 `TG_ARCHIVE`） | 可选 | 若不在网页后台直接填写存储凭据，可在此写入一行 JSON（格式见 [凭据格式](../../config/provider-secrets.example.json)），并在面板选择「引用本地环境变量 Secret」 |

### 4. 登录并添加存储实例

1. 浏览器打开 `https://vault.example.com/healthz`，返回 `{"status":"ok","mode":"d1","backend":"worker-ts"}` 即表示 Worker 与 D1 自动建表已完成。
2. 打开 `https://vault.example.com`，使用设置的 `ADMIN_USERNAME` 和 `ADMIN_PASSWORD` 直接登录。
3. 进入 **「存储实例 -> 添加实例」**，支持以下 6 类存储后端，凭据可直接加密保存在 D1：
   - **Telegram**：`bot_token` + `chat_id`（≤ 20 MiB 整块直传频道不产生分片；> 20 MiB 可提示自定义分片大小分片上传，突破官方 20 MB 下载限制）
   - **S3 兼容（Cloudflare R2 / MinIO / OSS）**：`endpoint`、`region`、`bucket`、`access_key`、`secret_key`
   - **GitHub Releases**：`owner`、`repo`、`release_id`、`token`
   - **Discord**：`webhook_url` 或 `bot_token` + `channel_id`
   - **HuggingFace Datasets**：`repo`（`owner/repo`）、`token`、可选 `prefix`
   - **WebDAV**：`base_url` +（`bearer_token` 或 `username` + `password`）、可选 `root_path`

> **提示**：如果你习惯用命令行写入密钥，也可以运行 `npx wrangler secret put <名称> --config wrangler.production.local.jsonc`；如果 `wrangler.production.local.jsonc` 里保留了 `vars` 块，下次运行 `wrangler deploy` 会覆盖网页后台修改过的同名普通变量（加密密钥 Secret 不会被覆盖）。

---

### 5. 如何添加各类存储实例（网页直填或 Secret 引用）

登录后进入 **「API 节点 → 管理存储实例 → 添加实例」**，有**两种方式**添加任意存储实例：

- **方式 A（推荐，网页直接填写）**：不用改环境变量，直接在表单里填参数，系统会用 `JWT_SECRET` 加密保存到 D1 数据库。
- **方式 B（环境变量 Secret 引用）**：先在 Cloudflare 控制台 Worker **「设置 → 变量和机密」** 添加一个加密密钥（如 `TG_ARCHIVE`、`S3_MAIN`），内容为下方对应的一行 JSON；再在添加实例弹窗勾选 **「改为引用节点本地环境变量 Secret」**，填入同名 Secret 名称即可。

下面列出全部 **6 类存储后端** 的必填字段与 Secret JSON 格式：

1. **Telegram**（Worker 直传上限 `20 MiB`，超限可提示分片上传突破限制）
   - 网页填写：`Bot Token`、`频道 / 群组 Chat ID`（需把 Bot 拉入频道/群组并给发送消息权限）
   - Secret JSON 示例：
     ```json
     {"bot_token":"123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxx","chat_id":"-1001234567890"}
     ```
2. **S3 兼容（Cloudflare R2 / MinIO / 阿里云 OSS / AWS S3）**（Worker 直传上限 `50 MiB`，超限可分片）
   - 网页填写：`Endpoint 地址`、`Region`（R2 填 `auto`）、`Bucket`、`Access Key`、`Secret Key`、可选 `对象前缀`
   - Secret JSON 示例（Cloudflare R2 示例）：
     ```json
     {"endpoint":"https://你的AccountID.r2.cloudflarestorage.com","region":"auto","bucket":"my-bucket","access_key":"xxx","secret_key":"yyy","prefix":"fluxvault"}
     ```
3. **GitHub Releases**（Worker 直传上限 `50 MiB`，超限可分片；公开仓库请勿存放私有文件）
   - 网页填写：`仓库所有者 (Owner)`、`仓库名称 (Repo)`、`Release ID（数字）`、`GitHub Token`
   - Secret JSON 示例：
     ```json
     {"owner":"your-name","repo":"storage-repo","release_id":12345678,"token":"ghp_xxxxxxxxxxxx"}
     ```
4. **Discord**（Worker 直传上限 `24 MiB`，超限可分片）
   - 网页填写：`Webhook URL` **或** `Bot Token` + `频道 Channel ID`（二者填其一即可，优先 Bot）
   - Secret JSON 示例（Webhook 或 Bot 二选一）：
     ```json
     {"webhook_url":"https://discord.com/api/webhooks/123456/abcdef"}
     ```
     ```json
     {"bot_token":"MTIxxxxxxxxxxxx","channel_id":"123456789012345678"}
     ```
5. **HuggingFace Datasets**（Worker 直传上限 `35 MiB`，超限可分片）
   - 网页填写：`Datasets 仓库（owner/repo）`、`Access Token（需写权限）`、可选 `目录前缀`
   - Secret JSON 示例：
     ```json
     {"repo":"username/my-vault","token":"hf_xxxxxxxxxxxx","prefix":"fluxvault"}
     ```
6. **WebDAV**（Worker 直传上限 `50 MiB`，超限可分片）
   - 网页填写：`WebDAV 根地址`、`用户名 + 密码`（或 `Bearer Token`）、可选 `子目录前缀`
   - Secret JSON 示例：
     ```json
     {"base_url":"https://dav.example.com/remote.php/dav/files/user","username":"admin","password":"your-password","root_path":"fluxvault"}
     ```

---

## 常见问题（FAQ）

1. **为什么已在 Cloudflare 后台添加了 `TG_ARCHIVE` 密钥，面板里还要再「添加实例」？**
   - Worker 里的 `TG_ARCHIVE` 只相当于「密钥保险箱」里的凭据（存放 `bot_token` 和 `chat_id`），不包含实例名称、单文件大小限制、启用状态等业务配置，也不会自动把环境变量暴露为存储仓库（你也可能同时配置多个 Secret）。
   - 因此首次使用时需要登录面板，进入 **「API 节点 → 管理存储实例 → 添加实例」**，选择 Telegram 并把 **Secret 引用** 填为 `TG_ARCHIVE`（只需绑定一次）。

2. **访问 `/healthz` 返回 `503`（`configuration_error: 请检查数据库迁移、管理员凭据与 JWT 密钥`）？**
   - 常见原因是创建了新 D1 数据库并部署了 Worker，但**忘记执行远程建表迁移**，或未设置 `JWT_SECRET` / `ADMIN_PASSWORD`（`JWT_SECRET` 需至少 32 字节随机串，自己随机生成即可；`ADMIN_PASSWORD` 为 12～72 字节自定密码）。
   - 执行 `npx wrangler d1 migrations apply DB --config wrangler.production.local.jsonc --remote` 即可完成建表。

3. **面板提示 `无法连接管理 API` 或报错 `CORS` / `403`，但 Worker 已经部署成功？**
   - **原因 A（地址填错）**：管理 API 必须填 `ADMIN_HOST`（如 `https://vault-admin.example.com`），不能填 `PUBLIC_HOST`（公开域名不提供 `/admin/v1` 接口，会返回 404 且无 CORS 头）。
   - **原因 B（Cloudflare 防护拦截）**：如果域名开启了 **Under Attack 模式（五秒盾）**、区域拦截或自定义 WAF 质询规则，后台跨域请求会被 Cloudflare 边缘直接拦截并返回 `403 Just a moment...`。请在 **「安全性 → 安全规则」** 为你的面板/API 域名或服务器 IP 添加 **Skip（跳过）** 规则，或调整安全级别。
   - **原因 C（`ALLOWED_ORIGIN` 不匹配）**：检查 Worker 变量 `ALLOWED_ORIGIN` 是否与浏览器地址栏里的面板来源完全一致（必须包含 `https://`，末尾不能有 `/`）。

4. **面板部署在 VPS 并开启了 Cloudflare 代理（小黄云），执行 `fluxvault node add/remove` 后网页仍显示旧节点？**
   - Cloudflare 默认缓存级别（Standard）会缓存 `.js` 文件，导致 `https://你的面板域名/fluxvault-config.js` 返回旧的边缘缓存（`cf-cache-status: HIT`）。
   - 建议在 Cloudflare **「缓存（Caching）→ 缓存规则（Cache Rules）」** 添加一条规则：当主机名等于面板域名且路径等于 `/fluxvault-config.js` 时，设置 **绕过缓存（Bypass cache）**（同时将浏览器 TTL 设为绕过缓存），然后手动清除一次该 URL 的缓存。

5. **在 VPS 全局脚本添加 Worker 节点时，填了 `NODE_KEY` 报错 `403`？**
   - Cloudflare Worker 版不使用 Go 后端的 `NODE_KEY` 配对校验（使用 `ADMIN_USERNAME` + `ADMIN_PASSWORD` 登录）。添加 Worker 节点时 **节点 API Key 直接留空回车跳过**（或使用 `--key ""`）即可。

---

### 第二部分：部署前端面板（Cloudflare Pages）

#### 1. 本地打包面板

回到仓库根目录安装依赖，并将第一步的两个 API 地址写入构建环境变量，生成 `apps/web/dist`：

* **macOS / Linux（Bash）**：
  ```bash
  npm ci --prefix apps/web
  VITE_ADMIN_API_URL=https://vault-admin.example.com \
  VITE_PUBLIC_API_URL=https://vault-api.example.com \
  npm --prefix apps/web run build
  ```
* **Windows（PowerShell）**：
  ```powershell
  npm ci --prefix apps/web
  $env:VITE_ADMIN_API_URL = "https://vault-admin.example.com"
  $env:VITE_PUBLIC_API_URL = "https://vault-api.example.com"
  npm --prefix apps/web run build
  ```

#### 2. 上传到 Cloudflare Pages

1. 在 Cloudflare 控制台点击左侧 **「Workers 和 Pages」-> 右上角「创建应用程序（Create）」**。
2. 切换到 **「Pages」** 标签页 -> 点击底部的 **「直接上传（Direct Upload / Upload assets）」**。
3. 填写项目名称（如 `fluxvault-console`）并创建项目。
4. 将本地生成的 **`apps/web/dist` 文件夹** 拖入上传区，点击 **「部署站点（Deploy site）」**。

#### 3. 绑定自定义域名并登录验证

1. 上传完成后进入该 Pages 项目 -> 点击顶部 **「自定义域（Custom domains）」->「设置自定义域」**。
2. 输入与 Worker `ALLOWED_ORIGIN` 一致的域名（如 `fluxvault.example.com`），按提示添加 CNAME 记录，等待状态变为 **有效（Active）**。
3. 浏览器打开 `https://fluxvault.example.com`，核对 API 连接地址后，使用 `admin` 和设置的 `ADMIN_PASSWORD` 登录。
4. 若已配置 Telegram Secret，在 **「存储实例 -> 添加实例」** 选择 Telegram，`Secret 引用` 填 `TG_ARCHIVE`，上传并下载小文件验证。 [Wrangler 命令文档](https://developers.cloudflare.com/workers/wrangler/commands/)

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
