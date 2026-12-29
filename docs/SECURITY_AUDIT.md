# Security audit

An internal review of the code and its behaviour, made on 2026-12-29 as part of Phase 9. It is **not** an independent audit or a penetration test. [SECURITY.md](SECURITY.md) describes the design; this page lists what was checked, found and changed.

## Findings

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| 1 | High | Password checks ran on the event loop. Each takes about 260 ms of computation, so a few simultaneous logins stopped every other request | Fixed |
| 2 | Medium | Password guessing was limited per IP address only, so many addresses could attack one account | Fixed |
| 3 | Medium | A lost database gave status 500, and requests could wait for a connection without limit | Fixed |
| 4 | Medium | No time limit for slow requests or for database statements | Fixed |
| 5 | Medium | Filtering by a rare status read an organization's whole history. Any member could cause that load repeatedly | Fixed |
| 6 | Low | The frontend had no content security policy | Fixed, see [limits](#frontend) |
| 7 | Low | A captured webhook with an **unsigned** event ID in a header can be repeated under a new ID | Accepted, documented |
| 8 | Medium | Requests made by workflows have no limit per organization | **Open** |
| 9 | Medium | A workflow can call its own webhook and so start itself again, without end | **Open** |
| 10 | Low | API and worker share a database role | **Open** |

The open findings are explained in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

### What the fixes do

1. bcrypt runs in worker threads, as many as the container has processors to spare (`utils/thread-pool.js`). At most 20 checks wait; further ones get 503 `OVERLOADED` at once.
2. 30 failed logins per account in 15 minutes, counted by a hash of the address, for existing and unknown accounts alike. Only wrong passwords count. The price: someone who knows an address can block that account's login for up to 15 minutes. Sessions that are already open are not affected.
3. A request waits at most 5 s for a connection. Outages give 503 `SERVICE_UNAVAILABLE`, which webhook senders repeat.
4. Request headers must arrive within 20 s and the whole request within 30 s. PostgreSQL ends statements and idle transactions of the API's role after 30 s.
5. See [LOAD_TEST_RESULTS.md](LOAD_TEST_RESULTS.md#database).

## What was checked

"Test" means an automated test that runs in every build.

| Area | Result | Evidence |
| --- | --- | --- |
| Tokens | Signature, issuer, audience, expiry and session are checked. Logout works at once, because the session is checked in the database | Test |
| Refresh tokens | Single use. Repeating an old one ends the session. Stored as a hash, sent as an `HttpOnly` cookie | Test |
| CSRF | Requests carry a bearer token, not a cookie. The refresh cookie is `SameSite` and the CORS policy names one origin | Test, review |
| Roles | Every organization route checks membership, then permission | Test |
| Input | Every route validates with Zod. Unknown fields are refused | Review, test |
| SQL injection | Queries use Prisma or tagged templates with bound parameters. The four unsafe calls are in the setup script, three with text quoted by PostgreSQL's `format()` and one constant | Review |
| XSS | React escapes output. The one inline script is a constant | Review |
| Error responses | A code and a fixed message. No stack, query or driver text | Test |
| Logs | No headers, query strings, bodies or webhook tokens | Test |
| Secrets at rest | AES-256-GCM, bound to the organization and record, so a value copied to another row cannot be read | Test |
| SSRF | See below | Test |
| Webhook signatures | Compared in constant time over the raw bytes, before anything is parsed | Test |

### Separation of organizations

`tenant-isolation.test.js` reads the list of routes from the application itself, so a new route is included without anyone remembering it. For each route it tries:

- a user of another organization, with the IDs of the victim
- an administrator who names their **own** organization and the victim's resource
- no login at all

Every attempt must fail with 401 or 404, and the victim's data must be unchanged afterwards. Lists must not contain foreign rows.

Row-level security is a second, separate barrier. `row-level-security.test.js` leaves out the organization filter on purpose and shows that the database still returns nothing foreign. The status functions added in this phase run without row-level security, so they check the declared organization themselves and return only IDs. That is tested as well.

### Requests to other servers (SSRF)

- Only public addresses are allowed. Loopback, private, link-local (which includes cloud metadata services), carrier-grade NAT, multicast and reserved ranges are refused, for IPv4, IPv6 and IPv4 written as IPv6.
- The address is checked when the connection is made, and that same address is used. A DNS answer that changes in between has no effect.
- Redirects are followed for GET only, within the same origin, and are checked again. Credentials therefore never reach another host.
- Time and response size are limited.
- Only `https` is allowed.

### Frontend

The content security policy allows scripts, styles, fonts and connections only from RelayOps itself, plus connections to its API. It forbids framing, plugins, foreign form targets and `<base>`. Because pages are static, inline scripts stay allowed: the policy limits what injected code could load or send, but does not stop it from running.

## Dependencies

| Part | Shipped packages | Development tools |
| --- | --- | --- |
| Backend | 0 findings | 19 moderate |
| Frontend | 0 findings | 18 moderate, 4 high |

All findings are in `glob`, `minimatch` and `parse5`, used by Jest, nodemon and jsdom. They need hostile file patterns or HTML, and these tools only read this project's own files. npm's proposed fix downgrades Jest, so it was not applied.

The pipeline runs `npm audit --omit=dev` for both parts and fails on a finding of moderate severity or higher.

## Automated scans

| Scan | Result |
| --- | --- |
| [Semgrep](https://semgrep.dev), rules for JavaScript, Node.js, Express, React, Dockerfiles and secrets | 0 findings, 114 rules on 309 files. Three findings in a file written to be unsafe confirmed that the rules work |
| [Gitleaks](https://gitleaks.io), everything in the repository | 3 hits, all the same made-up test value |

Both were run by hand on 2026-12-29 and are not part of the pipeline.
