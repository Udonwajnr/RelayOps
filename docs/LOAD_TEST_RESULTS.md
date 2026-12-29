# Load test results

Measured in December 2026 as described in [PERFORMANCE_TESTING.md](PERFORMANCE_TESTING.md): one laptop, API and worker with 0.5 processors and 512 MB each, 10 users without pauses. These numbers compare versions of the code with each other. **They do not predict production**, where network, database and processors differ.

The raw data is in `scripts/benchmark/results/`.

## Before and after Phase 9

Old and new code took turns three times. The table shows medians of the three runs. There were no errors.

| Scenario | Requests/s | Median ms | p95 ms | API processor time per request |
| --- | --- | --- | --- | --- |
| Organizations | 138.5 → **190.6** | 77 → 22 | 190 → 110 | 3.5 → 2.5 ms |
| Jobs | 140.3 → **183.5** | | 182 → 114 | 3.4 → 2.7 ms |
| Integrations | 147.8 → 164.5 | | 183 → 176 | 3.4 → 3.0 ms |
| Dashboard | 86.2 → 99.6 | | 792 → 695 | 5.5 → 4.8 ms |
| Request through an integration | 76.5 → 82.0 | | 215 → 245 | 6.4 → 5.9 ms |
| Login | 1.5 → 1.5 | | 8,608 → 7,015 | 323 → 317 ms |
| Webhook | 104 → 93 | | | |

Reading the table:

- **Clearly better:** organizations and jobs.
- **Somewhat better:** integrations and dashboard.
- **No reliable change:** requests through an integration, where p95 and p99 got worse within the spread of the runs, and webhooks, where the ranges of old and new overlap.
- **Login is as slow as before.** bcrypt is expensive on purpose, and half a processor does about 1.5 per second. What changed is its effect on others: the longest pause of the event loop fell from **1,066 to 96 ms**, so one login no longer stops everybody.

With mixed traffic at a fixed 40 requests per second, p95 fell from 1,735 to 381 ms and p99 from 2,247 to 879 ms. This scenario varied a lot between runs, so take the direction and not the size.

Memory of the API rose by about 10 MB because of the worker thread for passwords.

## Database

The largest organization in the test has 200,000 jobs, integration executions and workflow executions.

| Query | Before | After |
| --- | --- | --- |
| Jobs of one queue | 220 ms | 0.05 ms |
| Integration executions with a rare status | 255 ms | 0.46 ms |
| Workflow executions with a rare status | 67 ms | 0.38 ms |
| Failed jobs | 16.8 ms | 1.4 ms |
| Queue health, large organization | 67–100 ms | unchanged |

### Why the indexes were not used

An index on the status existed for jobs, and PostgreSQL ignored it. The reason is row-level security: a condition may run before the policy only if its function is marked `LEAKPROOF`, since it could otherwise reveal hidden rows. The comparison of enum values is not. PostgreSQL therefore read all rows of the organization and compared afterwards.

The solution has two steps. A function that runs with its owner's rights, checks the declared organization itself and returns **only IDs** finds the rows by index. A second, ordinary query under row-level security loads them. A mistake in the function could therefore reveal an ID, but no content.

The three new indexes take 17, 22 and 27 MB for the test data.

### Fewer statements per request

| Request | Before | After |
| --- | --- | --- |
| Organizations | 9.3 | 6.3 |
| Integrations | 10.5 | 6.8 |
| Jobs | 10.0 | 6.3 |
| Dashboard | 11.6 | 7.6 |
| Request through an integration | 17 | 13 |

Checking session and membership takes one statement each instead of a transaction with several.

## Queue

The worker finishes about 30 jobs per second with half a processor. In the first measurement, 181 webhooks per second arrived for 15 s; the 2,413 waiting jobs were done after 76 s. The API accepts events faster than one worker processes them, so a backlog after a peak is normal. Nothing is lost, it only takes longer.

## Endurance

Mixed traffic at 40 requests per second for 10 minutes: 23,988 requests, **no errors**, and no job left waiting at the end. 13 planned requests were not sent because all users were busy. Median 14 ms, p95 268 ms, p99 1,616 ms, longest 7.4 s. Images were being scanned on the same laptop during a part of the run, so the slowest requests may be exaggerated.

| | After 1 minute | Middle | End |
| --- | --- | --- | --- |
| API memory | 80–128 MB | 98 MB | 98 MB |
| Worker memory | 87 MB | 89 MB | 89 MB |

Memory settles and does not grow, and the number of database connections stayed at its limit of 10 per process. Ten minutes show no fast leak. They do not rule out a slow one.

## Bottlenecks that remain

1. **Processor time.** The API spends about 20 percent on Prisma and 21 percent on garbage collection; the worker 25 and 23 percent. More instances help more than further tuning.
2. **Logins** at 1.5 per second and half a processor. More processor time is the only honest solution; weaker hashing is not.
3. **Queue health** counts all retained jobs. If organizations keep hundreds of thousands, it needs a counter table.

## What was tried and discarded

- **Four threads for passwords.** Node.js reports the processors of the host, 10, and not the container's limit of 0.5. Four threads shared half a processor and needed 500 ms per check instead of 304. The number of threads now follows the limit of the container.
- **The first comparison** was made while tests were running and the laptop slept in between. It was thrown away.
