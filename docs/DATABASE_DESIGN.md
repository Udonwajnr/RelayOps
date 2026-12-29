# Database Design

PostgreSQL 17 schema for RelayOps, accessed through Prisma 7.

**Implemented:** `users`, `organizations`, `organization_members`, `refresh_tokens`, `invitations`, and the integration, job and workflow tables, with row-level security and separate database users. All other tables are designs, created in the phase that first uses them; see [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md).

A customer is called an *organization* in code, tables and the API. "Tenant" is used only for the general concept.

## Conventions

- Tables and columns are `snake_case`; Prisma maps them to `camelCase`.
- Primary keys are `uuid`, version 7 by default. They are time-ordered, which suits B-tree indexes and cursor pagination. Organization IDs are version 4: they must be known before the insert, because row-level security permits the insert only for the declared organization. They still paginate consistently, but not in creation order.
- Times are `timestamptz`. Tables have `created_at`; tables edited over time also have `updated_at`.
- Roles use a PostgreSQL enum, since the set is small and stable. Integration and webhook statuses are enums too.
- Secrets are hashed when only comparison is needed, and encrypted when the original value is needed.

## Relationships

```mermaid
erDiagram
  organizations ||--o{ organization_members : has
  users ||--o{ organization_members : has
  users ||--o{ refresh_tokens : has
  organizations ||--o{ invitations : sends
  organizations ||--o{ integrations : owns
  connectors ||--o{ integrations : "used by"
  integrations ||--o| integration_credentials : has
  integrations ||--o{ integration_executions : runs
  integrations ||--o{ webhook_endpoints : has
  webhook_endpoints ||--o{ webhook_deliveries : receives
  webhook_events ||--o{ webhook_deliveries : "seen in"
  organizations ||--o{ api_keys : owns
  organizations ||--o{ workflows : owns
  workflows ||--o{ workflow_versions : has
  workflows ||--o| workflow_schedules : "triggered by"
  webhook_endpoints |o--o{ workflows : triggers
  webhook_endpoints ||--o{ webhook_events : receives
  workflow_versions ||--o{ workflow_executions : runs
  workflow_executions ||--o{ workflow_step_executions : contains
  organizations ||--o{ audit_logs : records
```

## Implemented tables

| Table | Columns besides `id` and timestamps | Constraints and indexes |
| --- | --- | --- |
| `users` | `email`, `name`, `password_hash`, `disabled_at` | Unique `email`; check that it is lower case |
| `organizations` | `name`, `slug` | Unique `slug` |
| `organization_members` | `organization_id`, `user_id`, `role` | Unique `(organization_id, user_id)`; indexes `(organization_id, id)`, `(user_id, organization_id)` |
| `refresh_tokens` | `user_id`, `family_id`, `token_hash`, `expires_at`, `used_at`, `revoked_at` | Unique `token_hash`; indexes `(family_id)`, `(user_id)` |
| `invitations` | `organization_id`, `email`, `role`, `token_hash`, `invited_by_id`, `expires_at`, `accepted_at` | Unique `token_hash`; one pending per `(organization_id, email)`; check that `role` is not `OWNER`; index `(organization_id, email)` |

- `users` and `refresh_tokens` belong to a person, not an organization, so they have no row-level security.
- A login creates a **family** of refresh tokens. Each refresh marks one token used and adds the next. The family ID is the session ID, so no separate session table is needed. All tokens in a family share one `expires_at`.
- Deleting an organization or user removes its memberships. Deleting an inviter keeps the invitation. The API cannot delete users or organizations yet, and its database role has no permission to.
- "At least one owner" cannot be a table constraint. The service enforces it while holding a row lock on the organization.

### Integration tables

| Table | Purpose | Notable constraints |
| --- | --- | --- |
| `connectors` | Catalog, shared by all organizations | Primary key `key`. Read-only for the API. |
| `integrations` | Settings and status | Name unique per organization among those not deleted |
| `integration_credentials` | Ciphertext and key version | One per integration |
| `integration_executions` | Request history, metadata only | Unique `(organization_id, idempotency_key)` |
| `webhook_endpoints` | URL token hash, verification settings, encrypted secret | Unique `token_hash` |
| `webhook_events` | Distinct verified events | Unique `(endpoint_id, dedupe_key)` |
| `webhook_deliveries` | Every delivery attempt | |
| `background_jobs` | Outbox and history of background work | Unique `(organization_id, idempotency_key)`; input must be null once finished |
| `job_schedules` | Recurring executions, with encrypted input | Unique `(organization_id, fingerprint)` |

