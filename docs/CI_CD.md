# CI/CD

The `Jenkinsfile` in the repository root defines one pipeline.

```
Checkout → Install → Validate ─────────────────→ Build ──────────→ Release (main only)
                     backend lint, unit tests     frontend          push images
                     integration tests            3 backend images  migrate database
                     frontend lint, tests                           worker, API, health checks
                     deployment script tests                        frontend
                     npm audit (shipped packages)                   verify production
```

- **Pull requests and branches** stop after Build. No credentials are used.
- **`main`** continues with Release if `infrastructure/deploy/production.json` has `"enabled": true`. Otherwise the log says `NOT DEPLOYED`.
- A stage runs only if everything before it passed, so a failed test or build cannot be deployed.

## Decisions

- **Build once, deploy that.** Render receives the digest of the image built in this run, not a tag, which could be moved. The exception is the frontend: Vercel builds it from the same commit.
- **Migrations run in Jenkins**, not in the API's start command. Several instances would otherwise race, and every one of them would hold the owner's credentials.
- **Worker before API.** The worker must understand a new kind of job before the API creates one. A rollback goes the other way.
- **The frontend is last**, because it may use new endpoints.
- **A failed health check rolls back** the API and the worker, never the database. See [ROLLBACK.md](ROLLBACK.md).
- **One release at a time**, through a lock and a milestone, so an older build cannot overtake a newer one.

## Release

`scripts/deploy/cli.js` holds the logic, so that it can be tested and used without Jenkins. It has no dependencies.

| Command | Effect |
| --- | --- |
| `deploy production --version … --api-image … --worker-image …` | Deploys, verifies, rolls back on failure |
| `verify production [--version …] [--with-frontend]` | Checks only, changes nothing |
| `rollback production --api-deploy … --worker-deploy …` | Returns to earlier Render deploys |

Checks are repeated for up to three minutes, because old instances still answer for a moment and workers need some seconds to register. The exit code is 1 if the new version is not running, also after a successful rollback.

## Jenkins setup

The agent needs the label `relayops`, Node.js 22, and Docker with Buildx and Compose. Render runs `linux/amd64`. An ARM agent emulates it, which is slower.

Plugins are listed in `infrastructure/jenkins/plugins.txt`. Create a **Multibranch Pipeline** for the repository, and set the folder or global variable `RELAYOPS_IMAGE_PREFIX`, for example `ghcr.io/your-organization/relayops`.

### Credentials

Create them in the folder of this pipeline, not globally.

| ID | Type | Content |
| --- | --- | --- |
| `relayops-registry` | Username and password | Registry login that may push |
| `relayops-production-migration-database-url` | Secret text | Owner, direct host |
| `relayops-production-database-url` | Secret text | The same `DATABASE_URL` as the API |
| `relayops-production-metrics-token` | Secret text | The same `METRICS_TOKEN` as the API |
| `relayops-render-api-key` | Secret text | Render API key |
| `relayops-vercel-token` | Secret text | Vercel token |
| `relayops-vercel-org-id`, `relayops-vercel-project-id` | Secret text | From the Vercel project |

Secrets reach commands through the environment. Jenkins masks them in the log, and the scripts never print them.

**Pull requests from forks:** set the trust option to *Nobody* or *Collaborators*. Otherwise a stranger can change the `Jenkinsfile` and have it run on your agent.

### Try it on your machine

```bash
docker compose -f infrastructure/jenkins/docker-compose.yml up -d --build
docker compose -f infrastructure/jenkins/docker-compose.yml exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
```

Open http://127.0.0.1:8081. This Jenkins controls your machine's Docker, so never expose it to a network.

## Running the same checks without Jenkins

```bash
cd backend && npm run lint && npm run test:unit
sh infrastructure/ci/integration-tests.sh        # starts its own PostgreSQL and Redis
cd frontend && npm run lint && npm test && npm run build
cd scripts && npm test
```

A new test file counts as an integration test unless it is listed in `backend/jest.unit.config.js`.
