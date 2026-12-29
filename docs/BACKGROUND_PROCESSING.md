# Background Processing

What runs in the background, how failures are treated, and how to operate the workers. The delivery mechanism is described in [QUEUE_ARCHITECTURE.md](QUEUE_ARCHITECTURE.md), and the endpoints in [API_DESIGN.md](API_DESIGN.md#background-job-endpoints).

## Worker process

```bash
cd backend
npm run db:setup      # once per release: migrations
npm run worker        # or dev:worker, which restarts on changes
```

The worker (`backend/src/worker.js`) does not load Express and runs without the API. It needs the API's environment and `REDIS_URL`, and refuses to start without it or with a database user that bypasses row-level security.

Processors in `backend/src/workers/worker-runtime.js` contain no business rules. They call the services that the API uses:

| Job | Calls |
| --- | --- |
| `integration.execute` | `executionService.runJob` |
| `webhook.process` | `webhookService.processEvent` |
| `workflow.run` | `workflowEngine.run` |
| Schedule tick | `scheduleService.trigger` or `workflowExecutionService.startFromSchedule` |
| Maintenance | `dispatcher` |

## Integration executions

A background execution takes the same request as a direct one. Problems that are visible at once, such as a disabled integration, are reported when submitting. Settings and credentials are read again when the job runs.

- Each attempt is one row in `integration_executions`, with trigger `JOB` or `SCHEDULE`. The job's `executionId` is the latest.
- **The response body is not kept.** A background execution shows the outcome, not the data.
- The integration's own `retry` setting is not used, because it would multiply with the queue's retries.
- The request input is encrypted while it waits and **erased when the job ends**. A check constraint enforces this.

### Retry policy

| Failure | GET | Other methods |
| --- | --- | --- |
| Timeout, connection failure, 429, 5xx | Retried | **Not retried** |
| Other 4xx, blocked address, disabled integration, bad credentials | Not retried | Not retried |
| RelayOps failed before sending | Retried | Retried |
| Worker died after sending may have begun | Runs again | Fails as `OUTCOME_UNKNOWN` |

A POST that timed out may still have charged a card. All attempts of a non-GET job share one execution key: if that execution exists, the request is not sent again. `OUTCOME_UNKNOWN` means that someone must check the external service.

This also applies to PUT and DELETE. HTTP calls them idempotent, but RelayOps cannot know whether a service keeps to that.

## Workflow executions

Each `workflow.run` job advances one execution. When a step has to wait, or after 10 seconds of work, the job ends and creates the next one. Retries of a step follow its own `retry` setting; the queue's attempts are only for faults in RelayOps and dead workers. See [WORKFLOW_EXECUTION.md](WORKFLOW_EXECUTION.md).

These jobs cannot be cancelled through `/jobs`, because that would leave the execution unfinished.

## Delays and schedules

`runAt` delays one job by up to a year. A **schedule** repeats a request, using a cron expression and an IANA time zone.

- Expressions have five fields, so the shortest interval is one minute. Impossible dates are rejected.
- Workers copy schedules from PostgreSQL to BullMQ every 15 seconds. New and deleted schedules take effect within that time.
- **No duplicates:** an identical schedule gives 409, BullMQ keeps one entry per schedule ID, and each tick has a unique key, so two workers cannot both create its job.
- Ticks missed while no worker was running are not made up, except that the one already waiting runs late.
- Deleting an integration deletes its schedules. Disabling one does not: its jobs then fail visibly as `INTEGRATION_DISABLED`.
- Workflows with a schedule trigger work in the same way, but their schedule belongs to the workflow and exists only while it is active. It does not appear under `/schedules`.

## Webhook events

A new event and its job are stored in one transaction, so the sender never waits for processing. The job hands the event to each registered handler.

The only handler starts the active workflows that listen to the webhook. The event becomes `PROCESSED` if there are any, and otherwise stays `RECEIVED`. It becomes `FAILED` with `PROCESSING_FAILED` if handling fails for good. A handler can be called more than once for an event and must recognise its `id`.

**Sending webhooks to customers is not implemented.** Phase 3 provides only incoming webhooks. Outbound delivery needs subscriptions, target URLs, signing and its own history. The `webhook-deliveries` queue processes received events only.

## Maintenance

| Task | Every | Effect |
| --- | --- | --- |
| `republish-lost-jobs` | 1 min | Publishes unfinished jobs again that are due for over 2 minutes and missing from Redis |
| `fail-interrupted-executions` | 5 min | Marks executions that have been `RUNNING` for over 5 minutes as `FAILED` with `INTERRUPTED` |
| `purge-expired-records` | Daily, 03:17 UTC | Deletes jobs finished more than `JOB_RETENTION_DAYS` (30) ago, and refresh tokens expired for over a day. Erases the data of workflow executions that ended more than `JOB_RETENTION_DAYS` ago |

Executions, workflow executions, webhook events and invitations are **not** deleted. How long customers keep those is a product decision.

## Shutdown

On `SIGTERM` or `SIGINT` a worker takes no new jobs, waits for running ones, and exits with 0. After `WORKER_SHUTDOWN_TIMEOUT_MS` (45 s) it exits with 1, and the jobs are recovered like after a crash. **The platform must wait longer than this before killing the process**; many defaults are 10 to 30 seconds.

## Monitoring

Logs are JSON lines with `service: "relayops-worker"`. Job lines carry `jobId`, `organizationId`, `queue`, `attempt` and the `requestId` of the original API call.

| Message | Level | Meaning |
| --- | --- | --- |
| `Job enqueued`, `Job started`, `Job completed` | info | Normal progress |
| `Job will be retried` | warn | Temporary failure |
| `Job stalled` | warn | A worker died or was blocked |
| `Lost job will be published again` | warn | Redis no longer had the job |
| `Job failed permanently` | error | Now a dead letter |
| `Background task failed` | error | Publishing or schedule sync fails; logged once until it works again |
| `Queue status` | info | Once a minute: waiting, active, delayed, completed and failed per queue, for the whole platform |

`completed` and `failed` in `Queue status` count what Redis still retains, not all time.

The worker serves metrics and its health on port 9465 (`WORKER_METRICS_PORT`), its only listener. It reports the jobs it processed; the API reports the state of the queues. See [METRICS_REFERENCE.md](METRICS_REFERENCE.md#background-jobs) and [ALERTING.md](ALERTING.md).

## Adding a job type

1. Add it to `JOB_TYPES` in `queue-config.js`.
2. Call `jobService.enqueue(tx, ...)` in the transaction that creates the work, after checking that related rows belong to the organization.
3. Add a handler in `worker-runtime.js` that calls a service. It must tolerate running twice.
4. Throw `JobFailure` for expected failures. Its message is shown to users.
