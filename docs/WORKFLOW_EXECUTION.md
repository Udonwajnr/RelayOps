# Workflow Execution

What happens from trigger to result, and what is guaranteed when something fails. The structure of the code is in [WORKFLOW_ENGINE.md](WORKFLOW_ENGINE.md).

## Life cycle

```mermaid
stateDiagram-v2
  [*] --> QUEUED: triggered
  QUEUED --> RUNNING
  RUNNING --> WAITING: delay, or before a retry
  WAITING --> RUNNING
  RUNNING --> SUCCEEDED
  RUNNING --> FAILED
  QUEUED --> CANCELLED
  RUNNING --> CANCELLED
  WAITING --> CANCELLED
```

1. A trigger creates the execution, fixed to the version that is published at that moment, together with its first job.
2. A worker takes the job and goes through the steps in order. Each result is saved before the next step starts.
3. For a delay or retry, it saves the state and creates a job for later. **No worker is occupied while an execution waits.**
4. After 10 seconds of work, the rest continues in a new job, so that other executions get a turn and shutdown is quick.

| Step status | Meaning |
| --- | --- |
| `RUNNING`, `WAITING` | In progress; waiting for a delay or the next attempt |
| `SUCCEEDED`, `FAILED` | Finished |
| `SKIPPED` | In the branch that was not chosen |
| `CANCELLED` | Was waiting when the execution was cancelled |

An execution is `SUCCEEDED` when it reaches the end, even if steps with `onError: "continue"` failed.

## Starting once

| Trigger | Repeats are recognised by |
| --- | --- |
| Manual | `Idempotency-Key`, if sent. The same key with other input gives 409. |
| Webhook | Event and workflow. Several workflows can listen to one webhook. |
| Schedule | Schedule and tick time |

A unique index decides, also between processes. Only active workflows start.

## Failures and retries

**Only GET requests are sent again.** A definition that asks for retries of another method is refused.

| Situation | Result |
| --- | --- |
| GET fails with a timeout, connection error, 429 or 5xx | Repeated up to `retry.maxAttempts` |
| Any other failure of a step | The step fails, and `onError` decides |
| Worker dies during a GET | Sent again |
| Worker dies while sending another request | `OUTCOME_UNKNOWN`. It may or may not have taken effect. |
| Worker dies between the answer and saving it | `RESPONSE_LOST`. The request did take effect. |
| Worker dies elsewhere | Continues after the last saved step |
| Database or other internal fault | The job is retried, then the execution fails with `INTERNAL_ERROR` |

Detecting a dead worker takes about a minute.

Other codes of failed steps: `MISSING_VALUE`, `INVALID_REQUEST` (the filled-in request is not valid; nothing was sent), `INVALID_COMPARISON`, `DATA_TOO_LARGE`, `EXECUTION_TIMEOUT`, and the [execution errors](INTEGRATION_ENGINE.md#results).

There is no rollback. Steps that were completed before a failure keep their effect.

## Time limits

`maxDurationSeconds` counts from the trigger and includes delays and time in the queue. It is checked before each step, and a request never gets more time than is left. An execution can therefore end slightly late, and one whose worker is not running ends when a worker runs again.

## Cancellation

Cancelling takes effect at once: no further step starts. A request that is being sent **cannot be recalled**. Its result is still recorded, so the history shows what happened.

Deactivating a workflow stops new executions only. Deleting it also cancels the unfinished ones.

## Stored data

- Trigger data and step outputs are encrypted and bound to their execution.
- They are erased `JOB_RETENTION_DAYS` (30) after the execution ends. Statuses, errors and times remain.
- The API shows them only to roles with `workflow:execute`. Values whose name suggests a secret, such as `access_token`, appear as `[REDACTED]`. This is a safety net for display and cannot recognise a secret under another name.
- The integration's own credentials are removed from responses before anything is stored.
- Logs contain IDs, statuses and error codes only.
