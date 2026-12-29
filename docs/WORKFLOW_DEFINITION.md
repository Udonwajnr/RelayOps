# Workflow Definition

The JSON language in which workflows are written, version 1. How workflows are run is described in [WORKFLOW_EXECUTION.md](WORKFLOW_EXECUTION.md). The same structure as JSON Schema is in [openapi-workflows.json](openapi-workflows.json).

## Example

```json
{
  "schemaVersion": 1,
  "trigger": { "type": "webhook", "webhookId": "..." },
  "settings": { "maxDurationSeconds": 3600 },
  "steps": [
    {
      "id": "create_customer",
      "type": "http",
      "integrationId": "...",
      "request": {
        "method": "POST",
        "path": "/customers",
        "body": { "email": "{{trigger.body.email}}", "source": "{{trigger.body.source ?? \"web\"}}" }
      }
    },
    {
      "id": "is_large",
      "type": "condition",
      "rules": [{ "left": "{{trigger.body.total}}", "operator": "greater_than", "right": 1000 }],
      "then": [
        { "id": "wait", "type": "delay", "seconds": 600 },
        {
          "id": "tag",
          "type": "http",
          "integrationId": "...",
          "request": {
            "method": "PUT",
            "path": "/customers/{{steps.create_customer.output.id}}/tags",
            "body": ["vip"]
          }
        }
      ],
      "else": []
    }
  ]
}
```

Unknown properties are refused. Problems are reported with their location, such as `definition.steps.0.output`.

## Trigger

| `type` | Settings | Data in `trigger` |
| --- | --- | --- |
| `manual` | | `type`, `body`: the `input` of the request |
| `webhook` | `webhookId` | `type`, `body`: the event, `event.id`, `event.receivedAt` |
| `schedule` | `pattern` (five-field cron), `timezone` (default `UTC`) | `type`, `scheduledFor` |

An active workflow can also be started by hand, whatever its trigger is. That is how to test a webhook workflow: pass a sample event as `input`.

## Steps

Steps run in order. Every step has:

| Property | Meaning |
| --- | --- |
| `id` | Lower-case letters, digits and `_`. Unique in the whole workflow. |
| `name` | Optional text for people |
| `onError` | `stop` (default) fails the execution. `continue` goes on with the next step. |

### `http`

Sends a request through an [integration](INTEGRATION_ENGINE.md).

| Property | Meaning |
| --- | --- |
| `integrationId` | Determines the base URL and credentials |
| `request` | `method`, `path`, and optional `query`, `headers`, `body` |
| `timeoutSeconds` | 1 to 30, default 30. The integration's own limit also applies. |
| `retry` | `maxAttempts` (1 to 5, default 1) and `delaySeconds` (default 10, doubles each time). **GET only.** |

- The output is the **response body**. JSON is parsed.
- There is no way to give a full URL. For a public API, create a `rest` integration without credentials.
- Values in `path` are URL-encoded, so they cannot add segments or a query. An empty value fails the step, because `DELETE /customers/{{id}}` must not become `DELETE /customers/`.
- Credentials belong in the integration. Headers with names like `Authorization` are refused. Definitions are readable by all members, so do not put secrets in `body` either.

### `condition`

Evaluates `rules` and runs `then` or `else`. `match` is `all` (default) or `any`. The output is `{ "result": true }` or `{ "result": false }`. Steps in the other branch are recorded as `SKIPPED`.

| Operator | True if |
| --- | --- |
| `equals`, `not_equals` | Same type and value; objects and lists are compared by content |
| `greater_than`, `less_than` | Both are numbers and compare so |
| `contains` | The list has the item, or the text has the part |
| `exists` | There is a value other than `null` |
| `is_empty` | Missing, `null`, `""`, `[]` or `{}` |

- **Nothing is converted:** `5` does not equal `"5"`. Comparing text with `greater_than` fails the step with `INVALID_COMPARISON` instead of guessing.
- A missing value is not an error here. It equals `null`, is empty, and is neither greater, less, nor contains anything.
- `exists` and `is_empty` take no `right`.

### `transform`

`output` is any JSON value, with references filled in.

### `delay`

Waits `seconds`, up to 30 days, but less than `maxDurationSeconds`.

## References

```
{{trigger.body.email}}
{{steps.create_customer.output.id}}
{{trigger.body.items.0.name}}
{{trigger.body.name ?? "unknown"}}
```

| Reference | Value |
| --- | --- |
| `trigger.…` | See [Trigger](#trigger) |
| `steps.<id>.output.…` | Output of an earlier step |
| `steps.<id>.status` | `SUCCEEDED`, `FAILED` or `SKIPPED` |
| `execution.id` | Unique per execution. Useful as an idempotency key for external services. |

- References work in `path`, `query`, `headers` and `body` of a request, in `output`, and in `left` and `right`.
- Text that is **only** a reference keeps the type of the value. Inside longer text, the value is inserted as text, and objects as JSON.
- `?? constant` is used when the value is missing or `null`. The constant is text in double quotes, a number, `true`, `false` or `null`.
- **A missing value without a constant fails the step** with `MISSING_VALUE`. Only conditions tolerate it.
- A step can refer to earlier steps, but not to the other branch of a condition. When a later step refers to a step that may have been skipped, add `??`.
- Names in a path consist of letters, digits, `_` and `-`. Fields with other characters cannot be reached.

This is all there is: no functions, no arithmetic, no scripts. A path is followed through plain JSON data only, so inherited properties, methods and `length` are out of reach. `__proto__`, `prototype` and `constructor` are refused. Inserted values are never evaluated again.

## Limits

| Limit | Value |
| --- | --- |
| Steps, including branches | 50 |
| Conditions inside conditions | 5 |
| Maximum duration | 1 hour by default, up to 30 days |
| Trigger data | 256 KB, 32 levels |
| Output of one step, and data that its references fill in | 256 KB, 32 levels |
| All data of one execution | 1 MB |
| Size of a definition | 100 KB, the limit for all API requests |

They are defined in `backend/src/modules/workflows/limits.js`.

## Changing the language

`schemaVersion` identifies the language. Published versions are never rewritten, so an incompatible change needs version 2 with its own schema, and an engine that still runs version 1.
