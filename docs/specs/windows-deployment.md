# Windows Server 部署

从 GitHub Releases 下载 `fluxvault-windows-amd64.zip` 并解压。包内有 Windows x64 API 程序、完整 Web 面板、D1 迁移和配置示例。

## API

将 `config.d1.example.yaml` 复制为 `config.d1.local.yaml`。填写 Cloudflare D1 的 Account ID、Database ID、读写 Token、JWT 密钥和首次初始化管理员密码，并提前应用 `migrations` 目录中的 SQL。把 `allowed_origin` 设为浏览器访问面板的地址，例如 `https://panel.example.com`。若让网关在本机代理 API，保持两个回环监听端口。

```powershell
Copy-Item config.d1.example.yaml config.d1.local.yaml
notepad config.d1.local.yaml
.\fluxvault-api.exe -config config.d1.local.yaml -check-config
.\fluxvault-api.exe -config config.d1.local.yaml
```

将管理 API 的对外入口转发到 `127.0.0.1:18081`，公开 API 转发到 `127.0.0.1:18080`。公开网关需转发 `/api/v1/`、`/s/`、`/p/` 和 `/i/`。HTTPS 面板应使用浏览器可访问的 HTTPS API。EXE 是前台程序，需按服务器环境设置开机启动。

## 面板

在 IIS 或其他静态服务器上将站点根目录指向 ZIP 内的 `panel`。设置 `index.html` 为默认文档，并让客户端页面路径回退到 `index.html`，例如在 IIS 安装 URL Rewrite 后给非文件、非目录请求配置回退规则。首次打开面板时填写管理 API 和公开 API 的对外地址。

API 和面板可以在同一台 Windows 服务器上运行。Windows 包使用手动部署和升级流程。
