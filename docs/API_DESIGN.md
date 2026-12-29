# API Design

Conventions for the RelayOps HTTP API, and a reference for the endpoints that exist. Sections marked **Planned** describe future endpoints.

## Implemented endpoints

| Method and path | Access | Success |
| --- | --- | --- |
| `GET /health`, `GET /health/live` | Public | 200 |
| `GET /health/ready` | Public | 200, or 503 `NOT_READY` |
| `GET /health/details` | `METRICS_TOKEN` as bearer token | 200, 401, or 404 if no token is configured |
| `GET /api/v1` | Public | 200 |
| `POST /api/v1/auth/register` | Public | 201 |
| `POST /api/v1/auth/login` | Public | 200 |
| `POST /api/v1/auth/refresh` | Refresh cookie | 200 |
| `POST /api/v1/auth/logout` | Refresh cookie, optional | 204 |
| `GET /api/v1/auth/me` | Signed in | 200 |
| `POST /api/v1/organizations` | Signed in | 201 |
| `GET /api/v1/organizations` | Signed in | 200, paginated |
| `GET /api/v1/organizations/:id` | Member | 200 |
| `PATCH /api/v1/organizations/:id` | Admin | 200 |
| `GET /api/v1/organizations/:id/members` | Member | 200, paginated |
| `PATCH /api/v1/organizations/:id/members/:memberId` | Admin | 200 |
| `DELETE /api/v1/organizations/:id/members/:memberId` | Admin, or the member themselves | 204 |
| `POST /api/v1/organizations/:id/invitations` | Admin | 201 |
| `GET /api/v1/organizations/:id/invitations` | Admin | 200, paginated |
| `POST /api/v1/organizations/:id/invitations/:invitationId/resend` | Admin | 200 |
| `DELETE /api/v1/organizations/:id/invitations/:invitationId` | Admin | 204 |
| `POST /api/v1/invitations/accept` | Signed in, invited email | 200 |
| `GET /api/v1/connectors` | Signed in | 200 |
| `POST /api/v1/organizations/:id/integrations` | Admin | 201 |
| `GET /api/v1/organizations/:id/integrations` | Member | 200, paginated |
| `GET /api/v1/organizations/:id/integrations/:integrationId` | Member | 200 |
| `PATCH /api/v1/organizations/:id/integrations/:integrationId` | Admin | 200 |
| `DELETE /api/v1/organizations/:id/integrations/:integrationId` | Admin | 204 |
| `PUT .../integrations/:integrationId/credentials` | Admin | 200 |
| `DELETE .../integrations/:integrationId/credentials` | Admin | 204 |
| `POST .../integrations/:integrationId/test` | Admin | 200 |
| `POST .../integrations/:integrationId/execute` | Admin | 201, or 200 if replayed |
| `POST .../integrations/:integrationId/jobs` | Admin | 202, or 200 if replayed |
| `POST .../integrations/:integrationId/schedules` | Admin | 201 |
| `GET /api/v1/organizations/:id/schedules` | Member | 200, paginated |
| `DELETE /api/v1/organizations/:id/schedules/:scheduleId` | Admin | 204 |
| `GET /api/v1/jobs?organizationId=` | Member | 200, newest first |
| `GET /api/v1/jobs/:jobId?organizationId=` | Member | 200 |
| `POST /api/v1/jobs/:jobId/cancel?organizationId=` | Admin | 200 |
| `GET /api/v1/queues/health?organizationId=` | Member | 200 |
| `GET /api/v1/organizations/:id/executions` | Member | 200, newest first |
| `GET /api/v1/organizations/:id/executions/:executionId` | Member | 200 |
| `POST /api/v1/organizations/:id/webhooks` | Admin | 201 |
| `GET /api/v1/organizations/:id/webhooks` | Admin | 200, paginated |
| `GET`, `PATCH`, `DELETE /api/v1/organizations/:id/webhooks/:webhookId` | Admin | 200, 200, 204 |
| `GET .../webhooks/:webhookId/events` | Admin | 200, newest first |
| `GET .../webhooks/:webhookId/events/:eventId` | Admin | 200 |
| `GET .../webhooks/:webhookId/deliveries` | Admin | 200, newest first |
| `POST /hooks/:token` | Valid signature | 202 |
| `POST /api/v1/workflows?organizationId=` | Admin | 201 |
| `GET /api/v1/workflows?organizationId=` | Member | 200, paginated |
| `GET /api/v1/workflows/:workflowId?organizationId=` | Member | 200 |
| `PATCH`, `DELETE /api/v1/workflows/:workflowId?organizationId=` | Admin | 200, 204 |
| `POST /api/v1/workflows/:workflowId/duplicate?organizationId=` | Admin | 201 |
| `POST /api/v1/workflows/:workflowId/publish?organizationId=` | Admin | 200 |
| `POST .../workflows/:workflowId/activate`, `.../deactivate` | Admin | 200 |
| `POST .../workflows/:workflowId/execute` | Admin | 202, or 200 if replayed |
| `GET .../workflows/:workflowId/executions` | Member | 200, newest first |
| `GET /api/v1/workflow-executions/:executionId?organizationId=` | Member | 200 |
| `POST /api/v1/workflow-executions/:executionId/cancel?organizationId=` | Admin | 200 |

