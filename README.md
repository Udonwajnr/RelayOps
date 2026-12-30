# RelayOps

Multi-tenant workflow automation and API integration platform. Teams connect APIs, build workflows visually, start them from webhooks, schedules or by hand, and follow every execution.

![Node.js 22](https://img.shields.io/badge/Node.js%2022-5FA04E?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-222222?logo=express&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-111111?logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-D82C20?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Jenkins](https://img.shields.io/badge/Jenkins-D24939?logo=jenkins&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-E6522C?logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-F46800?logo=grafana&logoColor=white)

![The RelayOps workflow editor, with a branching order workflow and the settings of its condition step](frontend/src/features/marketing/workflow-editor.png)

## Features

- **Visual workflow editor** with HTTP request, condition, transform and delay steps, drafts and immutable published versions
- **Three ways to start a workflow:** signed webhooks, schedules, or by hand
- **Durable intake:** an event and its job are saved in one database transaction before the sender gets `202 Accepted`
- **Background processing** with BullMQ, retries with backoff, and recovery of lost jobs
- **Tenant isolation** in the API and again in PostgreSQL through row-level security
- **Encrypted credentials** for connected APIs, and role-based permissions for team members
- **Monitoring** with Prometheus metrics, Grafana dashboards and alert rules

## Product tour

### Draw the workflow

![A workflow that starts with a webhook, looks up a customer and branches on the order total](docs/images/workflow.png)

### See every step

![Execution history showing the status and duration of each step, including a skipped one](docs/images/execution-history.png)

## Architecture

![The browser and other systems call the API, which uses PostgreSQL and Redis. The worker uses both and calls external APIs](docs/images/architecture.png)

The API records work and the worker runs it, so a slow external API does not hold up requests. PostgreSQL is the source of truth; nothing in Redis is the only copy of business data. [SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) explains the decisions.

## Tested under failure

![500 events sent, 433 accepted, 433 completed, 0 accepted events lost](docs/images/failure-test.png)

The setup and full results are in [PRODUCTION_HARDENING.md](docs/PRODUCTION_HARDENING.md).

## Repository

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
