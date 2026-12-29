# System Architecture

This document describes the target design of RelayOps and the reasons behind it. Not all of it is built: only the parts listed under [Implemented today](#implemented-today) exist in code. [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md) gives the build order.

Related: [QUEUE_ARCHITECTURE.md](QUEUE_ARCHITECTURE.md), [BACKGROUND_PROCESSING.md](BACKGROUND_PROCESSING.md), [DATABASE_DESIGN.md](DATABASE_DESIGN.md), [API_DESIGN.md](API_DESIGN.md), [INTEGRATION_ENGINE.md](INTEGRATION_ENGINE.md), [WEBHOOK_ARCHITECTURE.md](WEBHOOK_ARCHITECTURE.md), [WORKFLOW_ENGINE.md](WORKFLOW_ENGINE.md), [SECURITY.md](SECURITY.md).

## Implemented today

- Express application, HTTP entry point, graceful shutdown, environment validation
- Request IDs, structured logging, centralized errors, security headers, CORS
- Rate limiting, shared through Redis when configured
- PostgreSQL through Prisma, with row-level security
- Authentication, organizations, members, invitations and role checks
- Connectors, integrations, encrypted credentials, API executions and webhook intake
- Worker process with five BullMQ queues: background and scheduled executions, workflows, webhook events, maintenance
- Workflows: drafts, immutable versions, manual, webhook and schedule triggers, and the engine that runs them
- Metrics, health endpoints, dashboards and alert rules. See [OBSERVABILITY.md](OBSERVABILITY.md)
- Frontend with a visual workflow editor
- Container images, Jenkins pipeline, and hosted and single-host configurations. See [DEPLOYMENT.md](DEPLOYMENT.md)

## Overview

RelayOps is a modular monolith with two backend processes built from one codebase.

```mermaid
flowchart LR
  Browser --> Web[Next.js frontend]
  Browser --> API[API process]
  Hooks[External systems] -->|webhooks| API
  API --> PG[(PostgreSQL)]
  API --> Cache[(Redis: cache, rate limits)]
  Worker[Worker process] --> PG
  Worker --> Queue[(Redis: BullMQ)]
  API -->|status only| Queue
  Worker --> Ext[External APIs]
  Prom[Prometheus] --> API
  Prom --> Worker
```

| Component | Responsibility |
| --- | --- |
| Frontend | User interface. Calls the API from the browser; never touches the database or Redis. See [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md). |
| API | Authentication, validation, CRUD, webhook intake. Records workflow executions but does not run them. |
| Worker | Publishes recorded jobs to BullMQ and runs them: executions, workflows, webhook events, schedules, cleanup. |
| PostgreSQL | Source of truth for all durable state, including execution state. |
| Redis | Job delivery, cache and rate-limit counters. Nothing in Redis is the only copy of business data. |

An execution can run directly in the API request, when the caller needs the response, or as a job. The API and worker are separate processes because a slow external API must not affect request latency, and because they scale on different signals: request rate and queue depth.

## Backend modules

Code is organized by feature. Each module owns its layers:

```
src/
  app.js              builds the Express app, no side effects
  server.js           API entry point
  worker.js           worker entry point 
  config/             environment, logger, Redis clients
  database/           Prisma client, access context, setup
  outbound/           HTTP client for customer-chosen addresses
  queues/             queue names, defaults and the BullMQ producer
  workers/            connects queues to services, no business rules
  services.js         builds all services from their dependencies
  middleware/         cross-cutting HTTP concerns
  observability/      metrics, readiness, and their own HTTP port
  routes/v1.js        mounts every v1 module
  utils/              small shared helpers
  modules/
    workflows/        example of a feature module
      workflows.routes.js       paths, middleware, permissions
      workflows.controller.js   HTTP in, service call, HTTP out
      workflows.service.js      business rules, transactions
      workflows.repository.js   Prisma queries, always tenant-scoped
      workflows.schemas.js      Zod schemas
  tests/
```

Rules:

1. Dependencies point one way: routes, controller, service, repository.
2. A module calls another module's service, never its repository.
3. Services know nothing about `req` or `res`, so the API and worker share them.
4. Only repositories import Prisma.
5. A layer is added when it has something to do. `health` has only a routes file.

Existing modules: `health`, `auth`, `connectors`, `integrations`, `webhooks`, `jobs`, `workflows`, and `organizations`, which includes members and invitations because they change together in one transaction. Planned modules: `api-keys`, `audit`.

The scaffold also contains empty top-level `controllers/`, `services/`, `repositories/` and `validators/` folders. This design does not use them, because a feature's files would be spread over many directories. `queues/` and `workers/` are used, because they serve all features.

## Request pipeline

Order matters, and is defined in `backend/src/app.js`:

1. Request ID
2. Request logging
3. Security headers
4. CORS
5. `/health`, ahead of rate limiting so probes cannot be throttled
6. Request metrics
7. Rate limit, then JSON parsing (100 kB), for `/api`
8. `/api/v1` router. Per route: authenticate, validate the ID, check membership, check permission, validate input, controller
9. Not-found handler
10. Error handler

Webhook signatures are computed over the raw bytes, so `/hooks` is mounted **before** the JSON parser and uses `express.raw()`.

## Multi-tenancy

Each customer is an *organization*. All organizations share one database and schema, and each owned row carries `organization_id`. Three independent layers enforce isolation:

1. **Request.** The organization comes from the URL (`/organizations/:id/...`), and membership is checked on every request. Non-members get 404, so IDs cannot be probed.
2. **Repository.** Queries on organization data always filter by `organizationId`.
3. **Database.** Row-level security filters rows even if a query forgets the condition. The API refuses to start with a database user that would bypass it.

Jobs carry the organization ID, and the worker sets the same database context before it reads them. `/jobs`, `/queues`, `/workflows` and `/workflow-executions` take the organization from the query string, and check it in the same way. Cache keys will include it too.

Schema-per-tenant and database-per-tenant were rejected for now: they multiply migrations and connection pools with each customer. A customer who needs physical isolation can later be given a dedicated deployment.

Every organization-owned endpoint needs a test proving that one organization cannot read, change or detect another's data. Details are in [DATABASE_DESIGN.md](DATABASE_DESIGN.md#tenant-isolation).

## Authentication and authorization

Users sign in with a password and receive a short-lived JWT access token and a rotating refresh cookie. Roles belong to a membership and are read from the database on each request. [API_DESIGN.md](API_DESIGN.md#authentication-flow) describes the flow, the permission table and the reasons.

Passwords use `bcryptjs` at cost 12. It is pure JavaScript, so hashing shares the event loop with other requests. If login volume makes that measurable, move hashing to a worker thread or a native library.

Production requires the frontend and API to share a registrable domain, such as `app.example.com` and `api.example.com`, because the refresh cookie is `SameSite=Strict`.

API keys are planned: a random value with a visible prefix, stored as a hash, bound to one organization and a set of permissions.

## Background processing

A job is written to `background_jobs` in the same transaction as the work it belongs to. A worker then publishes its ID to BullMQ, claims it, runs it through a service and records the result. PostgreSQL is the record; Redis can be lost and rebuilt.

Delivery is **at least once**. Only GET requests are repeated automatically. If a worker dies while sending any other request, the job fails as `OUTCOME_UNKNOWN` instead of risking a second charge.

- [QUEUE_ARCHITECTURE.md](QUEUE_ARCHITECTURE.md): queues, life cycle, retries, failure handling, Redis requirements
- [BACKGROUND_PROCESSING.md](BACKGROUND_PROCESSING.md): what each job does, schedules, shutdown, monitoring

Not solved yet: per-organization concurrency limits, so that one organization cannot delay others.

### Workflows

A workflow execution is a series of jobs. Each one runs steps in order and saves every result, until the workflow ends, has to wait, or has used 10 seconds. HTTP steps go through the integration engine, so they have the same network and credential protection as any other execution.

[WORKFLOW_ENGINE.md](WORKFLOW_ENGINE.md) explains the design, [WORKFLOW_EXECUTION.md](WORKFLOW_EXECUTION.md) the behaviour on failure, and [WORKFLOW_DEFINITION.md](WORKFLOW_DEFINITION.md) the language.

### Outbound requests

Customers choose the URLs that RelayOps calls, which makes server-side request forgery a primary threat. All such calls go through one guarded client. See [SECURITY.md](SECURITY.md#outbound-requests-ssrf).

## Redis

Cache and queues have opposite eviction needs. BullMQ requires `noeviction`, because evicting a key loses a job. A cache should evict. Development uses one instance (`noeviction`, verified). Production uses two.

No application data is cached yet. The plan:

| Cached data | Key | TTL | Invalidation |
| --- | --- | --- | --- |
| Membership and permissions | `org:{organizationId}:member:{userId}` | 60 s | Deleted after commit on role change or removal |
| Published workflow version | `org:{organizationId}:wfver:{versionId}` | 1 h | None: versions are immutable |
| Webhook endpoint lookup | `hook:{tokenHash}` | 5 min | Deleted after commit on update or disable |

Reads use cache-aside. Keys are deleted only after the transaction commits. If the cache is down, reads fall back to PostgreSQL. The TTL limits staleness if a delete fails, so a revoked member could keep access for up to 60 seconds in that case. Decrypted credentials are never cached.

No other caching is added until a measurement shows a need.

## Errors and logging

Code throws `AppError(status, code, message)` for expected failures. The error handler is the only place that writes error responses. Anything else becomes a generic 500: the cause is logged and not returned.

- Logs are JSON lines on stdout, written by Pino. Collection is the platform's job.
- Each request produces one line with its request ID, method, path, status and duration. Server errors include the stack.
- Headers, query strings and bodies are never logged. Redaction of common secret names is a safety net and covers only the top two levels of an object.
- Logged errors include their properties. Errors from HTTP clients can carry request headers, so the outbound HTTP code must wrap them before they are thrown.
- `X-Request-Id` is accepted from callers if well formed. It is stored on executions and jobs, linking a request to its background work.
- Invalid configuration stops the process at startup, naming the variable but not its value.

Prometheus metrics cover requests, workflows, jobs, queues and dependencies. Labels never include organization or user IDs, whose number is unbounded. [OBSERVABILITY.md](OBSERVABILITY.md) explains the design.

## Decisions

| # | Decision | Main reason | Cost accepted |
| --- | --- | --- | --- |
| 1 | Modular monolith, separate worker | One codebase and transaction boundary for a small team | Module boundaries rely on review |
| 2 | Feature modules over top-level layers | A change stays in one folder | Shared code needs a deliberate home |
| 3 | Shared schema with `organization_id` and RLS | One migration path, with a database-level backstop | Organization context needed in every transaction |
| 4 | Organization in the URL | Explicit in logs, links and tests | Longer paths |
| 5 | Job table as transactional outbox and history | Work is not lost between PostgreSQL and Redis, and there is one record to inspect | About a second of latency |
| 6 | Opaque, rotating refresh tokens | Revocable, theft is detectable | A database write per refresh |
| 7 | Session checked on every request | Logout and disabling a user apply at once | One indexed query per request |
| 8 | Dependency injection through `createApp()` | Tests need no global state or module mocks | Slightly more wiring |
| 9 | `/health` does not check dependencies | A database outage should not trigger restarts | Needs a separate readiness endpoint, `/health/ready` |
| 10 | Only workers publish jobs | The API accepts work while Redis is down | Jobs wait until a worker runs |
| 11 | `cron-parser` as a direct dependency | Validates schedules with the parser BullMQ uses; pinned to BullMQ's version | Update both together |
| 12 | `pino` as a direct dependency | Used for logging outside requests; it was already installed through `pino-http` | None significant |
| 13 | Workflow branches are nested, without jumps | Endless loops cannot be written | No loops over lists |
| 14 | Workflow state is saved after each step | A crash repeats no finished step | Two or three short transactions per step |
| 15 | Metrics on their own port, not `/metrics` on the public one | Cannot be published by mistake, and the worker has no other port | Two more ports |
