# Metrics Reference

All metrics are defined in `backend/src/observability/metrics.js`. Names start with `relayops_`, durations are in seconds.

**Reported by:** *API* and *worker* mean the process that did the work, so add them up with `sum()`. *API, platform* means the state of the whole platform, which every API instance reports: use `max()`.

## API

| Metric | Type | Labels | Meaning |
| --- | --- | --- | --- |
| `relayops_http_requests_total` | Counter | `method`, `route`, `status` | Requests. Throughput is its `rate()`. |
| `relayops_http_request_duration_seconds` | Histogram | `method`, `route` | From receiving a request to the end of its response |
| `relayops_http_errors_total` | Counter | `code` | Error responses by the code that clients see, such as `RATE_LIMITED` |

- `route` is the template, for example `/api/v1/jobs/:jobId`. Requests rejected before a route was chosen share `none`: 401, 429, 404 and malformed JSON.
- `status` is the HTTP code, or `aborted` if the client disconnected first.
- Health probes and CORS preflights are not counted.

## Workflows

| Metric | Type | Labels | Reported by | Meaning |
| --- | --- | --- | --- | --- |
| `relayops_workflow_executions_created_total` | Counter | `trigger` | API, worker | Started. `MANUAL`, `WEBHOOK`, `SCHEDULE` |
| `relayops_workflow_executions_finished_total` | Counter | `trigger`, `status` | API, worker | Ended. `SUCCEEDED`, `FAILED`, `CANCELLED` |
| `relayops_workflow_executions_unfinished` | Gauge | `status` | API, platform | In the database now. `QUEUED`, `RUNNING`, `WAITING` |
| `relayops_workflow_execution_duration_seconds` | Histogram | `status` | API, worker | From creation to the end, **including configured delays** |
| `relayops_workflow_steps_finished_total` | Counter | `type`, `status` | Worker | `SUCCEEDED`, `FAILED`, `SKIPPED` |
| `relayops_workflow_step_failures_total` | Counter | `type`, `code` | Worker | Steps that failed for good |
| `relayops_workflow_step_retries_total` | Counter | `type` | Worker | Failed attempts that will be repeated |
| `relayops_workflow_step_duration_seconds` | Histogram | `type` | Worker | One attempt. Delay steps are left out. |

Each execution counts once in `finished_total`, whatever the number of jobs, retries and deliveries. A step that ends after its execution was cancelled is not counted.

## External services

| Metric | Type | Labels | Meaning |
| --- | --- | --- | --- |
| `relayops_integration_executions_total` | Counter | `connector`, `trigger`, `status` | Requests to external services. Triggers: `MANUAL`, `TEST`, `JOB`, `SCHEDULE`, `WORKFLOW` |
| `relayops_integration_execution_duration_seconds` | Histogram | `connector` | Including direct retries |

Reported by the process that sent the request. Executions closed later by the task `fail-interrupted-executions` are not counted.

## Background jobs

| Metric | Type | Labels | Reported by | Meaning |
| --- | --- | --- | --- | --- |
| `relayops_jobs_processed_total` | Counter | `queue`, `outcome` | Worker | Attempts that ended |
| `relayops_job_duration_seconds` | Histogram | `queue` | Worker | One attempt |
| `relayops_jobs_stalled_total` | Counter | `queue` | Worker | Jobs whose worker died or was blocked, counted by the worker that noticed |
| `relayops_queue_jobs` | Gauge | `queue`, `state` | API, platform | `waiting`, `active`, `delayed`, `completed`, `failed` in Redis |
| `relayops_queue_workers` | Gauge | `queue` | API, platform | Connected workers |
| `relayops_jobs_unpublished` | Gauge | | API, platform | Recorded in PostgreSQL, not in Redis yet |
| `relayops_jobs_unpublished_oldest_age_seconds` | Gauge | | API, platform | Age of the oldest of those |

| `outcome` | Meaning |
| --- | --- |
| `completed` | Done |
| `retried` | Failed, will be repeated |
| `failed` | Failed for good. Once per job. |
| `skipped` | Nothing to do: cancelled, already finished, or taken over |

- In `relayops_queue_jobs`, `completed` and `failed` count only what Redis still keeps. For totals use `relayops_jobs_processed_total`.
- A `workflow.run` job is `completed` when it did its part, even if the **workflow** failed. Use the workflow metrics for that.

## Processes and dependencies

| Metric | Type | Labels | Meaning |
| --- | --- | --- | --- |
| `relayops_dependency_up` | Gauge | `dependency` | 1 if `postgresql` or `redis` answered this process within 2 seconds |
| `relayops_db_pool_connections` | Gauge | `state` | PostgreSQL connections, `idle` or `busy` |
| `relayops_db_pool_max_connections` | Gauge | | Pool limit |
| `relayops_db_pool_waiting` | Gauge | | Queries waiting for a connection |

`prom-client` adds the standard Node.js metrics. The most useful:

| Metric | Meaning |
| --- | --- |
| `process_resident_memory_bytes` | Memory |
| `nodejs_heap_size_used_bytes` | JavaScript objects |
| `process_cpu_seconds_total` | CPU time. Its `rate()` is the share of one core. |
| `nodejs_eventloop_lag_p99_seconds` | Event-loop lag. An idle process shows about 0.011, because the timer that measures it runs every 10 ms. |
| `process_start_time_seconds` | Uptime is `time()` minus this |

## Reading the numbers

- **Counters restart at 0** with the process. Use `rate()` or `increase()`, which handle that.
- `increase()` extrapolates, so small counts can be fractions.
- **Percentiles are estimates** between two bucket limits. Buckets are listed in `metrics.js`.
- Error codes and routes appear with their first occurrence, and Prometheus does not see that first increase. Metrics with a fixed set of labels start at 0 and do not have this problem.

## Adding a metric

1. Define it in `metrics.js`. Choose a counter for events, a gauge for a state, a histogram for durations.
2. Use only labels with a small, fixed set of values. Never an ID, name, URL or message.
3. Count after the commit, where the result is final.
4. Add it here, and test it. A new label name must be added to the list in `observability.test.js` on purpose.
