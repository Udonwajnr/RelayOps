# Security

The security controls in RelayOps, their assumptions and their known gaps. Tenant isolation is described in [DATABASE_DESIGN.md](DATABASE_DESIGN.md#tenant-isolation), and sign-in in [API_DESIGN.md](API_DESIGN.md#authentication-flow).

## Stored secrets

| Secret | Storage |
| --- | --- |
| Passwords | bcrypt, cost 12 |
| Refresh, invitation and webhook URL tokens | SHA-256 hash of 256 random bits |
| Integration credentials, webhook signing secrets | AES-256-GCM |
| Input of waiting jobs and of schedules, which may contain customer data | AES-256-GCM. Job input is erased when the job ends |
| Trigger data and step outputs of workflows, which may contain customer data | AES-256-GCM. Erased `JOB_RETENTION_DAYS` after the execution ends |

Each encrypted value has its own random nonce and is bound to its organization and row. Someone who can write to the database but lacks the key cannot move a credential to an integration they control.

Credentials are write-only: no endpoint returns them. They are decrypted only to send a request or verify a webhook.

### Encryption keys

`ENCRYPTION_KEYS` holds `version:key` pairs, separated by commas. The first encrypts; all can decrypt. Keep it in the host's secret store, separate from database backups. **If it is lost, stored credentials cannot be recovered** and must be entered again.

To rotate:

1. Generate a key with `openssl rand -base64 32`.
2. Put it first with a higher version, `2:<new>,1:<old>`, and restart every instance.
3. Run `npm run secrets:reencrypt`. It is safe while the API runs, and can be repeated.
4. Remove the old key and restart.

After a suspected leak, also replace the credentials at the external services. Re-encrypting does not help with values that were already exposed.

### Keeping credentials out of responses and logs

- Logs never contain headers, bodies, query strings or webhook tokens.
- Secret-looking headers, such as `Authorization` or `X-Api-Key`, are rejected in ordinary settings, which all members can read.
- If a service echoes a credential, it is replaced with `[REDACTED]`, including its JSON, URL and Base64 forms. This cannot catch every transformation, and skips values shorter than 4 characters. A service that receives a credential must be trusted with it.
- Pointing an integration at a different origin erases its credentials. Otherwise an admin could have a secret they cannot see sent to their own server.

## Outbound requests (SSRF)

Customers choose the addresses that RelayOps calls. All such calls must use `backend/src/outbound/http-client.js`.

| Threat | Control |
| --- | --- |
| Internal services, cloud metadata | Private, loopback, link-local, multicast and reserved ranges are blocked for IPv4. IPv6 allows only global unicast, without tunnelling ranges. |
| Disguised addresses (`2130706433`, `0x7f.1`) | Checked after URL parsing, which converts them |
| Host names that point inside | Every resolved address is checked; one forbidden address refuses the request |
| DNS rebinding | The connection uses the exact addresses that were checked. There is no second lookup. |
| Redirects | GET only, same origin only, at most 3, each checked again |
| Other protocols | HTTPS only |
| Large or slow answers | 1 MB limit, no compression, time limit covering the whole exchange |
| Leaking internal data | Requests are built from scratch. No incoming header or cookie is forwarded. |
| Overuse | 60 executions per organization per minute. Requests made by workflows are not counted. |

The policy cannot be weakened with an environment variable. Tests replace it in code to reach local servers.

Remaining risks: any port on a public address can be called, and an error code can reveal whether an internal name resolves. If the host offers egress firewall rules, use them as a second layer. The control assumes that no internal service listens on a public address without its own authentication.

## Incoming webhooks

Signatures are mandatory, compared in constant time and calculated over the raw body. See [WEBHOOK_ARCHITECTURE.md](WEBHOOK_ARCHITECTURE.md).

## Background jobs

- An organization ID is used only after membership is verified. The worker loads a job by organization and job ID together.
- Redis holds only identifiers, error codes and schedule timing. **Whoever can write to Redis can start or drop deliveries**, but cannot read input or reach data through it. Require authentication and TLS (`rediss://`), and do not expose Redis to the internet.
- The API never returns Redis details, platform-wide counts or job input.
- A job runs even if the person who submitted it has left the organization since. Schedules belong to the organization, not to their creator.

## Workflows

| Threat | Control |
| --- | --- |
| Running code through a definition | Definitions are data. References follow plain JSON fields only, without functions or `eval`. |
| Prototype pollution, reading internals | Own properties only; `__proto__`, `prototype` and `constructor` are refused |
| Injection through event data | Inserted values are never evaluated again. In paths they are URL-encoded, and `.` and `..` segments are refused. |
| Reaching internal or arbitrary hosts | HTTP steps name an integration, never a URL. The rules for [outbound requests](#outbound-requests-ssrf) apply. |
| Using another organization's resources | Checked when publishing, and again by row-level security when running |
| Exhausting the system | Limits on steps, duration, size and nesting. Endless loops cannot be written. |
| Exposing customer data | Only roles with `workflow:execute` see it. Values with secret-looking names are hidden. |

- **Workflows act with the organization's credentials**, also when a webhook triggers them. Whoever can sign events for a webhook can start its workflows with data of their choice.
- Definitions are readable by all members and are not encrypted. Do not put secrets in them.
- Two systems that trigger each other through webhooks can form a loop that RelayOps does not recognise.

## Metrics and monitoring

- `/metrics` is not reachable through the public port. Its own port listens on `127.0.0.1`, and the process refuses any other address without `METRICS_TOKEN`.
- Metrics contain no organization, user, workflow or job IDs, no URLs, and no messages. Tests enforce this.
- `/health/ready` is public and says only whether the service is ready.
- `operational_counts()` crosses organizations, but returns only totals.
- Grafana needs a password that has no default. Prometheus has no login, so it is bound to this machine. Both containers run without Linux capabilities.

[OBSERVABILITY.md](OBSERVABILITY.md#security) has the details.

## Rate limiting

| Mode | When | Protection |
| --- | --- | --- |
| Redis | `REDIS_URL` is set | One limit shared by all instances |
| Memory | No `REDIS_URL` | **One process only.** Resets on every restart. With several instances, each allows the full limit. |

- In production, the API refuses to start without Redis unless `RATE_LIMIT_STORE=memory` accepts this explicitly. A warning is logged at each start.
- If Redis fails while running, limits continue per process and a warning is logged. This keeps the API available, but the limits are then **not** distributed.
- Behind a proxy, set `TRUST_PROXY_HOPS` correctly. If it is too low, all users share one limit; if too high, clients can fake their address.

## No email, by decision

The MVP has no email provider. Consequences:

- Email addresses are **not verified**. Anyone can register an address they do not own, so an account's email does not prove identity.
- There is no password reset. A user who forgets their password loses access, unless an operator changes the stored hash.
- Invitation links are returned once to the inviter, who sends them. The accepting account must have the invited address. Because addresses are unverified, the secret link is the real protection: whoever holds it could register that address.
- Registration reveals whether an address is taken.

## Production

- The API and worker refuse to start in production if a database, Redis or frontend address outside a private network is not encrypted.
- Containers run without root rights on files they cannot change. On the single host they also have no Linux capabilities and a read-only file system.
- Only the migration step receives the database owner's credentials.
- Secrets, HTTPS, metrics protection and rotation: [PRODUCTION_ENVIRONMENT.md](PRODUCTION_ENVIRONMENT.md).
- Free hosting tiers do not fit this system: [DEPLOYMENT.md](DEPLOYMENT.md#costs-and-free-tiers).

## Dependencies

Reviewed on 2026-12-28:

- **Fixed:** 4 high findings, from `effect` and `mysql2` in the Prisma CLI. `overrides` in `backend/package.json` selects patched releases within the same major version. Remove them once Prisma does this itself.
- **Remaining:** 19 moderate findings, all from `glob` and `minimatch` in Jest and nodemon. They concern hostile file patterns, and these tools only read this project's own. npm's suggested fix is a forced version change to both tools.
- **Frontend development tools:** 22 findings, 4 of them high. All come from `parse5`, `glob` and `minimatch` in Jest and jsdom, which only read this project's own tests. npm's suggested fix is a forced downgrade.
- Production dependencies of the backend and the frontend have no findings.

## Known gaps

- No audit log of administrative actions
- No automatic deletion of old webhook events, executions or invitations
- No limit per organization on requests made by workflows, or on the number of workflows
- API and worker share a database role, so the API could call the worker's cross-organization functions
- A workflow can start itself through its own webhook
- No independent security review or penetration test. [SECURITY_AUDIT.md](SECURITY_AUDIT.md) describes the internal one, [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) the remaining limits
