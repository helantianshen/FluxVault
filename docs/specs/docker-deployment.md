# Docker 部署

FluxVault 提供单容器一体化 Docker 部署：容器内置 `fluxvault-api`（Go 后端）与 Nginx 托管的 React 管理台，默认在 `8080` 端口同源提供页面与 API，并把 SQLite 数据库持久化到 `/data`。

---

## 1. 快速启动（Docker Compose）

1. 克隆仓库并修改 `docker-compose.yml` 中的初始密钥与来源地址：
   - `FLUXVAULT_JWT_SECRET`：替换为至少 **32 位**随机字符串；
   - `FLUXVAULT_ADMIN_PASSWORD`：替换为 **12～72 位**管理员登录密码；
   - `FLUXVAULT_ALLOWED_ORIGIN`：改为你实际访问面板的完整地址（如 `https://vault.example.com` 或 `http://服务器IP:8080`，末尾不加 `/`）。
2. 启动容器：

```bash
docker compose up -d --build
```

3. 打开浏览器访问 `http://服务器IP:8080`（或你的反代域名），使用 `FLUXVAULT_ADMIN_USERNAME`（默认 `admin`）与 `FLUXVAULT_ADMIN_PASSWORD` 登录即可。

---

## 2. 环境变量完整说明

| 变量名 | 是否必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `FLUXVAULT_MODE` | 必填 | `sqlite` | 运行模式：`sqlite`（本地单文件持久化）或 `d1`（远程 Cloudflare D1） |
| `FLUXVAULT_JWT_SECRET` | 必填 | 无 | 登录 JWT 签名及存储凭据加密主密钥，**至少 32 字节** |
| `FLUXVAULT_ADMIN_USERNAME` | 必填 | `admin` | 首次初始化时的管理员用户名（1～120 字符） |
| `FLUXVAULT_ADMIN_PASSWORD` | 初始化必填 | 无 | 首次初始化管理员密码（**12～72 字节**） |
| `FLUXVAULT_ALLOWED_ORIGIN` | 必填 | `http://localhost:8080` | 浏览器打开面板的完整来源（带 `http://` 或 `https://`，末尾不加 `/`） |
| `FLUXVAULT_UPLOAD_MIB` | 可选 | `20` | 单文件上传大小上限（MiB，设为 **`0` 表示不限制**；Cloud Telegram 建议 `20`，S3/WebDAV/自托管 Bot API 可设更大） |
| `FLUXVAULT_SQLITE_PATH` | `sqlite` 模式 | `/data/fluxvault.db` | 容器内 SQLite 数据库路径，配合 `./data:/data` 卷持久化 |
| `FLUXVAULT_NODE_KEY` | 可选 | 空 | 节点配对校验 Key |
| `FLUXVAULT_D1_ACCOUNT_ID` | `d1` 模式必填 | 空 | Cloudflare Account ID |
| `FLUXVAULT_D1_DATABASE_ID` | `d1` 模式必填 | 空 | Cloudflare D1 Database ID |
| `CLOUDFLARE_API_TOKEN` | `d1` 模式必填 | 空 | 具备 D1 读写权限的 Cloudflare API Token |
| 自定义 Secret（如 `TG_ARCHIVE`） | 可选 | 无 | 若不在网页后台直接填写凭据，可通过环境变量注入一行 JSON，再在面板填写同名 **Secret 引用** |

---

## 3. 添加存储实例

登录面板后进入 **「API 节点 → 管理存储实例 → 添加实例」**，直接填写对应存储源的凭据（将用 `FLUXVAULT_JWT_SECRET` 加密存入数据库）即可，支持 **Telegram**、**S3 / Cloudflare R2**、**GitHub Releases**、**Discord**、**HuggingFace Datasets**、**WebDAV**。各后端的字段说明与 JSON 格式见 [Cloudflare 部署文档 · 添加各类存储实例](cloudflare-deployment.md#5-如何添加各类存储实例网页直填或-secret-引用)。