- All except `connectors` have row-level security, and **foreign keys that include `organization_id`**. A test checks that no table with an `organization_id` is left unprotected.
- Deleting an integration sets `deleted_at` and removes the credential row. History keeps pointing to it.
- Statuses here are PostgreSQL enums, for consistency with roles.

### Workflow tables

| Table | Purpose | Notable constraints |
| --- | --- | --- |
| `workflows` | Draft, `revision`, status, number of the published version, connected webhook | |
| `workflow_versions` | Published definitions | Unique `(workflow_id, version)`. **The API's role can only read and insert.** |
| `workflow_schedules` | Cron expression and time zone, only while the workflow is active | One per workflow |
| `workflow_executions` | Status, encrypted trigger data, deadline, and the job that may advance it | Unique `(organization_id, idempotency_key)` |
| `workflow_step_executions` | Status, attempts, error and encrypted output of each step | Unique `(execution_id, step_id)` |

- All have row-level security. Foreign keys to other tables of the organization include `organization_id`.
- **Definitions are `jsonb`.** They are read and written whole, and validated with Zod. Splitting steps into tables would add joins without a query that needs them.
- Every write by the engine is conditional on `current_job_id` and `current_attempt`, so only one worker can advance an execution.
- Deleting a workflow sets `deleted_at`. Versions and history remain.

## Planned tables

Organization-owned tables have `organization_id uuid NOT NULL` and `UNIQUE (organization_id, id)`.

| Table | Columns besides `id`, `organization_id` | Constraints and indexes |
| --- | --- | --- |
| `api_keys` | `name`, `prefix`, `key_hash`, `permissions`, `expires_at`, `last_used_at`, `revoked_at` | Unique `key_hash` |
| `audit_logs` | `actor_type`, `actor_id`, `action`, `target_type`, `target_id`, `metadata`, `request_id` | Index `(organization_id, id)` |

Notes:

- **Audit logs are append-only.** The application role has no `UPDATE` or `DELETE` permission on them.
- Indexes above follow from known access paths. More are added only on `EXPLAIN` evidence.

## Across organizations

The worker serves every organization. These `SECURITY DEFINER` functions are the only access across them:

| Function | Returns or does |
| --- | --- |
| `list_unpublished_jobs`, `list_unfinished_jobs` | IDs, queue and timing of jobs |
| `mark_jobs_published` | Sets `published_at` |
| `list_job_schedules`, `list_workflow_schedules` | IDs, cron expression and time zone |
| `fail_interrupted_executions` | Closes executions left `RUNNING`, never younger than 2 minutes |
| `purge_expired_records` | Deletes one batch, never younger than a day |
| `erase_workflow_data` | Erases inputs and outputs of executions that finished more than a day ago |
| `operational_counts` | Totals for monitoring: unfinished workflow executions by status, unpublished jobs and the age of the oldest. No identifiers. Called by the API. |

Minimum ages are fixed in the functions, so a wrong argument cannot affect recent rows.

`background_jobs.execution_id` and `schedule_id` have no foreign key: history must survive the rows it mentions.

## Tenant isolation

### Row-level security

`organizations`, `organization_members` and `invitations` have policies. A query sees nothing until its transaction declares whose data it needs, through one of two helpers in `backend/src/database/access-context.js`:

| Helper | Grants | Used for |
| --- | --- | --- |
| `withUser(prisma, userId, work)` | Read the user's own memberships and those organizations | Checking membership, listing organizations |
| `withOrganization(prisma, organizationId, work)` | Read and write one organization's rows | Everything after membership is verified |

The order matters. An organization ID from a client is only used in a `withUser` lookup. It reaches `withOrganization` after that lookup has confirmed membership. The two exceptions are creating an organization, whose ID the server generates, and accepting an invitation, where the secret token is the authorization.

Settings are applied with `set_config(name, value, true)`, which limits them to the transaction. A session-level setting would leak to the next request on the same pooled connection. The policies use `NULLIF(..., '')` because PostgreSQL returns an empty string for a setting that was used earlier on the connection.

Repositories still filter by organization. Either layer alone contains a mistake in the other. `row-level-security.test.js` runs queries without that filter to prove the database layer works by itself.

### Database users

| Role | Use |
| --- | --- |
| `relayops` | Owns the schema and runs migrations. Superuser in Docker. |
| `relayops_app` | Group holding the API's table privileges. Cannot log in. |
| `relayops_api` | The API's login, a member of `relayops_app` |

