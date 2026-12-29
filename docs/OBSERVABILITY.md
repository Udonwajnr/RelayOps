# Observability

How RelayOps shows what it is doing, and why it is built this way.

- [METRICS_REFERENCE.md](METRICS_REFERENCE.md): every metric and its labels
- [MONITORING_SETUP.md](MONITORING_SETUP.md): running Prometheus and Grafana, dashboards, troubleshooting
- [ALERTING.md](ALERTING.md): alerts, thresholds and responses

## Overview

```mermaid
flowchart LR
  API[API process] --- AM[":9464 metrics and health"]
  Worker[Worker process] --- WM[":9465 metrics and health"]
  Prom[Prometheus] -->|every 15 s, token| AM
  Prom -->|every 15 s, token| WM
  Prom --> Rules[Alert rules]
  Grafana --> Prom
  AM -->|on scrape| PG[(PostgreSQL)]
  AM -->|on scrape| Redis[(Redis)]
```

| Question | Answered by |
| --- | --- |
| Is something wrong, and since when? | Metrics, dashboards, alerts |
| What happened to this execution, job or request? | Logs, by `workflowExecutionId`, `jobId` or `requestId`, and the execution history in the application |
| Should this process get traffic, or be restarted? | Health endpoints |

Metrics never identify a customer. Identifiers would create a new time series each, without limit, and would copy customer data to another system.

## Code

| File in `backend/src/` | Responsibility |
| --- | --- |
| `observability/metrics.js` | Defines every metric. The only file that imports `prom-client`. |
| `observability/collectors.js` | Reads gauges when Prometheus asks |
| `observability/probe.js` | Makes a check safe to call often: shared result, time limit |
| `observability/dependencies.js` | PostgreSQL and Redis checks, readiness |
| `observability/ops-server.js` | Serves `/metrics`, `/health/live` and `/health/ready` on their own port |
| `middleware/http-metrics.js` | Counts and times API requests |

`createMetrics()` returns a new registry each time and is passed to `createApp`, `createWorkerRuntime` and `createServices`. Nothing is registered globally, so tests are independent and a metric cannot be registered twice.

## Decisions

| Decision | Reason | Cost |
| --- | --- | --- |
| Metrics have a port of their own, on `127.0.0.1` by default | A mistake in a proxy rule cannot publish them, and the worker needs a listener anyway | Two more ports |
| Any other address requires `METRICS_TOKEN` | The process refuses to start with open metrics | One secret to share with Prometheus |
| If the metrics port is taken, the process logs an error and continues | Monitoring must not stop what it watches | That process is missing in Prometheus until it is fixed |
| **The API** reports queues and unfinished executions | These numbers matter most when no worker is left | Every API instance reports them, so queries use `max()`, not `sum()` |
| State is read on scrape, at most every 5 seconds, using existing connections | No polling when nobody looks, no extra connections | A scrape does a few cheap reads |
| A gauge that cannot be read disappears | The last value would look current during an outage | Gaps in graphs. `relayops_dependency_up` explains them. |
| Results are counted after the final write is committed, by the process that made it | Retries, repeated deliveries and lost ownership cannot count twice | A process that is killed loses what it counted since the last scrape, up to 15 seconds. PostgreSQL is the record, metrics are a view. |
| No exporters for PostgreSQL and Redis | The application measures what it needs. Exporters need credentials and memory. | No server internals such as cache hit rates |
| No Alertmanager | There is no notification channel to send to | Alerts are visible in Prometheus, but **nobody is notified** |

Platform-wide workflow counts come from the database function `operational_counts()`. Row-level security hides other organizations from the application, and this function returns only totals.

## Health endpoints

| Endpoint | Port | Fails when | Use for |
| --- | --- | --- | --- |
| `/health/live` | API, 9464, 9465 | The process does not answer | Restarting |
| `/health/ready` | API, 9464 | PostgreSQL does not answer within 2 seconds, or the process is shutting down | Routing traffic |
| `/health/ready` | 9465 | The same, or Redis does not answer | Knowing whether the worker can work |
| `/health` | API | Same as `/health/live` | Existing probes |

- **Never restart on a failed readiness check.** During a database outage that would restart every healthy process.
- Redis is not required by the API: it still accepts work and limits requests per process.
- The answers name no reason. Logs do: `Dependency is unavailable` appears once per outage, with the cause.
- Results are shared for 2 seconds, so calling the public endpoint often puts no load on the database.

## Security

- `/metrics` does not exist on the public port. On its own port it is limited to this machine, or needs the token.
- Labels come from fixed lists or from code: route templates, not URLs; error codes, not messages. Tests check that IDs, input, credentials and addresses do not appear.
- Metrics still reveal traffic volume, failure rates and routes. Treat them as internal.
- The token travels unencrypted over HTTP. Between machines, use a private network.
- Prometheus has no login and is bound to `127.0.0.1`. Grafana requires one: no anonymous access, no sign-up, no default password.

## Cardinality

With about 45 API routes, an API process has at most a few thousand series, and a worker about 330. Growth comes only from code: new routes, error codes, connectors or queues. A label must have a small, fixed set of values, and a test fails when a new label is added.

## Limitations

- No notifications. See [ALERTING.md](ALERTING.md#notifications).
- No tracing across processes. `requestId` links the log lines of a request to its jobs.
- Logs go to stdout and are not collected.
- Thresholds are not based on measured load. That is Phase 9.
- Numbers per organization are not available as metrics.
- Prometheus stores data on one machine, without a backup.
- The frontend is not monitored.