"Admin" includes owners. Signed-in requests send `Authorization: Bearer <accessToken>`.

`GET /health` and `/health/live` report that the process can answer HTTP requests, and check nothing else. `GET /health/ready` reports whether it can do its work, which needs PostgreSQL but not Redis. Use the first to restart a process, the second to route traffic, and never the reverse. All are unversioned, not rate limited and not logged, and none says what is wrong.

`GET /health/details` is for the check after a deployment. It returns `version`, `dependencies` (`postgresql`, `redis`), `workers` (live workers per queue, or `null` if they cannot be counted), `metrics` (`available`, `unavailable`, `disabled`) and `clientAddress`, the address that rate limits use for this caller. It answers 200 whenever it can report, also about problems.

`GET /metrics` is not part of this API. It is served on a separate, internal port together with the same health endpoints. See [OBSERVABILITY.md](OBSERVABILITY.md#health-endpoints).

### Authentication endpoints

**Register** takes `email`, `password` and `name`. **Login** takes `email` and `password`. Both, and **refresh**, return the same shape and set the refresh cookie:

```json
{
  "data": {
    "user": { "id": "...", "email": "ada@example.com", "name": "Ada", "createdAt": "..." },
    "accessToken": "...",
    "expiresIn": 900
  }
}
```

- Passwords need at least 12 characters and at most 72 bytes, and must not contain the email address.
- Email addresses are trimmed and compared in lower case.
- Refresh and logout take no body. They read the `relayops_refresh` cookie, so browsers must send credentials.
- `GET /auth/me` returns the `user` object in `data`.

### Organization endpoints

Create takes `name` and `slug`. Update takes either or both. A slug has 3 to 50 lower-case letters, digits and single hyphens. Responses include the caller's role:

```json
{ "data": { "id": "...", "name": "Acme", "slug": "acme", "role": "OWNER", "createdAt": "...", "updatedAt": "..." } }
```

A member looks like this. `id` is the membership ID used in member paths, not the user ID:

```json
{ "id": "...", "role": "MEMBER", "joinedAt": "...", "user": { "id": "...", "name": "Ada", "email": "ada@example.com" } }
```

Changing a member takes `role`: `OWNER`, `ADMIN` or `MEMBER`.

### Invitation endpoints

Creating takes `email` and an optional `role` (`ADMIN` or `MEMBER`, the default):

```json
{
  "data": {
    "id": "...", "email": "ada@example.com", "role": "MEMBER", "status": "PENDING",
    "expiresAt": "...", "createdAt": "...",
    "token": "...", "url": "https://app.example.com/invitations/accept#token=..."
  }
}
```

- **`token` and `url` are returned once.** RelayOps sends no email, so the inviter passes the link on. The token is in the URL fragment, which browsers do not send to servers. The frontend accepts it at `/invitations/accept`.
- An invitation is valid for 7 days and works once. The accepting account must have the invited email address.
- **Resend** returns a new link and expiry, and the old link stops working. Inviting the same address again has the same effect.
- **Cancel** removes the invitation.
- The list contains open invitations, with status `PENDING` or `EXPIRED`, and no tokens.

Accepting takes `token` and returns `{ "data": { "organization": { "id", "name", "slug", "role" } } }`.

### Integration endpoints

Create takes `connector`, `name` and `config`. Update takes any of `name`, `config` and `enabled`; `config` is replaced as a whole. `GET /connectors` returns a JSON Schema for each connector's `config`.

```json
{
  "connector": "rest",
  "name": "Billing API",
  "config": {
    "baseUrl": "https://api.example.com/v2",
    "testPath": "/status",
    "timeoutMs": 10000,
    "retry": { "maxAttempts": 3, "baseDelayMs": 500 }
  }
}
```

Credentials are set separately and never returned. The integration shows only `credentials.type`, `configured`, `updatedAt` and `expiresAt`.

| `type` | Other fields |
| --- | --- |
| `NONE` | |
| `API_KEY` | `name`, `value`, `in` (`header` or `query`) |
| `BEARER` | `token` |
| `BASIC` | `username`, `password` |
| `OAUTH2` | `accessToken`, optional `refreshToken`, `clientId`, `clientSecret`, `expiresAt` |

Revoking credentials keeps the type, so executions are refused until new ones are set. Changing the base URL to another origin also erases them.

Execute takes `method`, `path`, and optional `query`, `headers` and `body`, and accepts an `Idempotency-Key` header:

```json
{
  "data": {
    "execution": { "id": "...", "status": "SUCCEEDED", "httpStatus": 200, "attempts": 1, "durationMs": 184, "error": null },
    "response": { "status": 200, "headers": { "content-type": "application/json" }, "data": {} }
  },
  "meta": { "replayed": false }
}
```

**A failing external service still gives 201.** Check `execution.status`. The codes are in [INTEGRATION_ENGINE.md](INTEGRATION_ENGINE.md#results). Executions can be filtered by `integrationId` and `status`.

### Webhook endpoints

Create takes `integrationId`, `name`, `verification` and an optional `signingSecret` of at least 16 characters. The response contains `path`, to be added to the API's address, and the secret if one was generated. **Both are shown once.** Settings are explained in [WEBHOOK_ARCHITECTURE.md](WEBHOOK_ARCHITECTURE.md#signature-verification).

Update takes any of `name`, `enabled`, `verification` and `signingSecret`. Events can be filtered by `status`, and deliveries by `outcome`. An event's `body` appears only in its detail view.

### Background job endpoints

**Submit** takes the same request as execute, and an optional `runAt`. It accepts `Idempotency-Key` and counts towards the execution rate limit:

```json
{ "request": { "method": "GET", "path": "/reports" }, "runAt": "2027-01-15T08:00:00Z" }
```

The answer is 202 with the job. Follow it with `GET /jobs/:jobId`:

```json
{
  "data": {
    "id": "...", "queue": "integration-executions", "type": "integration.execute", "status": "FAILED",
    "integrationId": "...", "webhookEventId": null, "executionId": "...", "scheduleId": null,
    "workflowExecutionId": null,
    "attempts": 5, "maxAttempts": 5,
    "error": { "code": "UPSTREAM_ERROR", "message": "The service reported an internal error" },
    "requestedById": "...", "requestId": "...",
    "createdAt": "...", "scheduledFor": "...", "startedAt": "...", "finishedAt": "..."
  }
}
```

- **`organizationId` is required in the query** of `/jobs`, `/queues`, `/workflows` and `/workflow-executions`, because these paths do not contain it. Membership is checked as everywhere else, and a job of another organization gives 404.
- `status` is `QUEUED`, `ACTIVE`, `COMPLETED`, `FAILED` or `CANCELLED`. A job waiting for its next attempt is `QUEUED`, with the last `error`.
- The list can be filtered by `status`, `queue`, `type` and `integrationId`.
- Only `QUEUED` jobs can be cancelled. Others give 409 `JOB_NOT_CANCELLABLE`, and so do jobs of a workflow: cancel the workflow execution instead.
- `error.code` is an [execution error](INTEGRATION_ENGINE.md#results), an API code such as `INTEGRATION_DISABLED`, `OUTCOME_UNKNOWN` or `WORKER_LOST`. See [BACKGROUND_PROCESSING.md](BACKGROUND_PROCESSING.md#retry-policy).
- The request input is never returned.

**Create schedule** takes `name`, `pattern` (five-field cron), `timezone` (default `UTC`) and `request`. Schedules cannot be edited: delete and create instead.

**Queue health** returns one entry per queue:

```json
{
  "name": "integration-executions", "status": "ok",
  "counts": { "waiting": 0, "active": 1, "delayed": 2, "completed": 40, "failed": 1, "cancelled": 0 }
}
```

`status` is `ok`, `no_workers` or `unavailable` and describes the shared queue. `counts` covers **only this organization's** retained jobs, and is `null` for internal queues. The endpoint answers 200 even if Redis is down.

### Workflow endpoints

The language for `definition` is described in [WORKFLOW_DEFINITION.md](WORKFLOW_DEFINITION.md), and how executions behave in [WORKFLOW_EXECUTION.md](WORKFLOW_EXECUTION.md). [openapi-workflows.json](openapi-workflows.json) has the exact schemas.

Create takes `name`, and optional `description` and `definition`. The answer:

```json
{
  "data": {
    "id": "...", "name": "Welcome customers", "description": null,
    "status": "INACTIVE", "revision": 1, "publishedVersion": null, "hasUnpublishedChanges": true,
    "createdById": "...", "createdAt": "...", "updatedAt": "...",
    "definition": { "schemaVersion": 1, "trigger": { "type": "manual" }, "settings": {}, "steps": [] }
  }
}
```

- `definition` is the draft. Lists omit it, and can be filtered by `status`.
- **Update** takes `revision` and any of `name`, `description` and `definition`, which is replaced as a whole. If someone else changed the workflow since, the answer is 409 `REVISION_CONFLICT`.
- **Publish** freezes the draft as the next version. An optional `revision` ensures that you publish what you have seen. Publishing an unchanged draft does nothing.
- **Activate** connects the trigger of the published version. **Deactivate** disconnects it and lets running executions finish.
- **Duplicate** takes an optional `name`, and copies the draft into a new, inactive workflow.
- **Delete** also cancels unfinished executions. History is kept, but the list under the deleted workflow is no longer reachable.

**Execute** takes an optional `input`, which the workflow sees as `trigger.body`, and accepts `Idempotency-Key`. The workflow must be active. The answer is 202 with an execution to follow:

```json
{
  "data": {
    "id": "...", "workflowId": "...", "version": 3, "trigger": "MANUAL", "status": "FAILED",
    "error": { "code": "UPSTREAM_REJECTED", "message": "...", "stepId": "create_customer" },
    "startedById": "...", "requestId": "...",
    "createdAt": "...", "startedAt": "...", "finishedAt": "...", "deadlineAt": "...",
    "input": { "type": "manual", "body": {} },
    "steps": [
      {
        "id": "create_customer", "type": "http", "status": "FAILED", "attempts": 1,
        "error": { "code": "UPSTREAM_REJECTED", "message": "..." }, "integrationExecutionId": "...",
        "resumeAt": null, "startedAt": "...", "finishedAt": "...", "output": null
      }
    ]
  }
}
```

- `steps`, `input` and `output` appear only in the detail view. **`input` and `output` are omitted for members**, and are `null` once erased.
- The list can be filtered by `status`.
- Cancelling a finished execution gives 409 `EXECUTION_NOT_CANCELLABLE`.

## Authentication flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as PostgreSQL
  B->>A: POST /auth/login
  A->>D: Store hash of refresh token 1
  A-->>B: Access token + cookie (token 1)
  B->>A: Request with access token
  A->>D: Is the session active?
  A-->>B: 200
  Note over B,A: Access token expires after 15 minutes
  B->>A: POST /auth/refresh (token 1)
  A->>D: Mark 1 used, store 2
  A-->>B: New access token + cookie (token 2)
  Note over B,A: Token 1 is presented again later
  A->>D: Revoke the session
  A-->>B: 401
```

| Decision | Reason |
| --- | --- |
| Access token is a 15-minute JWT, checked with a pinned algorithm, issuer and audience | Prevents algorithm confusion and use of tokens made for another purpose |
| The session is also looked up on each request | Logout, disabling a user and theft detection take effect immediately. Costs one indexed query per request. |
| Refresh token is random, stored as a SHA-256 hash | A database leak does not expose usable tokens |
| Reusing a refresh token revokes the session | Reuse means two parties hold it |
| Reuse within 10 seconds returns 409 `REFRESH_CONFLICT` instead | Two browser tabs can refresh at once. No token is issued; the client retries with the new cookie. |
| A session ends 30 days after login, regardless of refreshes | Limits how long a stolen session can last |
| Cookie is `HttpOnly`, `SameSite=Strict`, limited to `/api/v1/auth`, and `Secure` in production | Scripts cannot read it, other sites cannot trigger its use |
| Login gives one answer for an unknown email and a wrong password, and hashes in both cases | Does not reveal which accounts exist |

Registration does reveal that an email is taken, through 409. Hiding that requires email verification, which the MVP does not have. See [SECURITY.md](SECURITY.md#no-email-by-decision).

## Authorization

Roles belong to a membership, so one person can have different roles in different organizations.

| Permission | OWNER | ADMIN | MEMBER |
| --- | :-: | :-: | :-: |
| `organization:read`, `member:read` | ✓ | ✓ | ✓ |
| `organization:update` | ✓ | ✓ | |
| `member:invite`, `member:update`, `member:remove` | ✓ | ✓ | |
| `integration:read`: integrations and execution history | ✓ | ✓ | ✓ |
| `job:read`: jobs, schedules and queue health | ✓ | ✓ | ✓ |
| `job:manage`: cancel jobs, delete schedules | ✓ | ✓ | |
| `integration:manage`, `integration:execute` | ✓ | ✓ | |
| `webhook:manage`, including reading events | ✓ | ✓ | |
| `workflow:read`: definitions, and executions without their data | ✓ | ✓ | ✓ |
| `workflow:manage`, `workflow:execute`, including execution data | ✓ | ✓ | |
| `owner:manage`: create, change or remove an owner | ✓ | | |

- Every route under `/organizations/:id` runs authenticate, validate the ID, check membership, check permission, validate input, in that order.
- **Non-members get 404**, the same as for an organization that does not exist. Members without permission get 403.
- Roles are read from the database on each request and are not in the access token, so changes apply at once.
- Member changes recheck the caller's role inside the transaction.
- Any member may leave. The last owner cannot leave or be demoted (409 `LAST_OWNER`).
- Routes name permissions, not roles. The mapping is in `backend/src/modules/organizations/permissions.js`.

## Versioning

- The major version is in the path: `/api/v1`. It is easy to see in logs, route and test.
- Within a version, changes are additive only: new endpoints, new optional inputs, new response fields. Clients must ignore unknown fields.
- Removing or renaming a field, changing a type or tightening validation requires a new version.
- When `v2` exists, `v1` responses will carry `Deprecation` and `Sunset` headers.
- Operational endpoints such as `/health` are not versioned.

## Responses

Successful responses put the result in `data`:

```json
{ "data": { "id": "..." } }
```

Errors put everything in `error`:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "The requested resource was not found",
    "requestId": "734172b1-eef3-4a31-b297-95737271224f"
  }
}
```

`details` is optional. Clients should branch on `code`; `message` is for people and may change. A response has either `data` or `error`, never both. `204` responses have no body.

### Error codes

| Status | Code | Meaning | State |
| --- | --- | --- | --- |
| 400 | `INVALID_JSON` | Body is not valid JSON | Implemented |
| 400 | `BAD_REQUEST` | Request is malformed in another way | Implemented |
| 400 | `VALIDATION_ERROR` | Input failed its schema; `details` lists the fields | Implemented |
| 401 | `UNAUTHENTICATED` | Missing, invalid, expired or revoked credentials | Implemented |
| 401 | `INVALID_CREDENTIALS` | Login failed | Implemented |
| 403 | `FORBIDDEN` | Member of the organization without the permission, or an invitation for another address | Implemented |
| 404 | `NOT_FOUND` | Does not exist, or belongs to another organization | Implemented |
| 409 | `CONFLICT` | Duplicate email, slug, member, invitation or schedule | Implemented |
| 409 | `LAST_OWNER` | Change would leave the organization without an owner | Implemented |
| 400 | `UNKNOWN_CONNECTOR` | Connector does not exist or is switched off | Implemented |
| 400 | `INVALID_PATH` | Path leaves the integration's base URL | Implemented |
| 401 | `INVALID_SIGNATURE` | Incoming webhook could not be verified | Implemented |
| 409 | `INTEGRATION_DISABLED`, `CONNECTOR_UNAVAILABLE` | Execution is not possible now | Implemented |
| 409 | `CREDENTIALS_REQUIRED`, `CREDENTIALS_EXPIRED` | Set new credentials first | Implemented |
| 409 | `IDEMPOTENCY_CONFLICT` | Key was used with different input | Implemented |
| 409 | `JOB_NOT_CANCELLABLE` | Job is running or finished | Implemented |
| 409 | `SCHEDULE_LIMIT_REACHED` | The organization has 100 schedules | Implemented |
| 409 | `REVISION_CONFLICT` | Workflow was changed since it was loaded | Implemented |
| 409 | `WORKFLOW_INVALID` | Workflow cannot be published or activated; `details` lists missing resources | Implemented |
| 409 | `WORKFLOW_NOT_PUBLISHED`, `WORKFLOW_INACTIVE` | Publish or activate it first | Implemented |
| 409 | `EXECUTION_NOT_CANCELLABLE` | Workflow execution has finished | Implemented |
| 413 | `INPUT_TOO_LARGE` | Workflow input is too large or too deeply nested | Implemented |
| 409 | `REFRESH_CONFLICT` | Session was refreshed moments ago; retry | Implemented |
| 413 | `PAYLOAD_TOO_LARGE` | Body exceeds 100 kB | Implemented |
| 429 | `RATE_LIMITED` | Too many requests; see `Retry-After` | Implemented |
| 500 | `INTERNAL_ERROR` | Unexpected failure; quote the `requestId` | Implemented |
| 503 | `SERVICE_UNAVAILABLE` | The database does not answer; try again | Implemented |
| 503 | `OVERLOADED` | Too many logins or registrations at once; try again | Implemented |
| 503 | `NOT_READY` | Only from `/health/ready` | Implemented |

Other malformed requests that Express rejects, such as an unsupported charset (415), use `BAD_REQUEST` with their own status.

## Headers

| Header | Direction | Behaviour |
| --- | --- | --- |
| `X-Request-Id` | Both | A caller's ID is kept if it has 8 to 128 letters, digits, `_` or `-`. Otherwise one is generated. |
| `RateLimit`, `RateLimit-Policy` | Response | IETF draft 8 format, on `/api` |
| `Retry-After` | Response | Seconds to wait, on 429 |

Browser access is limited to the origin in `FRONTEND_URL`. The default rate limit is 300 requests per minute per IP address, shared between instances when Redis is configured. Login and registration share a stricter limit of 20 per 15 minutes per IP address. Executions and submitted jobs together are limited to 60 per minute per organization, and so are manual workflow starts. See [SECURITY.md](SECURITY.md#rate-limiting).

## Resources

Resources of an organization are either nested under `/organizations/:id`, or at the top level with a required `organizationId` in the query, as jobs and workflows are. Both check membership in the same way. API keys are planned at `/api/v1/organizations/:id/api-keys`.

- Paths use plural nouns in `kebab-case`. JSON fields use `camelCase`. Times are ISO 8601 in UTC.
- `PATCH` updates part of a resource. Actions that are not CRUD use `POST` on a sub-path, such as `/publish`.
- Creating returns 201 with the resource. Starting asynchronous work returns 202.
- An API key is bound to one organization, which must match the one in the path.
- `/hooks` (implemented) is outside `/api/v1` because external systems store these URLs indefinitely.

## Validation

`validate({ params, query, body })` checks each part against a Zod schema before the controller runs. Controllers read only the parsed values in `req.validated`. Unknown fields are rejected, so typing errors surface instead of being ignored. Each problem is listed in `details`:

```json
{ "in": "body", "field": "password", "message": "Must be at least 12 characters" }
```

The error handler deliberately does not treat every `ZodError` as a client error: one raised while parsing internal data is a server fault, and returns 500.

## Pagination

Lists use cursors, which remain stable while rows are being added:

```
GET /api/v1/organizations/:id/members?limit=25&cursor=...
```

```json
{ "data": [], "meta": { "nextCursor": null } }
```

`limit` defaults to 25, with a maximum of 100. Pass `nextCursor` back unchanged; treat it as opaque. Total counts are not returned, because counting a large table on every request is expensive.

## Documentation

Every endpoint is added to this file in the change that implements it. The workflow endpoints also have an OpenAPI 3.1 description, [openapi-workflows.json](openapi-workflows.json), generated from the validation schemas with `npm run openapi`. A test fails if it is out of date. The other endpoints are not described yet, and no Swagger UI is served.
