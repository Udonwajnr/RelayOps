# Integration Engine

How RelayOps calls external APIs on behalf of an organization. See also [CONNECTOR_ARCHITECTURE.md](CONNECTOR_ARCHITECTURE.md), [WEBHOOK_ARCHITECTURE.md](WEBHOOK_ARCHITECTURE.md), [SECURITY.md](SECURITY.md) and the endpoint reference in [API_DESIGN.md](API_DESIGN.md#integration-endpoints).

## Concepts

| Term | Meaning |
| --- | --- |
| Connector | Code that describes one kind of service, such as "REST API" |
| Integration | One organization's configured use of a connector |
| Credential | The encrypted secret of an integration, at most one each |
| Execution | One request made through an integration, including its retries |

## Flow of an execution

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Execution service
  participant D as PostgreSQL
  participant E as Engine
  participant H as HTTP client
  participant X as External service
  C->>S: POST .../execute
  S->>D: Load integration, record RUNNING
  Note over S,D: Transaction ends here
  S->>E: Request, credentials
  E->>H: Send (repeats if allowed)
  H->>H: Check scheme, DNS, address
  H->>X: Request
  X-->>H: Response, size limited
  E->>E: Remove secrets, classify, normalize
  S->>D: Record result
  S-->>C: Execution and response
```

| Part | File in `backend/src` | Knows about |
| --- | --- | --- |
| Execution service | `modules/integrations/executions.service.js` | Organizations, storage, idempotency |
| Engine | `modules/integrations/execution-engine.js` | Credentials, retries, results |
| HTTP client | `outbound/http-client.js` | Network safety |
| Connector | `modules/connectors/` | One service's conventions |

The execution is recorded before anything is sent, so a crash leaves a trace. Sending happens outside a transaction, so a slow service does not hold a database connection.

## Results

A failure of the external service is a **result**, not an API error: the endpoint answers 201 and the execution has `status: "FAILED"`. API errors (4xx) mean that nothing was sent.

| Error code | Cause | Retried |
| --- | --- | :-: |
| `TIMEOUT` | No complete response in time | ✓ |
| `DNS_FAILURE`, `CONNECTION_FAILED` | Could not reach the host | ✓ |
| `UPSTREAM_ERROR` | 5xx | ✓ |
| `UPSTREAM_RATE_LIMITED` | 429 | ✓ |
| `UPSTREAM_AUTH_FAILED` | 401 or 403 | |
| `UPSTREAM_REJECTED` | Other 4xx, or an error the connector found in the body | |
| `DESTINATION_BLOCKED`, `REDIRECT_BLOCKED` | Refused by the network rules | |
| `TLS_ERROR`, `INVALID_RESPONSE`, `RESPONSE_TOO_LARGE` | Unusable connection or answer | |
| `INTERNAL_ERROR` | A fault in RelayOps | |
| `INTERRUPTED` | RelayOps stopped before recording the result | |

JSON is parsed, and other text is returned as a string. Binary content returns `data: null`. Only a short list of response headers is passed on; `Set-Cookie` never is.

## Retries and time limits

These apply to direct executions. Background jobs use the queue's retries instead, which survive restarts. See [BACKGROUND_PROCESSING.md](BACKGROUND_PROCESSING.md#retry-policy).

- Retries are off by default. `config.retry.maxAttempts` allows up to 4.
- **Only GET is repeated.** Repeating another method could charge a card twice.
- Waits grow exponentially with random variation. `Retry-After` is honoured up to 10 seconds; for longer waits the execution ends.
- `config.timeoutMs` (0.5 to 30 seconds) covers one attempt, from DNS to the last byte. All attempts together get 60 seconds.

## Use by workflows

HTTP steps of a [workflow](WORKFLOW_ENGINE.md) use the same service, with trigger `WORKFLOW`. Each attempt is one execution in the history. Retries follow the step's setting instead of the integration's. The response body goes to the workflow, which stores it encrypted; the execution history still has metadata only.

## Idempotency

A client can send `Idempotency-Key`. A repeated key returns the first execution with `meta.replayed: true` and sends nothing. The response body is not stored, so a replay has `response: null`. The same key with different input gives 409. A unique index decides between simultaneous requests.

This protects against repeated calls **to RelayOps**. It cannot guarantee that the external service acts only once.

## History and logs

An execution stores method, URL without query, status, attempts, duration, error, sizes, and the *names* of headers and query parameters. Bodies and header values are not stored: they may contain customer data, and nothing needs them yet. Each execution also writes one structured log line with the same facts.

## Integration life cycle

- **Disable** stops executions and incoming webhooks, and keeps everything.
- **Delete** erases the credentials immediately and hides the integration. Its execution history stays available through `/executions`.
- **Test** sends the connector's harmless test request and sets `connectionStatus` to `HEALTHY` or `FAILING`. Changing settings or credentials resets it to `UNTESTED`.

## Limitations

- If the process stops during a request, the execution stays `RUNNING` until a worker marks it `INTERRUPTED`, after 5 to 10 minutes. Whether the request was sent is then unknown.
- OAuth 2.0 is groundwork only: a supplied access token is stored, sent and refused once expired. There is no authorization flow or token refresh.
- No file uploads, form encoding, streaming or client certificates.
