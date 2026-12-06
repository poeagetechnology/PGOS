# Deployment guide

> The Docker files in this repository have **not been run** in the development environment (Docker was not installed). The API and web app were verified directly with Node and PostgreSQL; build the images once and check `docker compose logs` before relying on them.

## 1. Docker Compose (single VPS)

```bash
cp .env.example .env
# edit .env: POSTGRES_PASSWORD, JWT_ACCESS_SECRET (openssl rand -base64 48), CORS_ORIGINS
docker compose up -d --build
```

The `api` container applies pending migrations on start (`prisma migrate deploy`). Seed the roles, companies and first Super Admin once:

```bash
docker compose run --rm \
  -e SEED_ADMIN_EMAIL=owner@yourdomain.com \
  -e SEED_ADMIN_PASSWORD='a-strong-Password-123' \
  api npx tsx scripts/seed.ts
```

Seeding is idempotent and re-syncs role permissions from code, so it is safe to run after upgrades. It creates only roles, the five companies and the first Super Admin; no sample data. Sign in, then change the password.

The web container listens on `WEB_PORT` (default 8080) and proxies `/api` to the API, so the browser sees one origin.

## 2. HTTPS

Terminate TLS in front of the `web` container (Caddy, Nginx + Certbot, or your cloud load balancer) and forward to port 8080. Then set in `.env`:

```
CORS_ORIGINS=https://crm.yourdomain.com
COOKIE_SECURE=true
```

The frontend currently calls the API on the same origin (`/api`), which is what the bundled Nginx provides. Hosting the frontend on a different domain (for example Vercel) would additionally need a configurable API base URL in `frontend/src/lib/api.ts`, `COOKIE_SAMESITE=none`, and `CORS_ORIGINS` limited to the exact frontend origin; that is not implemented yet.

Public enquiry endpoints (`/api/public/*`) intentionally accept requests from any origin so company websites can post forms. Everything else is limited to `CORS_ORIGINS`.

## 3. Environment variables (API)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | ≥ 32 chars; the API refuses to start without it |
| `ACCESS_TOKEN_TTL_MINUTES` / `REFRESH_TOKEN_TTL_DAYS` | Session lengths (15 / 7) |
| `CORS_ORIGINS` | Comma separated allowed origins |
| `COOKIE_SAMESITE` / `COOKIE_SECURE` | Refresh-cookie attributes |
| `PUBLIC_API_URL` | Public base URL of the API (e.g. `https://crm.yourdomain.com`), used to show full webhook URLs for lead platforms |
| `DISABLE_REMINDERS` | `true` turns off the in-process reminder scheduler (calendar, follow-up and overdue-invoice reminders) |
| `ENABLE_API_DOCS` | `true` exposes Swagger at `/api/docs` in production (off by default) |

Secrets are only ever read from the environment on the server; nothing sensitive is bundled into the frontend.

## 4. Backups and recovery

Backup (daily via cron is a good default):

```bash
docker compose exec -T db pg_dump -U poeage -Fc poeage > backup-$(date +%F).dump
```

Keep copies off the server and test a restore regularly:

```bash
docker compose stop api web
docker compose exec -T db dropdb -U poeage poeage
docker compose exec -T db createdb -U poeage poeage
docker compose exec -T db pg_restore -U poeage -d poeage --no-owner < backup-YYYY-MM-DD.dump
docker compose up -d
```

Back up `.env` separately in a password manager. Losing `JWT_ACCESS_SECRET` only logs everyone out; losing `POSTGRES_PASSWORD` locks you out of a fresh container until it is reset.

## 5. Upgrades

```bash
git pull && docker compose up -d --build   # migrations run automatically
```

Take a backup first. Prisma migrations are forward-only; to roll back, restore the backup taken before the upgrade.

## 6. Local development database

`npm run db:dev` (in `backend/`) starts a bundled PostgreSQL under `~/.poeage/pgdata` on port 5433. It is for development only.

## 7. Reminders and webhooks

- Reminders (calendar events, follow-ups, overdue invoices) run inside the API process once a minute. Run **one** API instance, or disable them with `DISABLE_REMINDERS=true` on all but one.
- Webhook endpoints live at `/api/hooks/<secret>`. They are public by design (the secret identifies the connection), rate limited to 120 requests per minute per IP, and accept bodies up to 6 MB. Keep the Nginx `/api/` proxy so platforms can reach them over HTTPS.
