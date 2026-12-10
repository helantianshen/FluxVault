# Cloudflare Deployment

## New Environment Deployment (Single-Domain Unified)

FluxVault's Worker edition bundles the frontend static assets and automatic D1 schema initialization. You only need **1 Cloudflare account + 1 D1 database + 1 custom domain** (for example `vault.example.com`) to run both the console and API on the same origin:

- Single-origin hosting: console UI, Admin/Public APIs, and share links all share one domain.
- Automatic initialization: D1 tables are created automatically on the first request.
- Flexible credential management: storage instance credentials (Telegram / S3·R2 / GitHub / Discord / HuggingFace / WebDAV) can be saved encrypted in D1 via the console UI or referenced from Worker Secrets.
- Smart upload routing: Worker direct proxy upload defaults to `50 MiB` (configurable via `MAX_UPLOAD_MIB`; set `0` for unlimited). Files within each provider's direct limit (`20 MiB` Telegram, `24 MiB` Discord, `35 MiB` HuggingFace, `50 MiB` S3/R2/GitHub/WebDAV) upload as a single object; oversized or failed direct uploads prompt for a custom chunk size (default `5 MiB`) and stream on download.

---

### 1. Create a D1 Database and Get Your Account ID

1. Sign in to the Cloudflare Dashboard, open **Workers & Pages**, and copy your **Account ID** from the right sidebar.
2. Open **Storage & Databases -> D1 SQL Database -> Create**:
   - Enter a database name (e.g. `fluxvault-db`) and create it.
   - Open the created database and copy its **Database ID** (UUID).

### 2. Build Frontend Assets and Deploy the Worker

Install dependencies, build the frontend, prepare Worker static assets, and copy the minimal local config (never commit local configs with real IDs):

```bash
npm ci --prefix apps/web
npm --prefix apps/web run build
npm ci --prefix apps/worker-ts
npm --prefix apps/worker-ts run prepare:assets

cd apps/worker-ts
cp wrangler.production.jsonc wrangler.production.local.jsonc
npx wrangler login
```

Edit `apps/worker-ts/wrangler.production.local.jsonc` and fill in your `name`, `account_id`, and `d1_databases[0]` (`database_name` and `database_id`, keeping `binding: "DB"` and `migrations_dir` unchanged):

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "fluxvault",
  "main": "src/index.ts",
  "compatibility_date": "2026-10-12",
  "account_id": "<Your Cloudflare Account ID>",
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
      "database_id": "<Your D1 Database ID>",
      "migrations_dir": "../../database/migrations"
    }
  ]
}
```

Deploy the Worker:

```bash
npx wrangler deploy --config wrangler.production.local.jsonc
```

### 3. Bind Custom Domain & Configure Variables in Cloudflare Dashboard

Open **Workers & Pages -> your Worker -> Settings**:

1. **Domains & Routes -> Add Custom Domain**:
   - Bind your domain (e.g. `vault.example.com`). Single-domain mode serves the console, API, and share links from this domain.
   - *(Optional)* For strict Admin/Public host isolation, bind two separate domains and set `ADMIN_HOST`, `PUBLIC_HOST`, and `ALLOWED_ORIGIN` below.

2. **Variables and Secrets -> + Add**:

| Type | Name | Required | Value |
| --- | --- | --- | --- |
| Text | `RUNTIME_MODE` | Yes | `d1` |
| Text | `ADMIN_USERNAME` | Yes | Administrator username (1–120 chars, default `admin`) |
| Secret | `JWT_SECRET` | Yes | Random string of **at least 32 bytes** (used for JWT signing and credential encryption) |
| Secret | `ADMIN_PASSWORD` | Bootstrap (or `NODE_KEY`) | Administrator password (**12–72 bytes**) |
| Text | `MAX_UPLOAD_MIB` | Optional | Direct upload limit in MiB (default `50`; set **`0`** for unlimited direct attempts with chunk fallback on error) |
| Text | `ADMIN_HOST` | Dual-domain only | Admin API hostname (without `https://`) |
| Text | `PUBLIC_HOST` | Dual-domain only | Public API hostname (without `https://`, must differ from `ADMIN_HOST`) |
| Text | `ALLOWED_ORIGIN` | Cross-origin only | Exact console origin (`https://...`, no trailing `/`) |
| Secret | `NODE_KEY` | Optional | Node pairing key |
| Secret | Custom (e.g. `TG_ARCHIVE`) | Optional | Single-line JSON credentials if referencing Worker Secrets instead of entering credentials in the console |

### 4. Sign In and Add Storage Instances

1. Visit `https://vault.example.com/healthz` and confirm it returns `{"status":"ok","mode":"d1","backend":"worker-ts"}`.
2. Open `https://vault.example.com` and sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
3. Go to **API Nodes -> Manage Storage Instances -> Add Instance**. You can enter credentials directly in the form (encrypted in D1 with `JWT_SECRET`) or check **Reference local environment Secret** and enter the Secret name:

- **Telegram** (`20 MiB` direct, chunk fallback beyond): `{"bot_token":"...","chat_id":"-100..."}`
- **S3-compatible / Cloudflare R2** (`50 MiB` direct): `{"endpoint":"https://<account_id>.r2.cloudflarestorage.com","region":"auto","bucket":"my-bucket","access_key":"...","secret_key":"...","prefix":"fluxvault"}`
- **GitHub Releases** (`50 MiB` direct): `{"owner":"...","repo":"...","release_id":12345678,"token":"ghp_..."}`
- **Discord** (`24 MiB` direct): `{"webhook_url":"https://discord.com/api/webhooks/..."}` or `{"bot_token":"...","channel_id":"..."}`
- **HuggingFace Datasets** (`35 MiB` direct): `{"repo":"username/my-vault","token":"hf_...","prefix":"fluxvault"}`
- **WebDAV** (`50 MiB` direct): `{"base_url":"https://dav.example.com/dav","username":"...","password":"...","root_path":"fluxvault"}`

---

## FAQ

1. **503 `configuration_error` on `/healthz`?**
   Check that the `DB` D1 binding, `JWT_SECRET` (>= 32 bytes), and `ADMIN_PASSWORD` (12–72 bytes) are configured in Worker Settings.
2. **CORS or `403 Just a moment...` when using separate domains?**
   Ensure `ALLOWED_ORIGIN` matches the console URL exactly (`https://...`, no trailing `/`), and add a Cloudflare WAF Skip rule if Under Attack Mode or custom challenge rules intercept API/preflight requests.
3. **Why did `fluxvault node add` / `remove` on a proxied VPS panel not update immediately?**
   Cloudflare caches `.js` files by default. Add a Cache Rule to **Bypass cache** (edge and browser TTL) for `/fluxvault-config.js` and purge that URL once.
