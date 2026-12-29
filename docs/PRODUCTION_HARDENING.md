# Production hardening

What protects RelayOps when something fails or somebody attacks it, and what was done to prove it. Findings are in [SECURITY_AUDIT.md](SECURITY_AUDIT.md), gaps in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Failure simulation

"Test" is an automated test against real PostgreSQL and Redis. "Drill" is `node scripts/benchmark/cli.js failures`, which kills containers while events arrive.

| Failure | Expected | Observed | How |
| --- | --- | --- | --- |
| PostgreSQL unavailable | 503 without details; recovers without restart | As expected. Before Phase 9 it was 500 | Test, drill |
| All connections in use | Requests wait at most 5 s, then 503 | As expected | Test |
| Redis unavailable | API answers and accepts jobs; nothing runs; limits count per process | As expected | Test, drill |
| Redis loses a job | The job is found in PostgreSQL and runs | As expected, within two to three minutes | Test |
| Worker killed | GET runs again; other requests end as `OUTCOME_UNKNOWN`; a job that kills every worker is given up | As expected | Test, drill |
| External service too slow | The request ends at its time limit and is recorded | As expected | Test |
| External service answers 500 | GET is repeated with growing pauses, others are not | As expected | Test |
| Invalid JSON from outside | Recorded as an error, no crash | As expected | Test |
| Very large response | Reading stops at the limit | As expected | Test |
| Large webhook | 413 above 1 MB, nothing stored | As expected | Test |
| Invalid, old or missing signature | Refused and recorded, starts nothing | As expected | Test |
| Expired credential | Not sent; the request fails with a clear code | As expected | Test |
| Many logins at once | Others keep getting answers; surplus is refused with 503 | As expected. Before Phase 9 the API stood still | Test, load test |
| Same event sent several times at once | Starts one run | As expected | Test |

### The drill

500 signed events were sent while the worker, then Redis, then PostgreSQL were killed and started again.

| | |
| --- | --- |
| Accepted with 202 | 433 |
| Refused with an error, so the sender would repeat them | 67 |
| Accepted events found in the database | 433 |
| Accepted events without a job | 0 |
| Jobs completed | 866 of 866 |
| Workflow runs succeeded | 433 of 433 |

**No accepted event was lost.** The 67 others were refused openly and not lost silently.

## Limits

| What | Limit |
| --- | --- |
| Time to send the headers, the whole request | 20 s, 30 s |
| Waiting for a database connection | 5 s |
| One database statement or idle transaction of the API | 30 s |
| Database connections per process | `DATABASE_POOL_MAX`, 10 |
| Password checks that wait | 20, then 503 `OVERLOADED` |
| Failed logins per account | `AUTH_ACCOUNT_RATE_LIMIT_MAX`, 30 in 15 minutes |

Other rate limits are in [API_DESIGN.md](API_DESIGN.md).

When setting `DATABASE_POOL_MAX`, count all processes: two API instances and one worker with 10 each need 30 connections, and a few more for migrations.

## Checks on every build

The pipeline runs linting, all tests, `npm audit` for the packages that are shipped, and starts the images. The tests include the separation of organizations for **every** route, and the properties that keep the API responsive.

## Before launch

1. Limit the requests that workflows make per organization, and stop workflows that start themselves. Until then, registration should not be open to strangers.
2. Send alerts somewhere.
3. Repeat the load test on the hosting platform, with its database.
4. Practise restoring a backup with the database provider's tools.
5. Have somebody else review the security.
