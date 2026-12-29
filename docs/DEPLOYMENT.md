# Deployment

Status: **deployment-ready, not deployed.** The images, the pipeline and both configurations exist and were tested locally. No account, repository or server has been set up yet.

| | Production | Demo or small installation |
| --- | --- | --- |
| Frontend | Vercel | Container |
| API | Render web service | Container |
| Worker | Render background worker | Container |
| PostgreSQL | Neon | Container |
| Redis | Upstash | Container |
| HTTPS | The platforms | Caddy |
| Defined in | `render.yaml`, `frontend/vercel.json`, `Jenkinsfile` | `docker-compose.production.yml` |
| Redundancy | Per platform and plan | None |

Both use the same backend images. Variables are explained in [PRODUCTION_ENVIRONMENT.md](PRODUCTION_ENVIRONMENT.md), the pipeline in [CI_CD.md](CI_CD.md).

## Images

`backend/Dockerfile` builds three images from the same sources:

| Target | Content | Command |
| --- | --- | --- |
| `api` | Production dependencies, source | `node src/server.js` |
| `worker` | The same layers as `api` | `node src/worker.js` |
| `migrate` | Also the Prisma CLI | `node scripts/setup-database.js` |

- Only `migrate` ever receives the credentials of the database owner.
- Processes run as the user `node`. Their files belong to root, so they cannot change their own code.
- `.dockerignore` lists what may enter an image instead of what may not, so a new secret file stays out by default.
- `APP_VERSION` is set during the build and shown in the logs and in `/health/details`.
- The container health check asks for **liveness**. It does not fail when PostgreSQL or Redis is away.

`frontend/Dockerfile` is for self-hosting only. `NEXT_PUBLIC_API_URL` is written into the browser code, so each address needs its own build.

## Startup checks

The API and the worker exit with a clear message instead of starting when:

- a variable is missing or invalid. The message names it but never shows its value
- in production, a database, Redis or frontend address outside a private network is not encrypted
- the database user could bypass row-level security
- the database lacks a migration that this version needs

A failed start keeps the previous version running on Render.

## Production: first setup

