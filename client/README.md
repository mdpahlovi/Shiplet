# Shiplet — Self-Hosted PaaS Frontend

Shiplet is an open-source, self-hosted Platform-as-a-Service (inspired by **Dokploy** and **Coolify**) for deploying applications, managed databases, and Docker Compose stacks on your own Linux servers.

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
- **Docker Compose Stacks**: Full `docker-compose.yml` editor with parsed service badges, domains, environment variables, and live logs.
- **Multi-Server Management**: Connect remote VPS nodes over SSH, run Docker/Swarm/Traefik diagnostics, and inspect historical CPU & RAM telemetry.
- **One-Click Templates**: 16 curated open-source templates (Ghost, WordPress, Strapi, Plausible, Umami, n8n, Gitea, Uptime Kuma, Grafana, MinIO, Nextcloud, PocketBase, Supabase, Open WebUI, Ollama, Metabase).
- **Platform Settings**: Profile, Security, Git Providers, SSH Keys, Container Registries, S3 Backup Destinations, Notification Webhooks, and Demo Sandbox Reset.
- **Command Palette (`⌘K` / `Ctrl+K`)**: Instant search across services, projects, servers, and pages.

## Getting Started

```bash
cd client
bun install
bun --bun run dev
```

### Demo Credentials (Mock Mode)

By default, the client runs with an in-memory + `localStorage` mock REST adapter and `better-auth` emulator so all flows work without a backend server:

- **Email**: `admin@shiplet.dev`
- **Password**: `Password123`
- **Verification OTP**: `123456`

To connect to a live backend server, set `PUBLIC_API_MOCK=false` and `PUBLIC_APP_SERVER=http://localhost:4000`.
