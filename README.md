# RelayOps

Multi-tenant workflow automation and API integration platform. Teams connect APIs, build workflows visually, start them from webhooks, schedules or by hand, and follow every execution.

| Folder | Content |
| --- | --- |
| [frontend/](frontend/README.md) | Website and application, Next.js |
| `backend/` | Express API and worker |
| `infrastructure/` | Prometheus and Grafana ([MONITORING_SETUP.md](docs/MONITORING_SETUP.md)), CI and deployment files |
| `scripts/` | Deployment, verification, rollback and benchmarks |
| `docs/` | Architecture and decisions, starting with [SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) |

## Development

Needs Node.js 22, PostgreSQL and Redis. Copy `.env.example` in `backend/` to `.env` and in `frontend/` to `.env.local`, fill in the values, and run `npm install` in both.

```bash
cd backend && npm run db:setup   # once, and after new migrations
npm run dev                      # API
npm run dev:worker               # worker, in a second terminal
cd frontend && npm run dev       # frontend, in a third terminal
```

## Checks

```bash
cd backend && npm run lint && npm test    # test:unit needs no database
cd frontend && npm run lint && npm test
cd scripts && npm test
```

## Performance and security

[LOAD_TEST_RESULTS.md](docs/LOAD_TEST_RESULTS.md) holds measurements and how to read them, [SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md) the internal review. Read [KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) before letting strangers register.

## Production

[DEPLOYMENT.md](docs/DEPLOYMENT.md) covers the hosted setup and a single-host setup with Docker Compose. [CI_CD.md](docs/CI_CD.md) explains the Jenkins pipeline.

Progress and known issues are in [ENGINEERING_ROADMAP.md](docs/ENGINEERING_ROADMAP.md).
