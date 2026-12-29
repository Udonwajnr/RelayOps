# Alerting

The rules are in `infrastructure/prometheus/rules/relayops.yml`, and their tests in `infrastructure/prometheus/tests/`.

## Notifications

**No alert notifies anyone.** Alerts are visible at http://localhost:9090/alerts, and critical ones as red lines in Grafana. Nothing is sent, because no channel is configured.

To add one, run [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/) next to Prometheus, name it under `alerting:` in `prometheus.yml`, and route `severity: critical` to a channel that someone watches. Then trigger a real alert, for example by stopping the worker, and confirm that the message arrives.

## Changing thresholds

The values are careful guesses, because no load has been measured yet. Edit the rule, adjust its test, then run `./check.sh` and `docker compose kill -s HUP prometheus` in `infrastructure/`. Four thresholds are also drawn in dashboards and must be changed there too: error rate, waiting jobs, oldest unpublished job and memory.

## Alerts

| Alert | Condition | For | Severity |
| --- | --- | --- | --- |
| ApiDown | No API process can be scraped | 1 min | Critical |
| WorkerDown | No worker process can be scraped | 2 min | Critical |
| QueueWithoutWorker | At least one queue has no connected worker | 2 min | Critical |
| RedisUnavailable | A process cannot reach Redis | 1 min | Critical |
| PostgresUnavailable | A process gets no answer from PostgreSQL | 1 min | Critical |
| ApiErrorRateHigh | Over 5% of requests return 5xx, and more than 5 in 5 minutes | 5 min | Critical |
| ApiLatencyHigh | 95th percentile over 1 s, and more than 20 requests in 5 minutes | 10 min | Warning |
| WorkflowFailuresHigh | Over 20% of executions fail, and more than 5 in 15 minutes | 5 min | Warning |
| JobFailuresHigh | Over 10 jobs of a queue failed for good in 15 minutes | 5 min | Warning |
| JobsStalled | Over 2 jobs of a queue lost their worker in 15 minutes | | Warning |
| QueueBacklogHigh | Over 100 jobs wait in a queue | 10 min | Warning |
| JobsNotPublished | A job is recorded, but not in Redis after 60 s | 2 min | Critical |
| MemoryHigh | A process uses more than 512 MB | 10 min | Warning |

One cause can fire several alerts. Start with the dependency, then the process, then the queue.

### ApiDown

Prometheus cannot reach any API process. Check whether the process runs and its last log lines. If the API answers on its public port, only monitoring is affected: see [troubleshooting](MONITORING_SETUP.md#troubleshooting).

### WorkerDown

Requests still work, and jobs are recorded but not run. Nothing is lost. Start a worker, then watch "Oldest unpublished job" fall. If workers crash again, look for `Uncaught exception` in their log.

### QueueWithoutWorker

As above, but seen from Redis. If WorkerDown does not fire as well, the worker runs without a connection to this Redis, or with another `QUEUE_PREFIX`.

### RedisUnavailable

The API still accepts work, but counts rate limits per process. Workers wait and reconnect by themselves. Check that Redis runs, its memory, and `REDIS_URL`. If Redis lost its data, jobs are published again within minutes. See [failure handling](QUEUE_ARCHITECTURE.md#failure-handling).

### PostgresUnavailable

Almost every request fails, and no job can run. Check that PostgreSQL runs, its disk space and its connection limit. If only one process is affected, look at "Queries waiting for a connection": with an exhausted pool, the check times out as well.

### ApiErrorRateHigh

Find the route in the table "Routes", then its log lines with level 50. If all routes fail, suspect PostgreSQL. If it began with a release, consider going back.

### ApiLatencyHigh

Routes that wait for an external service are not included. Compare the event-loop lag (the process is busy, for example with password hashing) with waiting database queries (slow queries, or too small a pool).

### WorkflowFailuresHigh

Look at "Step failures" by error code. `UPSTREAM_*`, `TIMEOUT` and `CONNECTION_FAILED` come from external services, and codes such as `INVALID_REQUEST` from the workflow itself. `INTERNAL_ERROR` is a fault of RelayOps. One organization with a broken workflow can cause this alert: the logs show whose it is.

### JobFailuresHigh

Search the logs for `Job failed permanently`. For background requests the code usually points to the external service. Failed jobs cannot be replayed and must be submitted again.

### JobsStalled

Workers crash, are killed, or are blocked for over 30 seconds. Check restarts, memory and event-loop lag of the workers. The jobs are delivered again.

### QueueBacklogHigh

Jobs arrive faster than workers finish them. If "Active" is at the concurrency limit, add a worker or raise `WORKER_*_CONCURRENCY`. If processing takes longer than usual, an external service may be slow.

### JobsNotPublished

Workers move jobs to Redis every second. Either no worker runs, or it cannot reach Redis or PostgreSQL. Look for `Background task failed` with task `publish-jobs`.

### MemoryHigh

Check "Heap used" over several days. If it keeps rising, suspect a leak: take a heap snapshot before restarting. If it follows traffic, raise the threshold or lower the concurrency.
