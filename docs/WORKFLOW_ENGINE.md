# Workflow Engine

How the workflow module is built and why. See [WORKFLOW_DEFINITION.md](WORKFLOW_DEFINITION.md) for the language and [WORKFLOW_EXECUTION.md](WORKFLOW_EXECUTION.md) for behaviour.

## Overview

```mermaid
flowchart LR
  User -->|execute| API
  Hook[Webhook event] --> WJ[webhook.process job]
  Cron[BullMQ schedule] --> Tick[Schedule tick]
  API --> Start[Create execution + job]
  WJ --> Start
  Tick --> Start
  Start --> PG[(PostgreSQL)]
  PG -->|publish| Q[(workflow-executions queue)]
  Q --> Engine
  Engine -->|http step| Int[Integration engine]
  Engine -->|next job| PG
  Int --> Ext[External API]
```

| File in `backend/src/modules/workflows/` | Responsibility |
| --- | --- |
| `definition.schemas.js`, `plan.js` | Structure, and rules that span several steps |
| `template.js`, `conditions.js` | References and operators. Pure functions. |
| `workflows.service.js` | Drafts, publishing, activation |
| `workflow-executions.service.js` | Start, history, cancel |
| `workflow-engine.js` | Runs steps |
| `limits.js` | All limits |

What it reuses: requests go through `executionService`, so SSRF protection, credentials and request history are the same as everywhere. Jobs, publishing, recovery and schedules come from [Phase 4](QUEUE_ARCHITECTURE.md). Webhook verification and duplicate detection are unchanged; the engine is registered as an event handler.

## Decisions

| Decision | Reason | Cost |
| --- | --- | --- |
| Branches are nested; steps cannot jump | The plan is a finite list and the engine only moves forward, so **endless loops cannot be written** | No loops over lists, no parallel branches |
| One job advances several steps | Starting a job takes up to a second, which would add up over many steps | A job can take up to about 40 seconds |
| State is saved after each step | Recovery means skipping what is finished | Two or three short transactions per step |
| An execution names the one job that may advance it | A job that BullMQ delivers twice, or a worker that was presumed dead, can change nothing | One more condition on every write |
| Own template language | A general one would have to be restricted to be safe | No functions or arithmetic |
| Versions are immutable by database permission | The application has no right to update or delete them, so a bug cannot either | Corrections need a new version |
| Outputs are stored encrypted | Later steps need them, also after a restart | Decrypted at the start of each job |

## Publishing

- **Draft:** what users edit. Each edit increases `revision`, and must name the revision it is based on. Otherwise it gets 409, so nobody overwrites someone else's change unseen.
- **Version:** a frozen copy. Publishing checks that integrations and the webhook exist in the same organization.
- **Active:** triggers start the published version. Publishing while active switches new executions to the new version at once; running ones keep theirs.

Triggers exist only while a workflow is active: `workflows.webhook_endpoint_id` or a row in `workflow_schedules`, unique per workflow. The worker copies schedules to BullMQ within 15 seconds.

If an integration or webhook is deleted later, the workflow stays active. Its HTTP step then fails with `NOT_FOUND`, or it is no longer triggered.

## Security

- Definitions are data. Nothing in them is executed, and there is no `eval` or access to internal services.
- Every table has row-level security and foreign keys that include the organization.
- Members can read workflows. Only administrators can change, publish, activate, execute or cancel them, because workflows act with the organization's credentials.
- Manual starts are limited to 60 per minute per organization, and webhooks to 300 per minute per endpoint. Requests **inside** workflows have no limit of their own.

## Limitations

- Two systems can still trigger each other in a circle: a step changes something, and the external service reports it through a webhook that starts the workflow again. RelayOps cannot recognise this; the webhook limit only slows it.
- An organization with many executions delays others.
- A webhook event larger than 256 KB is recorded, but starts nothing and is marked `FAILED`.
- No loops, parallel steps, sub-workflows, notifications on failure, or restarting from a failed step.
- Performance has not been measured.

## Adding a step type

1. Add its schema to `definition.schemas.js`.
2. List its templates in `templatesOf` in `plan.js`, so that references are checked.
3. Add it to `STEP_TYPES` in `observability/metrics.js`.
4. Run it in `runStep` in `workflow-engine.js`. It must tolerate a restart at any point.
5. Run `npm run openapi`, and document it.