You need a Git repository with a remote, a domain, a container registry, and accounts at the four platforms. Costs are listed [below](#costs-and-free-tiers).

**Use one domain with two subdomains**, for example `app.example.com` and `api.example.com`. The refresh cookie is `SameSite=Strict`, so it is not sent between `*.vercel.app` and `*.onrender.com`, and users would be signed out on every page load.

1. **Neon.** Create a project with PostgreSQL 17. Copy the *direct* URL of the owner for `MIGRATION_DATABASE_URL`. Do **not** create the API's user in the console: such roles bypass row-level security, and the API refuses to start with them. The migration creates the user from the name and password in `DATABASE_URL`.
2. **Upstash.** Create a database in the same region, turn eviction **off**, and choose a fixed-price plan.
3. **Registry.** Push the first images, or let the pipeline do it. Add a read-only registry credential named `relayops-registry` in Render.
4. **Migrate**, before the first start:
   ```bash
   docker run --rm -e MIGRATION_DATABASE_URL -e DATABASE_URL <prefix>-migrate:<version>
   ```
5. **Render.** Replace the image addresses in `render.yaml` and choose the region closest to Neon. Create a Blueprint from it, enter the secrets, turn Auto Sync off, and add `api.example.com`.
6. **Vercel.** Create a project with the root directory `frontend`, set `NEXT_PUBLIC_API_URL=https://api.example.com/api/v1` for production, and add `app.example.com`. `frontend/vercel.json` turns off deployments by Git push, because they would skip the pipeline.
7. **Measure the proxies.** See the next section.
8. **Enable the pipeline.** Fill in `infrastructure/deploy/production.json`, set `enabled` to `true`, and add the credentials listed in [CI_CD.md](CI_CD.md#credentials).

### Measuring TRUST_PROXY_HOPS

Render does not document how many proxies stand in front of a service, so the value 1 in `render.yaml` is a starting point. Ask the API which address it sees:

```bash
curl -H "Authorization: Bearer $METRICS_TOKEN" https://api.example.com/health/details
```

`clientAddress` must be your own public address. If it belongs to a proxy, raise the number: all users would share one rate limit. Then send `-H "X-Forwarded-For: 203.0.113.7"` as well. If that address comes back, the number is too high and anyone can avoid the limits. The second case also fails the check after every deployment.

## Releases

Merging to `main` does everything: [CI_CD.md](CI_CD.md#release). To check a running deployment at any time:

```bash
METRICS_TOKEN=… node scripts/deploy/cli.js verify production --with-frontend
```

It checks liveness, readiness, the version, Redis, a worker for every queue, metrics, the CORS setting, and that metrics and details are not public.

## Demo on one host

Needs a machine with Docker and, for a public site, a domain that points to it and open ports 80 and 443.

```bash
cp .env.production.example .env.production     # fill in the values
docker compose -f docker-compose.production.yml --env-file .env.production up -d --build --wait
```

For a trial on your own computer, use `SITE_ADDRESS=localhost` and `BIND_ADDRESS=127.0.0.1`. The browser then warns about the certificate, which Caddy signed itself.

- `migrate` runs on every `up`. If it fails, the API and the worker do not start.
- **To upgrade**, migrate before anything is replaced. A failure then leaves the old version running:
  ```bash
  alias relayops='docker compose -f docker-compose.production.yml --env-file .env.production'
  relayops build && relayops run --rm migrate && relayops up -d --wait
  ```
- Only Caddy publishes ports. PostgreSQL and Redis are in a network without a route to the internet.
- **Backups are your job**, see [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md#backup-and-recovery).
- `docker compose … down` keeps the data. `down -v` **deletes it**.

## Costs and free tiers

Prices and limits come from the vendors' pages in December 2026. Check them again before you decide.

| Service | Free tier | Why it is not enough | Smallest suitable plan |
| --- | --- | --- | --- |
| Render, API | Sleeps after 15 minutes, takes about a minute to wake up | Webhooks time out | $7 a month |
| Render, worker | **Does not exist** | Nothing would process jobs | $7 a month |
| Neon | 100 compute hours a month | The worker asks for jobs every second, so the database never sleeps and needs about 182 | Launch, by usage: about $19 for 182 hours at $0.106, plus storage |
| Upstash | 500,000 commands a month | Used up within days, see below | Fixed, $10 a month |
| Vercel | Hobby | For personal, non-commercial projects. Check the current terms | Pro, $20 per user a month |

**Measured:** an idle API and worker made Redis execute 666 commands in one minute, counting those inside Lua scripts. At least 133 of them were sent as separate commands, which alone makes 5.7 million a month. Pay-as-you-go at $0.20 per 100,000 would cost between $11 and $58 a month without any work done.

So there is no useful setup from free tiers alone. The economical choice is the single host above: one small server, or nothing at all on a computer you already have.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `Invalid environment configuration: …` | The variable named in the message |
| `The database lacks migrations: …` | The migrate step did not run against this database |
| `Cannot read the applied migrations` | As above, or the database was prepared by an older version: run `migrate` once |
| `DATABASE_URL must use a restricted user` | The owner or a role from the Neon console is used |
| Users are signed out on reload | Frontend and API are on different sites, or not on https |
| `FRONTEND_URL of the API is not the address of the frontend` | Both must have the same origin, including the port |
| `no worker for …` | The worker is not running, or uses another Redis or `QUEUE_PREFIX` |
| Render cannot start the image | It was built for ARM. Build with `--platform linux/amd64` |

## Not verified

- Nothing has run on Render, Neon, Upstash or Vercel. Their behaviour is taken from their documentation.
- Whether Upstash supports `CLIENT LIST`, which counts the workers. If not, the check reports `workers cannot be counted`.
- Whether Neon's owner role may run every statement of the first migration. PostgreSQL 17 in Docker does.
