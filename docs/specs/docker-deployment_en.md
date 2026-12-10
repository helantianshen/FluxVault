# Docker Deployment

FluxVault provides a single-container deployment bundling `fluxvault-api` (Go backend) and the React console served by Nginx on port `8080`, with SQLite persisted under `/data`.

---

## 1. Quick Start (Docker Compose)

1. Edit `docker-compose.yml` and set your secrets and origin:
   - `FLUXVAULT_JWT_SECRET`: at least **32 random characters**;
   - `FLUXVAULT_ADMIN_PASSWORD`: **12–72 bytes** administrator password;
   - `FLUXVAULT_ALLOWED_ORIGIN`: full origin used to access the console (e.g. `https://vault.example.com` or `http://SERVER_IP:8080`, no trailing `/`).
2. Start the container:

```bash
docker compose up -d --build
```

3. Open `http://SERVER_IP:8080` in your browser and sign in with `FLUXVAULT_ADMIN_USERNAME` (default `admin`) and `FLUXVAULT_ADMIN_PASSWORD`.

---

## 2. Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `FLUXVAULT_MODE` | Yes | `sqlite` | Runtime mode: `sqlite` or `d1` |
| `FLUXVAULT_JWT_SECRET` | Yes | — | JWT signing & credential encryption key (**>= 32 bytes**) |
| `FLUXVAULT_ADMIN_USERNAME` | Yes | `admin` | Bootstrap administrator username (1–120 chars) |
| `FLUXVAULT_ADMIN_PASSWORD` | Bootstrap | — | Bootstrap administrator password (**12–72 bytes**) |
| `FLUXVAULT_ALLOWED_ORIGIN` | Yes | `http://localhost:8080` | Exact browser origin (`http://` or `https://`, no trailing `/`) |
| `FLUXVAULT_UPLOAD_MIB` | Optional | `20` | Direct upload limit in MiB (**`0`** for unlimited direct attempts with chunk fallback on error) |
| `FLUXVAULT_SQLITE_PATH` | `sqlite` | `/data/fluxvault.db` | SQLite database path inside container |
| `FLUXVAULT_NODE_KEY` | Optional | — | Node pairing key |
| `FLUXVAULT_D1_ACCOUNT_ID` | `d1` | — | Cloudflare Account ID |
| `FLUXVAULT_D1_DATABASE_ID` | `d1` | — | Cloudflare D1 Database ID |
| `CLOUDFLARE_API_TOKEN` | `d1` | — | Cloudflare API token with D1 read/write permissions |
| Custom Secret (e.g. `TG_ARCHIVE`) | Optional | — | Single-line JSON credentials if referencing environment Secrets instead of entering credentials in the console |

---

## 3. Adding Storage Instances

Sign in and open **API Nodes -> Manage Storage Instances -> Add Instance**. You can enter credentials directly in the UI (encrypted with `FLUXVAULT_JWT_SECRET`) for **Telegram**, **S3 / Cloudflare R2**, **GitHub Releases**, **Discord**, **HuggingFace Datasets**, and **WebDAV**. See [Cloudflare Deployment · Adding Storage Instances](cloudflare-deployment_en.md#4-sign-in-and-add-storage-instances) for exact JSON schemas.