Superusers and table owners skip row-level security silently, so **the API refuses to start** if `DATABASE_URL` names such a user. The login and its password come from `npm run db:setup`, so no password is in a migration.

### Finding an invitation's organization

An invitee is not a member yet, so the policies hide the invitation. `find_invitation_organization(token_hash)` is a `SECURITY DEFINER` function that returns only the organization ID, and only for a known token hash. It has a fixed `search_path`. `find_webhook_organization(token_hash)` does the same for webhook URLs. API keys will follow this pattern.

### Filtering by status

Under row-level security, PostgreSQL uses no index for a condition on an enum column. Lists by status therefore take two steps: `background_job_ids`, `integration_execution_ids` and `workflow_execution_ids` are `SECURITY DEFINER` functions that compare the organization with the declared one and return only IDs; an ordinary query then loads the rows. `find_membership` reads a user's role with one statement. See [LOAD_TEST_RESULTS.md](LOAD_TEST_RESULTS.md#database) for the reason and the measurements.

### Composite foreign keys

When one organization-owned table references another, the key includes `organization_id`, so the database rejects a cross-organization reference. For example:

```sql
ALTER TABLE webhook_endpoints
  ADD FOREIGN KEY (organization_id, integration_id) REFERENCES integrations (organization_id, id);
```

## Encryption

Integration credentials, webhook signing secrets, job input and workflow data use AES-256-GCM with a random nonce, bound to their organization and row. `key_version` supports gradual key rotation. See [SECURITY.md](SECURITY.md#stored-secrets).

## Transactions and locking

| Operation | In one transaction | Lock |
| --- | --- | --- |
| Register | User, first refresh token | |
| Refresh | Mark used, issue the next token; or revoke the family | Advisory lock on the family |
| Logout | Revoke the family | Advisory lock on the family |
| Create organization | Organization, owner membership | |
| Change or remove a member | Recheck both roles, count owners, write | Row lock on the organization |
| Invite | Replace the pending invitation | Unique index decides races |
| Resend or cancel invitation | One conditional write | Fails if already accepted |
| Change integration or credentials | Settings, credential | Row lock on the integration |
| Start execution | Load, record `RUNNING` | Unique index decides repeated keys |
| Receive webhook | Event, delivery | Unique index decides duplicates |
| Accept invitation | Mark accepted, add membership | Conditional update decides races |
| Edit, publish, activate or delete a workflow | Workflow, version, trigger, cancelled executions | Row lock on the workflow |
| Start a workflow | Execution, first job | Shared lock on the workflow, so none starts during a delete |
| Save a step | Execution, step, and the next job if it has to wait | Row lock on the execution |

Without the family lock, a refresh in progress could issue a token after the session was revoked. Without the organization lock, two owners could leave at the same moment and both succeed. Tests force both overlaps.

Passwords are hashed before a transaction starts, so slow work does not hold a connection. External APIs and Redis must never be called inside a transaction. When audit logs exist, the entry is written in the same transaction as the change.

## Retention

**Implemented:** finished background jobs are deleted after `JOB_RETENTION_DAYS` (30), and refresh tokens a day after they expire. The trigger data and step outputs of finished workflow executions are erased after the same `JOB_RETENTION_DAYS`; the rows stay. Nothing else is deleted.

Proposed for the rest, to be confirmed with product requirements:

| Data | Retention |
| --- | --- |
| Webhook payloads | 30 days |
| Execution records | 90 days |
| Audit logs | 1 year |

Cleanup deletes in small batches. Partitioning execution tables by month is an option if measurements show that deletes or index size have become a problem.

## Migrations

```bash
cd backend
npm run db:setup      # generate the client, apply migrations, create the API user
npm run db:migrate    # create a migration after editing prisma/schema.prisma
```

- `MIGRATION_DATABASE_URL` is the owner connection. The API never reads it.
- Policies, check constraints, partial indexes, functions and grants are added to the generated SQL by hand. **Each new organization-owned table needs its own policy and grant**, because Prisma adds neither.
- Production applies migrations before the new application version starts, and the API and worker refuse to start on an older schema. See [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md).
- Breaking changes use expand, backfill, contract across separate releases.
- `prisma`, `@prisma/client` and `@prisma/adapter-pg` stay on the same version. The CLI has a stable version 8, but as of 2026-12-28 the client and adapter do not.

