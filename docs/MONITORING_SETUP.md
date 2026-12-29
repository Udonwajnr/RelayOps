# Monitoring Setup

Prometheus and Grafana are optional. RelayOps runs the same without them. For the design see [OBSERVABILITY.md](OBSERVABILITY.md).

## Start

The API and the worker run as described in the [README](../README.md). Apply the migrations first (`npm run db:setup` in `backend/`): one of them adds the function behind the workflow counts.

```bash
cd infrastructure
cp .env.example .env        # set GRAFANA_ADMIN_PASSWORD
docker compose up -d
```

| Service | Address | Login |
| --- | --- | --- |
| Grafana | http://localhost:3001 | `admin` and your password |
| Prometheus | http://localhost:9090 | None, this machine only |

Check http://localhost:9090/targets: `relayops-api` and `relayops-worker` should be **up**.

Stop with `docker compose down`. Adding `-v` also deletes the stored metrics and Grafana's users.

This is a separate Compose project from `docker-compose.yml` in the root folder, so nothing here can stop or delete PostgreSQL or Redis.

## Settings

Backend, in `backend/.env`. All have defaults.

| Variable | Default | Meaning |
| --- | --- | --- |
| `METRICS_ENABLED` | `true` | `false` closes the metrics port. The public health endpoints stay. |
| `METRICS_HOST` | `127.0.0.1` | IP address to listen on. Any other address requires a token. |
| `API_METRICS_PORT`, `WORKER_METRICS_PORT` | 9464, 9465 | Must differ for each process on one machine |
| `METRICS_TOKEN` | None | At least 16 characters. Generate with `openssl rand -hex 32`. |

Monitoring, in `infrastructure/.env`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `GRAFANA_ADMIN_PASSWORD` | None, required | Read only when the Grafana volume is new |
| `METRICS_TOKEN` | Empty | Same value as in the backend |
| `GRAFANA_PORT`, `PROMETHEUS_PORT` | 3001, 9090 | On `127.0.0.1` |
| `PROMETHEUS_RETENTION`, `PROMETHEUS_RETENTION_SIZE` | `15d`, `2GB` | Whichever is reached first |

To change the Grafana password later: `docker compose exec grafana grafana cli admin reset-admin-password <new password>`.

### Targets and scrape interval

Addresses are in `infrastructure/prometheus/targets/`. Add one line for each further process. Prometheus notices changes by itself.

`host.docker.internal` means the machine that runs Docker. Inside a container, `localhost` is the container itself.

- **Docker Desktop** (macOS, Windows): works with `METRICS_HOST=127.0.0.1`.
- **Linux**: containers reach the host through the Docker bridge, not through loopback. Set `METRICS_HOST` to the bridge address (usually `172.17.0.1`) or `0.0.0.0`, and set `METRICS_TOKEN`. This has not been tested.
- **API and worker in containers**: put them on the same network, use their service names as targets, and set `METRICS_HOST=0.0.0.0` with a token.

The interval is `scrape_interval` in `prometheus.yml`. If you change it, change `timeInterval` in Grafana's data source as well. Then:

```bash
./check.sh
docker compose kill -s HUP prometheus
```

`check.sh` validates the configuration and the rules, and runs the tests of the alerts.

## Resources

| | Limit in Compose | Seen in a short test with 2 targets |
| --- | --- | --- |
| Prometheus | 512 MB | About 70 MB |
| Grafana | 768 MB | About 400 MB |

The images take about 2.3 GB of disk, and metrics at most `PROMETHEUS_RETENTION_SIZE`. More targets need more memory.

## Dashboards

In Grafana under **Dashboards → RelayOps**. Every panel has a description behind its ⓘ.

| Dashboard | Look here when |
| --- | --- |
| API performance | Users report slow or failing pages |
| Workflow executions | Workflows fail or take long. Step failures are listed by error code. |
| Background jobs and queues | Work starts late or not at all |
| Infrastructure health | Something is down, or a process uses too much memory or CPU |

Reading them:

- "No data" means that nothing was measured, for example without traffic. It does not mean 0.
- Red dashed lines are alert thresholds. Red vertical lines mark critical alerts.
- To investigate one execution, take its time range from the dashboard and search the logs for its ID.

The files in `infrastructure/grafana/dashboards/` are the source, and the browser cannot overwrite them. To change one, edit a copy in Grafana, export its JSON, and replace the file. A backend test fails if a panel uses a metric that does not exist.

## Troubleshooting

| Problem | Cause and solution |
| --- | --- |
| Target down, "connection refused" | The process is not running, or listens on another port. Look for `Metrics server listening` in its log. |
| Target down, "401" | `METRICS_TOKEN` differs. After changing it, run `docker compose up -d --force-recreate prometheus`: Compose does not notice this change by itself. |
| Log: `Metrics server failed` with `EADDRINUSE` | Two processes share a port, for example two workers. Give one another `WORKER_METRICS_PORT`. |
| Log: `Platform metrics are unavailable`, source `database counts` | The migration is missing. Run `npm run db:setup`. |
| Queue panels are empty | The API has no `REDIS_URL`, or Redis is down |
| All panels are empty | Check the time range, then the targets page |
| Grafana refuses the password | It was set when the volume was created. Reset it as shown above. |
| Compose stops with "Set it in infrastructure/.env" | `GRAFANA_ADMIN_PASSWORD` is missing |

## Production

This setup is for one machine and has not been run in production. Before relying on it:

- Set `METRICS_TOKEN`, and keep the metrics ports on a private network.
- Put Grafana behind HTTPS. Do not publish Prometheus.
- Add a notification channel, see [ALERTING.md](ALERTING.md#notifications).
- Monitor the monitoring: if this machine fails, no alert fires.
- Back up the volumes if the history matters.
