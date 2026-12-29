# Production environment

`backend/src/config/env.js` defines and validates every backend variable. This page explains which ones production needs. The templates are `backend/.env.production.example` for a hosting platform and `.env.production.example` for the single host.

## Required

| Variable | API | Worker | Migrate | Notes |
| --- | :-: | :-: | :-: | --- |
| `NODE_ENV` | ✓ | ✓ | | `production`. The images set it. |
| `FRONTEND_URL` | ✓ | ✓ | | Origin for CORS. Must be https |
| `DATABASE_URL` | ✓ | ✓ | ✓ | **Secret.** Restricted user, `sslmode=verify-full` |
| `MIGRATION_DATABASE_URL` | | | ✓ | **Secret.** Owner. Never give it to the API or the worker |
| `REDIS_URL` | ✓ | ✓ | | **Secret.** `rediss://` |
| `JWT_SECRET` | ✓ | ✓ | | **Secret.** At least 32 characters |
| `ENCRYPTION_KEYS` | ✓ | ✓ | | **Secret.** `version:key`, the same in both |
| `METRICS_TOKEN` | ✓ | ✓ | | **Secret.** Required once metrics are reachable, and for the check after a deployment |
| `METRICS_HOST` | ✓ | ✓ | | `0.0.0.0` for a private network, otherwise leave it out |
| `TRUST_PROXY_HOPS` | ✓ | | | [Measure it](DEPLOYMENT.md#measuring-trust_proxy_hops) |

The frontend has three variables: `NEXT_PUBLIC_API_URL` (required), `NEXT_PUBLIC_SITE_URL` (the website's address, for search engines) and `NEXT_PUBLIC_CONTACT_EMAIL` (without it there is no contact page). They are **public** and fixed during the build. Database and Redis credentials never belong in the frontend.

`https`, `rediss://` and `verify-full` are enforced for every host except this machine, names without a dot, and names ending in `.internal`, which only exist in private networks.

## Optional

| Variable | Default | Change it when |
| --- | --- | --- |
| `PORT` | 4000 | Render sets it |
| `LOG_LEVEL` | `info` | |
| `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS` | 300 in 60 s | Many users share an address |
| `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MS` | 20 in 15 min | |
| `AUTH_ACCOUNT_RATE_LIMIT_MAX` | 30 failed logins per account in the same window | |
| `DATABASE_POOL_MAX` | 10 connections per process | The database allows fewer, or requests wait for connections |
| `EXECUTION_RATE_LIMIT_MAX`, `WEBHOOK_RATE_LIMIT_MAX` | 60 and 300 per minute | |
| `RATE_LIMIT_STORE` | Redis if there is one | `memory` accepts limits per process |
| `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS` | 900, 30 | |
| `BCRYPT_COST` | 12 | Not below 12 in production |
| `QUEUE_PREFIX` | `relayops-queue` | Environments share one Redis |
| `JOB_MAX_ATTEMPTS`, `JOB_BACKOFF_MS`, `JOB_RETENTION_DAYS` | 5, 5000, 30 | |
| `JOB_PUBLISH_INTERVAL_MS` | 1000 | |
| `WORKER_*_CONCURRENCY` | 10, schedules 5 | |
| `WORKER_SHUTDOWN_TIMEOUT_MS` | 45000 | The platform must wait longer |
| `SHUTDOWN_TIMEOUT_MS` | 10000 | |
| `METRICS_ENABLED`, `API_METRICS_PORT`, `WORKER_METRICS_PORT` | `true`, 9464, 9465 | The worker's container health check needs its port |
| `APP_VERSION` | Set in the image | Never by hand |

## Secrets

| Where | What |
| --- | --- |
| Render | Everything the API needs. The worker refers to the API's values. |
| Jenkins | What a release needs: [credentials](CI_CD.md#credentials) |
| Your password manager | `ENCRYPTION_KEYS` and the owner's database URL |

Use different values for every environment.

| Secret | Changing it |
| --- | --- |
| `JWT_SECRET` | Restart the API. Access tokens become invalid, and the frontend gets new ones with the refresh cookie |
| `ENCRYPTION_KEYS` | Put the new key first and keep the old one: [SECURITY.md](SECURITY.md) |
| Password in `DATABASE_URL` | Run `migrate` with the new URL, then restart both processes at once: the old password stops working immediately |
| `METRICS_TOKEN` | Change it in Render, Jenkins and Prometheus together |

## Protection in production

- **HTTPS:** Render, Vercel and Caddy redirect http. The API sends HSTS, and so does Caddy for the frontend.
- **Metrics** have their own port, which is not public, and need the token. `/metrics` on the public address answers 404.
- **`GET /health/details`** is public but needs the token, and does not exist without one. It shows the version, dependency state, worker counts and the caller's address.
- **Database and Redis:** restrict access by IP address where the plan allows it. The single host publishes neither.
- **Errors** return a code and a request ID, never a stack trace. Logs leave out bodies, headers, query strings and webhook tokens.
