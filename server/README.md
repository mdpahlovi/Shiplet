# Shiplet Server

Backend API for Shiplet, built with [Bun](https://bun.sh), [Elysia](https://elysiajs.com), [Drizzle ORM](https://orm.drizzle.team), and [Better Auth](https://www.better-auth.com).

## Getting Started

1. Copy `.env.example` to `.env.local` and configure your PostgreSQL connection and secrets:
   ```bash
   cp .env.example .env.local
   ```
2. Apply database migrations:
   ```bash
   bun run db:migrate
   ```
3. Start the development server:
   ```bash
   bun run dev
   ```
   - API server: `http://localhost:4000`
   - OpenAPI documentation: `http://localhost:4000/openapi`

## Integrations

All secrets (registry passwords, GitHub App private keys, client secrets, webhook secrets, and GitLab OAuth secrets/tokens) are encrypted at rest with AES-256-GCM using `ENCRYPTION_KEY` and are never returned in API responses.

### 1. GitHub App (Manifest Flow)
- In the Shiplet UI (**Settings → Git Providers → Connect GitHub**), enter a connection name and optional GitHub Organization slug.
- Shiplet generates a GitHub App manifest and submits it to GitHub:
  - Callback URL: `${BETTER_AUTH_URL}/api/github/callback`
  - Setup URL: `${BETTER_AUTH_URL}/api/github/setup`
  - Webhook URL: `${BETTER_AUTH_URL}/api/github/webhook` (automatically omitted when `BETTER_AUTH_URL` is a local address)
- After registering and installing the GitHub App on your repositories, Shiplet stores the installation ID and uses RS256 App JWTs to mint short-lived installation access tokens.

### 2. GitLab OAuth Application
- In your GitLab instance (**User Settings → Applications** or **Group Settings → Applications**), create an OAuth application with:
  - **Redirect URI**: `${BETTER_AUTH_URL}/api/gitlab/callback`
  - **Confidential**: Checked
  - **Scopes**: `api`, `read_user`, `read_repository`
- In Shiplet (**Settings → Git Providers → Connect GitLab**), paste the **Application ID** and **Secret** (and optional **Internal URL** if GitLab is reachable over a private network) and click **Save & Authorize**.
- Shiplet automatically refreshes expired access tokens using the stored refresh token.

### 3. Container Registries (Docker / OCI)
- In Shiplet (**Settings → Registries → Add Registry**), select **Docker Hub**, **GHCR**, **GitLab Container Registry**, or **Custom OCI Registry**.
- Use **Test Connection** to verify credentials via the Docker Registry HTTP API v2 authentication handshake (`GET /v2/` + Bearer token or Basic auth challenge) before or after saving.

## Testing & Typechecking

Run the test suite (requires a `shiplet_test` PostgreSQL database configured in `.env.test.local`):

```bash
bun run typecheck
bun test
```
