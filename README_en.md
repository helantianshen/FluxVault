# FluxVault

[简体中文](README.md) · English

FluxVault hosts files on Telegram, GitHub Releases, and S3-compatible storage. It includes a React console and two backend implementations, a native Go server and a TypeScript Worker. Both expose the same OpenAPI contracts. Cloudflare D1 stores metadata in persistent mode.

## Linux self-hosting

The installer supports Linux amd64 and arm64 with systemd. It checks the environment and uses apt, dnf, or yum to install Python 3.6+ or Nginx if missing. If you are installing the API, prepare a Cloudflare D1 database with its migrations applied and an API token. For HTTPS, prepare a domain and certificate. [D1 setup and migrations](docs/specs/d1.md)

Download directly from GitHub and run:

```bash
curl -fsSL https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

Or download and run through the accelerator:

```bash
curl -fsSL https://gh-proxy.com/https://raw.githubusercontent.com/helantianshen/FluxVault/main/fluxvault.sh -o fluxvault.sh && sudo bash fluxvault.sh
```

You can omit `sudo` when already running as root. Choose the panel, the API, or both, then select a release download source. For a split deployment, run the same script on each server and choose its component. To build and install from a source checkout, run `bash scripts/deploy/install.sh`.

Enter a public-facing port (8080 by default), then open `http://SERVER_IP:8080`. The panel and API share the port when installed together. You can point a DNS A record at the server later and use the same port. Configure the domain and certificate from the settings menu when enabling HTTPS. For split deployments, enter the remote API address in the panel and set the API's `allowed_origin` to the panel's browser address.

After installation, run `sudo fluxvault` from any directory, or simply `fluxvault` as root. The menu shows the installed versions, statuses, and addresses. Use it to update, start, stop, restart, configure, view logs, or uninstall. The settings menu lets you switch between direct, accelerated, and custom release downloads.

### Command reference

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
| `fluxvault logs api [-f]` / `fluxvault logs panel [-f]` | View API or panel logs, optionally following them |
| `fluxvault config api` / `fluxvault config providers` | Edit and apply API configuration or storage credentials |
| `fluxvault telegram [--ref NAME]` | Set the bot token and chat ID interactively. The default reference is `TG_ARCHIVE`. |
| `fluxvault panel [--admin URL] [--public URL]` | Set the panel's default Admin and Public API addresses |
| `fluxvault site panel URL [--cert CERT --key KEY]` | Change the panel URL and certificate |
| `fluxvault site api ADMIN_URL --public PUBLIC_URL [--cert CERT --key KEY] [--public-cert CERT --public-key KEY]` | Change the API addresses and certificates |
| `fluxvault source` | Choose a release download source interactively |
| `fluxvault source direct` / `fluxvault source fast` / `fluxvault source custom HTTPS_PREFIX` | Set direct, default accelerated, or custom accelerated downloads |
| `fluxvault update [api, panel, or all] [--tag vX.Y.Z]` | Update one component or all components installed on this server |
| `fluxvault uninstall [api, panel, or all]` | Confirm and remove the selected components while keeping configuration, D1 data, and remote files |

</details>

A custom acceleration prefix must use HTTPS and end with `/`. Release downloads are checked against their SHA-256 digest. When creating a Telegram storage instance in the web console, use the secret reference configured on the server.

In the file details, copy an image share link to open a standalone preview page with an original download link. Use the image preview URL for Markdown embeds.

## Windows Server

Download `fluxvault-windows-amd64.zip` from [GitHub Releases](https://github.com/helantianshen/FluxVault/releases). It includes both `fluxvault-api.exe` and the complete static web panel in `panel`. You can run the API and host the panel with IIS or another web server on the same machine. [Windows deployment instructions (Chinese)](docs/specs/windows-deployment.md)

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
