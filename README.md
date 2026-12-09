# Postis

Postis is a standalone, self-hosted fork of Postiz for scheduling social posts, reviewing analytics, and collaborating with a team. It includes a public API, webhooks, an MCP server, and optional AI and media tools.

## Build and run with Docker

Use Docker with the Compose plugin. Set a stable `JWT_SECRET` in an untracked root `.env` or export one in your shell for a local trial.

```bash
git clone https://github.com/Planeshiffhter/postis.git
cd postis
export JWT_SECRET="$(openssl rand -hex 32)"
docker compose up --build -d
```

Open http://localhost:4007. Compose builds the production image from this checkout and starts PostgreSQL, Redis, and Temporal. The container applies the Prisma schema before starting the app. For a local-only stack that binds the application to loopback, use `docker compose -f docker-compose.local.yml up --build`.

When a published image is available, `POSTIS_PULL_POLICY=always docker compose up -d --no-build` uses `ghcr.io/planeshiffhter/postis:latest`. The `debug` Compose profile adds the optional Temporal UI, admin tools, and Spotlight.

### Configuration

For a deployment at a different origin, set `FRONTEND_URL` and `MAIN_URL` to the public HTTPS origin. Set `NEXT_PUBLIC_BACKEND_URL` to the public API base, including the `/api` proxy prefix when using the bundled Nginx configuration. Rebuild if you change settings passed as build arguments, such as the public API URL or storage provider. To change the published port, set `POSTIS_PORT`.

Set both `TERMS_URL` and `PRIVACY_URL` to show your deployment's policies on registration. Set `PLAUSIBLE_DOMAIN` only if you use Plausible for your deployment. Provider settings are documented in [the environment example](.env.example) and [the dependency audit](DEPENDENCY_AUDIT.md). Use your own credentials and register your deployment's callback URLs with the providers you enable.

### Run the workspace directly

Use Node.js 22.23.4 and pnpm 10.6.1. Copy `.env.example` to `.env` and set `JWT_SECRET`, `MAIN_URL=http://localhost:4200`, `FRONTEND_URL=http://localhost:4200`, and `NEXT_PUBLIC_BACKEND_URL=http://localhost:3000`. For the bundled development services set `DATABASE_URL=postgresql://postiz-local:postiz-local-pwd@localhost:5432/postiz-db-local`, `REDIS_URL=redis://localhost:6379`, and `TEMPORAL_ADDRESS=localhost:7233`. With `STORAGE_PROVIDER=local`, set `UPLOAD_DIRECTORY` to a writable directory and `NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY` to `/uploads`.

```bash
docker compose -f docker-compose.dev.yaml up -d postiz-postgres postiz-redis temporal
pnpm install --frozen-lockfile
pnpm prisma-db-push
pnpm run dev-backend
```

Run `pnpm run dev:orchestrator` in another terminal to start the Temporal worker. The frontend runs on port 4200 and the API on port 3000. Run `pnpm run build` to compile the frontend, backend, and orchestrator.

For a browser extension build that accepts messages from a deployed Postis site, set `FRONTEND_URL` to that site's origin before running `pnpm run build:extension`. The GitHub Actions extension builds use the repository's `FRONTEND_URL` variable.

## Public API

Use an API key from **Settings → Agents / Dev**. Send it in the `Authorization` header and call `/public/v1` on your configured API base URL.

```bash
curl -H "Authorization: $POSTIS_API_KEY" \
  http://localhost:4007/api/public/v1/integrations
```

See the [SDK example](apps/sdk/README.md) and the [public API controller](apps/backend/src/public-api/routes/v1/public.integrations.controller.ts) for the available endpoints.

### OAuth and MCP

Create your own OAuth app under **Settings → Agents / Dev → Developers**, then register the redirect URI used by your client. Copy your instance's MCP endpoint from **Settings → Agents / Dev**. The page generates configuration for OAuth and API-key clients using the current deployment's URL.

### CLI

If you use the upstream Postiz CLI or an upstream agent connector, select its self-hosted configuration and point it at your Postis instance. Use an API key from that instance. The Public API also works directly with curl or the [Node SDK](apps/sdk/README.md).

## Contributing

See [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md). Postis is distributed under the [AGPL-3.0 license](LICENSE).
