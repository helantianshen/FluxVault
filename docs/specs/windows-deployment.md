# Windows Server 部署

从 [GitHub Releases](https://github.com/helantianshen/FluxVault/releases) 下载 `fluxvault-windows-amd64.zip` 并解压。包内有 Windows x64 API 程序、完整 Web 面板、SQLite 和 D1 配置示例以及 D1 迁移。SQLite 步骤适用于包含 `config.sqlite.example.yaml` 的发行包。

## API

使用 SQLite 时，在解压目录打开 PowerShell，复制配置后填写下表各项。Go API 首次启动自动建库和迁移。API 进程需要数据库目录的读写权限。

| 配置项 | 填写内容 |
| --- | --- |
| `sqlite.path` | 数据库绝对路径，如 `C:/FluxVault/data/fluxvault.db` |
| `admin_username`、`admin_password` | 初始管理员账号和密码。密码为 12 至 72 字节 |
| `jwt_secret` | 至少 32 字节的随机密钥，重启时继续使用 |
| `allowed_origin` | 浏览器实际打开面板的来源，如 `https://panel.example.com` |
| `max_upload_mib` | 单文件上限，默认 8 MiB。同步设置网关请求限制和传输超时 |

使用 Telegram 时，在启动 EXE 的 PowerShell 或 Windows 服务的环境中设置 `TG_ARCHIVE`，将示例 Token 和 Chat ID 替换成实际值。使用自托管 Bot API 时再加 `api_url` 和 `files_root`。 [Telegram 大文件配置](provider-sdks.md#telegram-大文件)

```powershell
Copy-Item config.sqlite.example.yaml config.sqlite.local.yaml
notepad config.sqlite.local.yaml
$env:TG_ARCHIVE = '{"bot_token":"123456789:REPLACE_WITH_BOT_TOKEN","chat_id":"-1001234567890"}'
.\fluxvault-api.exe -config config.sqlite.local.yaml -check-config
.\fluxvault-api.exe -config config.sqlite.local.yaml
```

本机网关可以保留 EXE 的默认回环监听地址，按下表对外转发。HTTPS 面板使用 HTTPS API。EXE 是前台程序，可通过 Windows 任务计划设置开机启动。

| API | 网关转发路径 | 回源 |
| --- | --- | --- |
| 管理 API | `/healthz`、`/admin/v1/` | `http://127.0.0.1:18081` |
| 公开 API | `/healthz`、`/api/v1/`、`/s/`、`/p/`、`/i/` | `http://127.0.0.1:18080` |

使用 Cloudflare D1 时，改用 `config.d1.example.yaml`，填写 Account ID、Database ID 和读写 Token，并提前应用 `migrations` 目录中的 SQL。

## 面板

1. 在 IIS 或其他静态服务器上将站点根目录指向 ZIP 内的 `panel`。设置 `index.html` 为默认文档，并让非文件、非目录的客户端页面请求回退到 `index.html`。
2. 打开面板，点「设置 API 连接」，填写从浏览器可达的管理和公开地址，如 `https://admin.example.com` 和 `https://files.example.com`。地址只包含协议、主机和可选端口。
3. 用配置中的管理员账号登录。已设置 Telegram 凭据时，在「存储实例 → 添加实例」选择 Telegram，Secret 引用填 `TG_ARCHIVE`，上传并取回文件验证。
