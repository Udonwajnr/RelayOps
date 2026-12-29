# Performance testing

How to measure RelayOps and get numbers that can be compared. The results are in [LOAD_TEST_RESULTS.md](LOAD_TEST_RESULTS.md).

## Commands

From the root of the repository, with Docker running:

```sh
node scripts/benchmark/cli.js setup                       # builds, starts and fills the test system
node scripts/benchmark/cli.js run before                  # all scenarios, results/before.json
node scripts/benchmark/cli.js run before login webhook    # only some
node scripts/benchmark/cli.js update                      # rebuilds API and worker, keeps the data
node scripts/benchmark/cli.js run after
node scripts/benchmark/cli.js compare before after
node scripts/benchmark/cli.js failures                    # kills services under load
node scripts/benchmark/cli.js down                        # removes the test system and its data
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `DURATION` | `15s` | Length of a scenario |
| `VUS` | 10 | Users who send without pause |
| `RATE` | 40 | Requests per second of the `mixed` scenario |
| `BENCHMARK_CPUS` | 0.5 | Processors for the API and for the worker, set at `setup` or `update` |

## The test system

It is a separate Compose project, `relayops-benchmark`, with its own PostgreSQL and Redis. Development data is never touched.

- API and worker are the production images, each with 0.5 processors and 512 MB. That matches the smallest paid instance at Render.
- 20 organizations with a user, an integration, a webhook and workflows each. One has 200,000 jobs, integration executions and workflow executions, the others 5,000.
- [k6](https://k6.io) runs in the same Docker network.
- The external service is a small local server. RelayOps refuses private addresses, and no setting changes that, so the server has an address that counts as public but exists only in this network.
- Rate limits are raised, because all load comes from one address.

## Scenarios

| Name | What a user does |
| --- | --- |
| `login` | Signs in, again and again |
| `organizations` | Lists organizations, opens one, lists members |
| `integrations` | Lists and opens integrations, lists executions, also by status |
| `jobs` | Lists jobs, by status and by queue, and reads the queue health |
| `dashboard` | Sends the requests of the overview page at once |
| `execute` | Runs a request through an integration |
| `webhook` | Sends signed events that start a workflow |
| `workflow` | Starts a workflow |
| `mixed` | Mostly reads, with logins, events, runs and requests, at a **fixed** rate |

All except `mixed` send as fast as they get answers. They show the maximum, at which latency is always high. `mixed` shows how latency behaves at a known load.

Recorded for each: requests per second, average, median, p95, p99, errors, processor time and memory of API and worker, event loop delay, statements per request, slowest statements, and how long the worker needs to finish what was created.

## Getting comparable numbers

One run before and one after a change is **not enough**. On a laptop, the same code varied by 10 to 20 percent between runs. A first comparison in Phase 9 even had the wrong sign, because tests were running at the same time.

- Do nothing else on the machine. On macOS, prevent sleep with `caffeinate -i`.
- Alternate old and new code at least three times and compare medians. Differences smaller than the spread within one version mean nothing.
- Look at processor time per request too. It varies less than requests per second.
- Never compare numbers from different machines.

## In the pipeline

Load tests do not run in Jenkins, because timings on shared agents would fail at random. What runs there are tests of the properties behind the results: password checks leave the event loop free, thread pools respect the container's limit, overload is refused, and a full connection pool gives 503.
