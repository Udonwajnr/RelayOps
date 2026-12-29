# Engineering Roadmap

RelayOps is built in small phases. A phase is done when its exit criteria are verified, not when its code is written. The phases have no dates, because team size and priorities are not settled.

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Architecture and backend foundation | Implemented |
| 2 | Database, authentication and organizations | Implemented |
| 2.1 | MVP remediation: no email, invitations, Redis limits, audit | Implemented |
| 3 | API integration engine | Implemented |
| 4 | Background processing with BullMQ | Implemented |
| 5 | Workflow definitions, execution and triggers | Implemented |
| 6 | Frontend application | Implemented |
| 7 | Monitoring and observability | Implemented, awaiting review |
| 8 | CI/CD and production deployment | Implemented, **not deployed** |
| 9 | Performance, security and hardening | Not started |
| 10 | Marketing website | Not started |

Triggers, the original scope of Phase 6, were delivered in Phase 5. The project skills in `.claude/skills/` hold the design and quality rules.

## Phase 1: Foundation

Delivered: the four documents in `docs/`, and the Express foundation in `backend/`. Automated tests cover configuration, routing, errors, logging, security middleware and shutdown, and also start the real server process.

## Phase 2: Database, authentication and organizations

This phase combines the original Phase 2 (data layer) and most of Phase 3 (authentication).

Delivered:

- First migration, with row-level security and a restricted database user
- Register, login, refresh rotation with reuse detection, logout, current user
- Organizations, members, invitations, and the roles `OWNER`, `ADMIN` and `MEMBER`
- Request validation, and a stricter rate limit on login and registration

**Exit criteria, covered by tests against a real PostgreSQL:** queries without a context return nothing; cross-organization reads and writes fail, even without a filter; reusing a refresh token revokes the session; every role is tested against every organization permission.

## Phase 2.1: MVP remediation

