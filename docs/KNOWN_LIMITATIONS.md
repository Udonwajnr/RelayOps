# Known limitations

What RelayOps does not do, or not well enough, on 2026-12-29. Ordered by importance within each part.

## Before opening registration to the public

| Limitation | Effect | Possible solution |
| --- | --- | --- |
| Workflows have no request limit per organization | One organization can send unlimited requests to others through RelayOps, and use up the workers | Count requests per organization in Redis, delay the job when the limit is reached |
| A workflow can start itself through its own webhook | It repeats without end until someone deactivates it | Pass on a depth header and refuse events beyond a depth |
| Workers are shared fairly by job, not by organization | A large backlog of one delays all others | BullMQ groups or a queue per organization |
| Email addresses are not verified, and passwords cannot be reset | See [SECURITY.md](SECURITY.md#no-email-by-decision) | An email provider |
| Alerts reach nobody | Prometheus and Grafana show them, but do not send them | Alertmanager with a destination |

## Data

- Integration executions, the list of workflow executions, webhook events and invitations are never deleted. Only the *data* of workflow executions is erased, and finished jobs are deleted, after `JOB_RETENTION_DAYS`.
- Queue health counts all retained jobs of an organization. With 200,000 jobs this takes about 70 ms in the database.
- Backups are the database provider's task. Restoring was tested with `pg_dump` on a local copy only.

## Behaviour under failure

- Jobs run **at least once**. After a crash, a GET may be sent again. A request that may have had an effect is not repeated and ends as `OUTCOME_UNKNOWN`.
- A job that uses up its queue attempts during a database outage continues only after the next check for lost jobs, about two to three minutes later.
- Without Redis, the API still accepts jobs and events, but nothing runs. Rate limits then count per process.
- Someone who knows an email address can block its login for up to 15 minutes with 30 wrong passwords. Open sessions continue.

## Security

- API and worker use the same database role. Code running in the API could therefore call the worker's functions that cross organizations.
- The frontend's content security policy allows inline scripts, because pages are static.
- A webhook whose event ID is in an unsigned header can be repeated by someone who captured it. Use an ID in the body, or a signature with a timestamp.
- Changes to settings, members and credentials are logged for operators, but organizations have no audit log.
- There was no independent security review.

## Not verified

- Nothing has run on Render, Neon, Upstash or Vercel yet.
- No real sender (GitHub, Slack, Paystack) has sent a webhook. Their signature formats are tested with examples.
- Load was tested on one laptop with one API and one worker instance, never with several, and never for longer than 10 minutes.
