# FluxVault

<p align="left">
  <img src="apps/web/public/favicon.svg" alt="FluxVault Logo" width="64" height="64" />
</p>

[简体中文](README.md) · English

FluxVault hosts files on Telegram, S3-compatible storage (including Cloudflare R2), GitHub Releases, Discord, HuggingFace Datasets, and WebDAV. The React console connects to a native Go server or a TypeScript Worker (supporting single-domain unified Static Assets hosting, automatic D1 schema initialization, and automatic chunked uploads). The Go server supports SQLite and Cloudflare D1. The Worker uses D1 for persistent metadata. Source development defaults to mock mode.

## Deployment

| Deployment | Components | Metadata |
| --- | --- | --- |
| [Linux installer](#linux-installer) | Go API and web console, together or on separate servers | SQLite by default, or Cloudflare D1 |
| [Docker](#docker) | Single container with Go API + Nginx serving the React console | SQLite by default, or Cloudflare D1 |
| [Windows Server](#windows-server) | Go API executable and a static console served by IIS or another web server | SQLite or Cloudflare D1 |
| [Cloudflare](#cloudflare) | Single-domain Worker hosting both API and Static Assets (or split dual-domain + Pages) | Cloudflare D1 (auto-initialized on first request) |

The SQLite, upload-limit, and self-hosted Telegram Bot API instructions require a version that includes those features. The `v0.1.4` release still requires D1 for the persistent Go API and caps each file at 8 MiB.

### Linux installer

Separate ports are available from v0.1.6 or from a source checkout containing this feature. The console defaults to 8080 and the API defaults to 8081. Enter each port separately. Fresh installations use independent systemd services. Existing Nginx deployments keep their current endpoints on upgrade. An existing reverse proxy can provide a domain or HTTPS.

Supported on Linux amd64 and arm64 with systemd. The script checks the environment and installs Python 3.6+ through apt, dnf, or yum if needed. Choose either command. You can omit `sudo` in a root shell.

**Download directly from GitHub and run**

```bash
curl -fsSL https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

**Download through the accelerator and run**

```bash
curl -fsSL https://gh-proxy.com/https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

**Install the API and console on one server**

1. Choose the option to install both components, then choose a release download source. The installer verifies the SHA-256 digest of the package.
2. Enter the console and API ports separately. The defaults are `8080` and `8081`. Allow both TCP ports in your firewall or cloud security group where applicable. You can start with the server IP.
3. Choose SQLite to initialize `/var/lib/fluxvault/fluxvault.db` automatically. For D1, apply migrations first and enter the Account ID, Database ID, and a read/write API token. Upgrades keep the existing database. [D1 setup and migrations](docs/specs/d1.md)
4. Enter the per-file upload limit (8 MiB by default), initial administrator password (12 to 72 bytes), and username (default `admin`). Open `http://SERVER_IP:8080` with the port you selected and sign in. If the database already contains an administrator, use that account. The console pre-fills the API port on the same host.
5. Add a storage instance. For Telegram, configure the bot first, then upload and download a file from the console to check the connection. [Telegram storage](#telegram-storage)

**Install the console and API on separate servers**

1. Choose API only on the API server, then set its port, database, and administrator account. Choose console only on the console server and set its port.
2. Run `sudo fluxvault config api` on the API server and set `allowed_origin` to the exact browser origin of the console, for example `http://192.0.2.10:8080`.
3. Open the console and select the API connection settings on the sign-in screen. Enter the API server address for both Admin and Public, for example `http://192.0.2.20:8080`. Include the scheme and port and omit the `/admin/v1` and `/api/v1` paths. Save and sign in with the API server's account.

To use a domain, point DNS at the server. For HTTPS, configure the site address and certificate from the global settings menu. An HTTPS console should connect to an HTTPS API. To build from a source checkout, run `bash scripts/deploy/install.sh`. [Go API and gateway configuration](docs/specs/go-deployment.md)

### Docker

Run the Go API and React console in a single container on port `8080` with SQLite persisted under `./data`:

```bash
# Edit FLUXVAULT_JWT_SECRET, FLUXVAULT_ADMIN_PASSWORD, and FLUXVAULT_ALLOWED_ORIGIN in docker-compose.yml
docker compose up -d --build
```

See [Docker deployment & environment variables](docs/specs/docker-deployment_en.md) for all `FLUXVAULT_*` options.

### Windows Server

1. Download and extract `fluxvault-windows-amd64.zip` from [GitHub Releases](https://github.com/helantianshen/FluxVault/releases).
2. Copy `config.sqlite.example.yaml` to `config.sqlite.local.yaml`. Set the absolute database path, administrator password, JWT secret, and console `allowed_origin`. Run `.\fluxvault-api.exe -config config.sqlite.local.yaml`.
3. Serve the `panel` directory with IIS or another static web server. Expose the Admin and Public APIs through a gateway, then enter their addresses on the console sign-in screen. [Full Windows instructions (Chinese)](docs/specs/windows-deployment.md)

### Cloudflare

1. Create a D1 database and fill in the minimal `wrangler.production.local.jsonc` (`name`, `account_id`, and `d1_databases[0]`).
2. Build the React console, run `npm --prefix apps/worker-ts run prepare:assets`, and run `wrangler deploy`.
3. Bind **1 custom domain** in the Worker dashboard and set `RUNTIME_MODE=d1`, `ADMIN_USERNAME`, `JWT_SECRET`, and `ADMIN_PASSWORD` in Variables and Secrets. The D1 schema auto-initializes on first request; files within each provider's direct limit (up to 50 MiB on Worker) upload as a single object, and oversized or failed uploads prompt for a custom chunk size. [Full Cloudflare instructions](docs/specs/cloudflare-deployment_en.md)

## Supported Storage Providers

Sign in to the console and open **API Nodes -> Manage Storage Instances -> Add Instance** to save encrypted credentials directly (or reference an environment Secret):

| Provider | Required Fields | Worker Direct Limit | Oversized / Fallback |
| --- | --- | --- | --- |
| **Telegram** | `bot_token`, `chat_id` (Go also supports self-hosted Bot API) | `20 MiB` (single object, no chunks) | Prompts for custom chunk size & streams on download |
| **S3-compatible / Cloudflare R2** | `endpoint`, `region`, `bucket`, `access_key`, `secret_key`, optional `prefix` | `50 MiB` | Prompts for custom chunk size & streams on download |
| **GitHub Releases** | `owner`, `repo`, `release_id`, `token` | `50 MiB` | Prompts for custom chunk size & streams on download |
| **Discord** | `webhook_url` or `bot_token` + `channel_id` | `24 MiB` | Refreshes CDN attachment URL on download; supports custom chunks |
| **HuggingFace Datasets** | `repo` (`owner/repo`), `token`, optional `prefix` | `35 MiB` | Supports regular & LFS commits; supports custom chunks |
| **WebDAV** | `base_url`, `username`+`password` or `bearer_token`, optional `root_path` | `50 MiB` | Auto-creates folders via `MKCOL`; supports custom chunks |

## Telegram storage

| Upload route | Requirements | Per-file limit |
| --- | --- | --- |
| Cloud Bot API | Bot token and the channel or group chat ID | Up to 20 MiB on the Go API; on the Worker, direct single-file upload up to 20 MiB (no chunks), and customizable chunked upload + streaming download beyond that (no total size cap) |
| Self-hosted Bot API with the Go API | Run the official `telegram-bot-api --local` service on the same server with your `api_id` and `api_hash` | Configurable up to 2000 MiB in FluxVault, subject to Telegram and network limits |

### Cloud Bot API

1. Create a bot or use an existing one. Add it to the target channel or group, give it permission to send files, and get the bot token and numeric chat ID.
2. On Linux, run `sudo fluxvault telegram`, enter the token and chat ID, and choose the cloud Bot API. On Windows, set `TG_ARCHIVE` in the API process environment. For the Worker, set a secret with the same name. The fields are `bot_token` and `chat_id`. [Credentials example](config/provider-secrets.example.json)
3. In the console, open storage instances and add a Telegram instance with the secret reference `TG_ARCHIVE`. Select the instance when uploading. To raise the default 8 MiB limit on a Linux Go API, use `sudo fluxvault upload-size 20`.

### Self-hosted Bot API for large files

1. Install the official Telegram Bot API server on the Go API host. Obtain `api_id` and `api_hash`, bind the service to loopback with `--local`, and set its file directory. Install the Bot API service separately, then use the FluxVault script to connect it. [Installation and startup example (Chinese)](docs/specs/provider-sdks.md#telegram-大文件)
2. When migrating an existing bot from the cloud API, follow Telegram's `logOut` procedure. On Linux, run `sudo fluxvault telegram` and choose the self-hosted option. Enter the Bot API address (for example `http://127.0.0.1:8081`) and the file directory. Keep the same bot, chat ID, and secret reference to reuse the existing instance. [Telegram migration procedure](https://core.telegram.org/bots/api#logout)
3. For example, run `sudo fluxvault upload-size 200` to set the Go API to 200 MiB. Upload a file through that instance and download the original to verify the setup. On Windows, set `max_upload_mib` and the gateway request limit manually. [Windows settings (Chinese)](docs/specs/windows-deployment.md)

## Global management commands

After installation, use `sudo fluxvault` from any directory, or `fluxvault` in a root shell. The menu supports updates, start and stop, restarts, settings, logs, and uninstalling. Change the per-file limit under Settings → Upload size. Under Settings → Download source, select direct, accelerated, or custom downloads. Custom prefixes use HTTPS and end with `/`.

Run `fluxvault --help` for the command list or `fluxvault <command> --help` for its options. The examples use a root shell. Add `sudo` for management operations from a regular account.

<details>
<summary>Show all management commands</summary>

| Command | Purpose |
| --- | --- |
| `fluxvault` | Open the interactive menu |
| `fluxvault --help` | List available commands |
| `fluxvault status` | Show component addresses, versions, and service status |
| `fluxvault start` / `fluxvault stop` / `fluxvault restart` | Start, stop, or restart the API |
| `fluxvault panel-start` / `fluxvault panel-stop` | Enable or disable the panel |
| `fluxvault reload` | Check and reload Nginx |
| `fluxvault port` | Change the public-facing port |
| `fluxvault upload-size [MiB]` | Set the per-file limit and apply it to the API |
| `fluxvault logs api [-f]` / `fluxvault logs panel [-f]` | View API or panel logs, optionally following them |
| `fluxvault config api` / `fluxvault config providers` | Edit and apply API configuration or storage credentials |
| `fluxvault admin` / `fluxvault admin --reset-password` | Show the bootstrap administrator username or reset its password |
| `fluxvault api-keys` | List key names, prefixes, scopes, and status. Full keys are shown when created or rotated |
| `fluxvault telegram [--ref NAME]` | Set the bot token, chat ID, and Bot API mode. The default reference is `TG_ARCHIVE`. |
| `fluxvault panel [--admin URL] [--public URL]` | Set the panel's default Admin and Public API addresses |
| `fluxvault site panel URL [--cert CERT --key KEY]` | Change the panel URL and certificate |
| `fluxvault site api ADMIN_URL --public PUBLIC_URL [--cert CERT --key KEY] [--public-cert CERT --public-key KEY]` | Change the API addresses and certificates |
| `fluxvault source` | Choose a release download source interactively |
| `fluxvault source direct` / `fluxvault source fast` / `fluxvault source custom HTTPS_PREFIX` | Set direct, default accelerated, or custom accelerated downloads |
| `fluxvault update [api, panel, or all] [--tag vX.Y.Z]` | Update one component or all components installed on this server |
| `fluxvault uninstall [api, panel, or all]` | Confirm and remove the selected components while keeping configuration, database, and remote files |

</details>

## Local development

Use Go 1.26 or later, Node.js 24, and npm:

```bash
npm ci
npm ci --prefix apps/web
npm ci --prefix apps/worker-ts
```

Start the Go backend from `apps/server-go`:

```bash
export FLUXVAULT_MOCK_ADMIN_PASSWORD='local-demo-password'
export FLUXVAULT_JWT_SECRET='local-demo-signing-secret-change-before-use-32'
go run ./cmd/server -config config.example.yaml
```

Start the console from the repository root with `npm --prefix apps/web run dev`. Open <http://127.0.0.1:5173> and sign in as `admin` using the demo password. The Admin API listens on port 18081 and the Public API on 18080. Mock data is discarded when the backend restarts.

To run the Worker locally, copy `apps/worker-ts/.dev.vars.example` to `apps/worker-ts/.dev.vars` and run `npm --prefix apps/worker-ts run dev`. The local Worker exposes both APIs on port 8787. Use the console's API connection settings to point both addresses to `http://127.0.0.1:8787`.

## Documentation

- [Project rules](AGENTS.md) and [code organization](docs/specs/code-organization.md)
- [Go deployment](docs/specs/go-deployment.md) and [Cloudflare deployment](docs/specs/cloudflare-deployment.md)
- [Storage adapters](docs/specs/provider-sdks.md) and [D1 configuration](docs/specs/d1.md)
- [OpenAPI contracts](contracts/) and [verification history](docs/specs/verification.md)
