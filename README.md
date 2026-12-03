# Shiplet — Self-Hosted PaaS

Shiplet is an open-source, self-hosted Platform-as-a-Service for deploying applications and databases on your own Linux servers.

| Workspace                           | Stack                                                                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`client/`](./client) — Frontend    | Bun, [Rsbuild](https://rsbuild.dev), [TanStack Router & Query](https://tanstack.com), React, Tailwind CSS, [Better Auth](https://www.better-auth.com) |
| [`server/`](./server) — Backend API | [Bun](https://bun.sh), [Elysia](https://elysiajs.com), [Drizzle ORM](https://orm.drizzle.team), PostgreSQL, Better Auth                               |

## Key Features

- **Dashboard**: Platform KPIs, 14-day deployment volume chart, live server fleet resource utilization (CPU, RAM, Disk), recent builds, and activity stream.
- **Projects & Shared Environment**: Organize workloads by project with inherited project-level environment variables.
- **Applications**:
    - **Sources**: GitHub App, custom Git repository, or OCI Docker Registry image.
    - **Build Packs**: Nixpacks, Dockerfile, Static Site (Nginx), and Cloud Native Buildpacks.
    - **Environment Editor**: Dual-mode Key/Value table (with secret masking) and raw `.env` bulk editor.
    - **Domains & Routing**: Traefik reverse proxy rules, Let's Encrypt HTTPS certificates, and 1-click `.sslip.io` domain generator.
    - **Live Build & Runtime Logs**: Terminal console with level filtering, search, copy, and auto-follow.
    - **Resources & Scaling**: CPU/Memory limits, horizontal replica scaling, health check path, and host port bindings.
- **Managed Databases**: PostgreSQL, MySQL, MariaDB, MongoDB, and Redis with internal/external connection URIs, external port exposure toggle, and automated S3/R2 backup schedules + manual snapshots.
- **Multi-Server Management**: Connect remote VPS nodes over SSH, run Docker/Swarm/Traefik diagnostics, and inspect historical CPU & RAM telemetry.
- **One-Click Templates**: 16 curated open-source templates (Ghost, WordPress, Strapi, Plausible, Umami, n8n, Gitea, Uptime Kuma, Grafana, MinIO, Nextcloud, PocketBase, Supabase, Open WebUI, Ollama, Metabase).
- **Platform Settings**: Profile, Security, Git Providers, SSH Keys, Container Registries, S3 Backup Destinations, Notification Webhooks, and Demo Sandbox Reset.
- **Command Palette (`⌘K` / `Ctrl+K`)**: Instant search across services, projects, servers, and pages.

## Getting Started

### Prerequisites

- [Bun](https://bun.sh)
- [Docker](https://www.docker.com) (for the local PostgreSQL instance)

### 1. Start PostgreSQL

The repo ships a `docker-compose.yml` with a preconfigured Postgres instance:

```bash
docker compose up -d
```

### 2. Start the backend

1. Create `.env.local` and configure your environment variables:
    ```bash
    cd server
    ```
2. Install dependencies:
    ```bash
    bun install --frozen-lockfile
    ```
3. Apply database migrations:
    ```bash
    bun run db:migrate
    ```
4. Start the development server:
    ```bash
    bun run dev
    ```

- API server: `http://localhost:4000`
- OpenAPI documentation: `http://localhost:4000/openapi`

### 3. Start the frontend

```bash
cd client
bun install --frozen-lockfile
bun run dev
```

The app is served at `http://localhost:3000`, which proxies `/api`, `/openapi` and `/public` to the backend.

### Demo Credentials (Mock Mode)

By default, the client runs with an in-memory + `localStorage` mock REST adapter and `better-auth` emulator so all flows work without a backend server:

- **Email**: `admin@shiplet.dev`
- **Password**: `Password123`
- **Verification OTP**: `123456`

To connect to a live backend server, remove `adapter: mockAdapter` from `client/src/lib/api/client.ts`.

## Integrations

All secrets (registry passwords, GitHub App private keys, client secrets, webhook secrets, and GitLab OAuth secrets/tokens) are encrypted at rest with AES-256-GCM using `ENCRYPTION_KEY` and are never returned in API responses.

### 1. GitHub App (Manifest Flow)

- In the Shiplet UI (**Settings → Git Providers → Connect GitHub**), enter a connection name and optional GitHub Organization slug.
- Shiplet generates a GitHub App manifest and submits it to GitHub:
    - Callback URL: `<public-url>/api/github/callback`
    - Setup URL: `<public-url>/api/github/setup`
    - Webhook URL: `<public-url>/api/github/webhook` (automatically omitted when the public URL is a local address)
- After registering and installing the GitHub App on your repositories, Shiplet stores the installation ID and uses RS256 App JWTs to mint short-lived installation access tokens.

### 2. GitLab OAuth Application

- In your GitLab instance (**User Settings → Applications** or **Group Settings → Applications**), create an OAuth application with:
    - **Redirect URI**: `<public-url>/api/gitlab/callback`
    - **Confidential**: Checked
    - **Scopes**: `api`, `read_user`, `read_repository`
- In Shiplet (**Settings → Git Providers → Connect GitLab**), paste the **Application ID** and **Secret** (and optional **Internal URL** if GitLab is reachable over a private network) and click **Save & Authorize**.
- Shiplet automatically refreshes expired access tokens using the stored refresh token.

### 3. Container Registries (Docker / OCI)

- In Shiplet (**Settings → Registries → Add Registry**), select **Docker Hub**, **GHCR**, **GitLab Container Registry**, or **Custom OCI Registry**.
- Use **Test Connection** to verify credentials via the Docker Registry HTTP API v2 authentication handshake (`GET /v2/` + Bearer token or Basic auth challenge) before or after saving.

## Testing & Typechecking

```bash
# client
cd client
bunx tsc --noEmit

# server (requires a shiplet_test PostgreSQL database configured in .env.test.local)
cd server
bun run typecheck
bun test
```

## Deployment (Cloudflare Tunnel)

The included `cloudflared.yml` and `setup-tunnel.ps1` route a public hostname to the local services:

- `shiplet.mdpahlovi.com` → `http://localhost:3000` (client and API; `/api`, `/openapi` and `/public` are reverse-proxied to the backend on port 4000)
