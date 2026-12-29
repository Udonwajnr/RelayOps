# Queue Architecture

How jobs get from the API to a worker, and why none are lost on the way. What each job does, and how to operate the workers, is in [BACKGROUND_PROCESSING.md](BACKGROUND_PROCESSING.md).

## Overview

**PostgreSQL holds every job. Redis only delivers them, and can be rebuilt.**

```mermaid
flowchart LR
  API[API process] -->|"1 job row, same transaction as the work"| PG[(PostgreSQL)]
  W[Worker: publish loop] -->|2 read unpublished| PG
  W -->|3 publish IDs| R[(Redis: BullMQ)]
  R -->|4 deliver| P[Worker: processors]
  P -->|"5 claim, run, record"| PG
  P -->|HTTP| Ext[External APIs]
```

| Decision | Reason | Cost |
| --- | --- | --- |
| The `background_jobs` table is both outbox and history | Work and job are saved together or not at all. The API accepts jobs while Redis is down. | Up to one publish interval (1 s by default) before a job starts |
| Only workers publish | One path to test. A crash between the two stores repeats a publish and loses nothing. | Jobs wait until a worker runs |
| The BullMQ job ID is the row's ID | BullMQ ignores an ID it already has | |
| Payloads are `organizationId`, `jobId` and `requestId` | Redis never holds customer data or credentials | One query per job start |

## Queues

Names and defaults are in `backend/src/queues/queue-config.js`, the only place that defines them.

| Queue | Jobs | Attempts | Concurrency per process |
| --- | --- | --- | --- |
| `integration-executions` | `integration.execute` | `JOB_MAX_ATTEMPTS`, 5 | `WORKER_EXECUTION_CONCURRENCY`, 10 |
| `workflow-executions` | `workflow.run`: the next part of a workflow execution | `JOB_MAX_ATTEMPTS`, 5 | `WORKER_WORKFLOW_CONCURRENCY`, 10 |
| `webhook-deliveries` | `webhook.process`: a **received** event | `JOB_MAX_ATTEMPTS`, 5 | `WORKER_WEBHOOK_CONCURRENCY`, 10 |
| `scheduled-tasks` | One tick of a schedule, which creates an `integration.execute` or `workflow.run` job | 3 | `WORKER_SCHEDULE_CONCURRENCY`, 5 |
| `maintenance-tasks` | Platform upkeep | 3 | 1 |

The first three hold jobs that belong to an organization and have a row in `background_jobs`. The others are internal.

## Job life cycle

```mermaid
stateDiagram-v2
  [*] --> QUEUED: recorded
  QUEUED --> ACTIVE: claimed by a worker
  ACTIVE --> COMPLETED
  ACTIVE --> QUEUED: temporary failure
  ACTIVE --> FAILED: permanent failure or last attempt
  QUEUED --> CANCELLED: by a user
```

- Every transition is a conditional update, so two processes cannot both make it.
- `attempts` counts starts. A result is recorded only if `attempts` is still the number that start received, so a worker that lost its job cannot overwrite the newer result.
- `COMPLETED`, `FAILED` and `CANCELLED` are final.

## Retries

A failed attempt goes back to BullMQ, which waits `JOB_BACKOFF_MS × 2^(n-1)` (5, 10, 20, 40 seconds by default). Half of each delay is random, so jobs that failed together do not return together. `Retry-After` from the external service is not used here.

Which failures are retried is a business rule, so services decide it. See [BACKGROUND_PROCESSING.md](BACKGROUND_PROCESSING.md#retry-policy).

## Failure handling

| What fails | What happens |
| --- | --- |
| Redis, while the API runs | Jobs are still accepted and cancelled. Queue status shows `unavailable`. |
| Redis, while a worker runs | It reconnects by itself and publishes what accumulated |
| Redis loses its data | `republish-lost-jobs` finds unfinished jobs that BullMQ no longer has and publishes them again. Schedules are registered again within 15 seconds. |
| A worker process dies | BullMQ notices the expired lock, normally within a minute, and delivers the job again |
| PostgreSQL | Nothing can be claimed or recorded. BullMQ retries; the lost-job task covers jobs whose attempts ran out meanwhile. |
| A job that kills its worker each time | Fails as `WORKER_LOST` once its attempts are used up |

**Dead letters** are rows with status `FAILED`: `GET /api/v1/jobs?status=FAILED`. There is no separate queue, because it would be a second record to keep in step. A failed job cannot be replayed, since its input is erased. Submit it again instead.

Delivery is **at least once**. Exactly-once effects on external services cannot be promised.

## Redis requirements

- `maxmemory-policy noeviction`. Eviction would drop jobs. Development uses this, verified.
- Persistence (AOF), so that recovery is the exception. Development uses it.
- `QUEUE_PREFIX` separates environments that share one Redis.
- Three kinds of connection: rate limits (fail in 0.5 s), publishing and status (reject while disconnected), and workers (wait and reconnect). BullMQ waits without limit on a lost connection, so `queues.js` checks the connection before every call.

## Isolation

- A worker loads each job with both organization ID and job ID, inside that organization's row-level security context.
- Reading across organizations is possible only through nine `SECURITY DEFINER` functions, listed in [DATABASE_DESIGN.md](DATABASE_DESIGN.md#across-organizations). They return identifiers, timing and totals, never input or workflow data.
- Platform-wide counts appear only in worker logs and in [metrics](METRICS_REFERENCE.md), which are not public. The API returns the counts of one organization.

## Limitations

- **No fairness between organizations.** One organization's backlog delays others. The limit of 60 submissions per minute softens this, but it does not cover schedules (at most 100 per organization, not counting those of workflows), nor requests made by workflows.
- API and worker use the same database role, so the API could also call the cross-organization functions.
- Throughput has not been measured. Concurrency defaults are starting points, not results.