The MVP will run on free hosting without an email provider. Email verification, password reset and invitation emails were **dropped**, not postponed. [SECURITY.md](SECURITY.md#no-email-by-decision) lists the consequences.

Delivered: listing, resending and cancelling invitations; invitation links; Redis-backed rate limits with an explicit single-instance mode; fixes for the high audit findings; one Git repository.

## Phase 3: API integration engine

Delivered: connector architecture with three connectors, integrations, encrypted credentials with key rotation, the guarded HTTP client, execution history, and signed webhook intake with duplicate detection.

**Exit criteria, covered by tests:** internal addresses are unreachable, including through DNS and redirects; credentials do not appear in responses, logs or history; unsigned, stale and repeated webhooks are handled; organizations cannot reach each other's data.

## Phase 4: Background processing

Delivered: a separate worker process; four queues; background, delayed and recurring executions; cancellation; job history and queue health endpoints; recovery after crashes and Redis outages; maintenance tasks.

**Exit criteria, covered by tests with real PostgreSQL and Redis:** stopping the worker or Redis loses no accepted work; requests other than GET are never sent twice; organizations cannot see or cancel each other's jobs.

Not delivered: `GET /health/ready` moved to Phase 7. Outbound webhook delivery has no service to build on.

## Phase 5: Workflows

Delivered: drafts, validation, publishing and immutable versions; HTTP, condition, transform and delay steps; references between steps; manual, webhook and schedule triggers; cancellation, time limits, recovery after crashes, and execution history. See [WORKFLOW_ENGINE.md](WORKFLOW_ENGINE.md).

**Exit criteria, covered by tests with real PostgreSQL and Redis:** published versions cannot change; concurrent edits return 409; a repeated webhook delivery or schedule tick starts one execution; requests other than GET are never sent twice; organizations cannot reach each other's workflows.

Not delivered: loops over lists, parallel steps, sub-workflows, notifications on failure, restarting a failed execution, and an endpoint that lists versions.

## Phase 6: Frontend

Delivered: sign-in and sessions, organizations, overview, workflows with a visual editor, integrations with credentials and webhooks, execution history, team and settings. See [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md).

**Exit criteria, covered by tests and checked in a browser against the API:** a workflow can be built, saved, loaded, published, activated and run without writing JSON; everything the editor saves passes the API's own schema; members see no controls that they may not use; no page scrolls sideways at 375 px.

Not delivered, because the API has no support: see [What the API does not offer yet](FRONTEND_ARCHITECTURE.md#what-the-api-does-not-offer-yet).

## Phase 7: Monitoring and observability

Delivered: metrics for requests, workflows, jobs, queues, dependencies and processes on a separate port; `/health/live` and `/health/ready`; health of the worker; Prometheus and Grafana as an optional Compose project; four dashboards; 13 alert rules with tests. See [OBSERVABILITY.md](OBSERVABILITY.md).

**Exit criteria, covered by tests and checked with a running stack:** counts match the database; retries and repeated deliveries count once; metrics hold no identifiers and are not reachable through the public port; alerts fire when a worker, Redis or PostgreSQL fails.

Not delivered: notifications, because there is no channel to send to.

## Phase 8: CI/CD and production deployment

Delivered: images for the API, worker, migrations and frontend; a Jenkins pipeline; a hosted configuration (Vercel, Render, Neon, Upstash) and a single-host one; deployment, verification and rollback scripts; startup checks for the schema and for encrypted connections; backend linting. See [DEPLOYMENT.md](DEPLOYMENT.md) and [CI_CD.md](CI_CD.md).

**Exit criteria, checked locally:** the pipeline runs in a real Jenkins up to the release stage; the single-host stack starts, reports each outage and recovers; a failed release is rolled back, tested against an imitation of Render's API; a database dump was restored.

Open: nothing has run on the hosting platforms. That needs accounts, a repository with a remote, and a domain.

## Phase 9: Hardening

Delivered: a benchmark system with k6; measured improvements to requests and queries; password checks outside the event loop; login limits per account; time limits for requests and the database; 503 during outages; a content security policy; tests of the separation of organizations for every route; a failure drill; a dependency audit in the pipeline. See [LOAD_TEST_RESULTS.md](LOAD_TEST_RESULTS.md), [SECURITY_AUDIT.md](SECURITY_AUDIT.md) and [PRODUCTION_HARDENING.md](PRODUCTION_HARDENING.md).

Not delivered: deletion of old executions and webhook events, and service targets. Targets need measurements on the real platform.

## Phase 10: Website

Delivered: home page, features with four detail pages, pricing, about, and contact if an address is configured; demos that follow the product's real rules; a picture of the real editor; drawings and motion without an animation library; sitemap and previews. See [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md#website).

Not delivered: terms of use and a privacy policy, which need the operator's details.

## Not yet scheduled

API keys, audit log, session list, password change while signed in, an OpenAPI description beyond workflows, and OAuth 2.0 authorization flows.

## Known issues

| Issue | Effect | Resolve by |
| --- | --- | --- |
| No email verification or password reset | See [SECURITY.md](SECURITY.md#no-email-by-decision) | Accepted for the MVP |
| Requests made by workflows have no rate limit | One organization can use many worker slots | Before public launch |
| Outbound webhooks do not exist | Customers cannot subscribe to RelayOps events | Not scheduled |
| No concurrency limit per organization | One backlog delays other organizations | Before public launch |
| Old invitations, executions and webhook events are not deleted | Tables grow | Needs a product decision on retention |
| A workflow can start itself through its own webhook | It repeats until someone deactivates it | Before public launch |
| No terms of use or privacy policy | Required in many countries when people register | Before public launch |
| `npm audit` findings in Jest and nodemon, see [SECURITY.md](SECURITY.md#dependencies) | Development tools only | Recheck on their next releases |
| Row-level security setup is untested on hosted PostgreSQL | Role creation may be restricted there | Before the first deployment |
| The execution list reads up to 20 workflows one by one | Organizations with more see a part, and are told so | An organization-wide endpoint |
| Browser checks are not automated | Regressions in layout and dragging are found by hand | Not scheduled |
| Alerts notify nobody | Someone has to look at Prometheus or Grafana | Before public launch |
| Jest needs Node's experimental VM modules flag for ES modules | Prints a warning during tests | Accepted |

The former frontend repository had one commit. It is kept in the root repository as `refs/archive/frontend-main`.
