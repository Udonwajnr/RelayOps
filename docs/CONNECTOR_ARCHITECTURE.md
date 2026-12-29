# Connector Architecture

A connector tells the [integration engine](INTEGRATION_ENGINE.md) how one kind of service works. It only describes requests and interprets responses. It never opens a connection, sees a credential or touches the database, so a faulty connector cannot bypass the security controls.

## Interface

Connectors extend `BaseConnector` in `backend/src/modules/connectors/base-connector.js`.

| Member | Purpose | Default |
| --- | --- | --- |
| `key` | Permanent identifier, stored with integrations | Required |
| `name`, `description` | Shown in the catalog | Required |
| `authTypes` | Accepted credential types | All |
| `configSchema` | Zod schema for settings | Headers, timeout, retry |
| `getBaseUrl(config)` | Address that all requests stay under | Required |
| `getTestRequest(config)` | Harmless request that proves the connection works | `GET /` |
| `buildRequest(config, input)` | Turns input into a request | Joins path, query, headers, body |
| `normalizeData(response)` | Shapes the data returned to the caller | Unchanged |
| `detectError(response)` | Returns `null`, or `{ code, message, retryable }` | Based on HTTP status |

## Included connectors

| Key | Service | Credentials | Verified |
| --- | --- | --- | --- |
| `rest` | Any HTTPS API | All types | Mock servers |
| `json-placeholder` | Public sample data | None | Mock servers, and one manual run against the real service on 2026-12-28 |
| `postman-echo` | Public echo service | All types | Mock servers only |

The two example services are free, public and need no account. Do not send them real credentials or customer data. Automated tests never contact them.

## Adding a connector

1. Create `my-service.connector.js`:

   ```js
   import { BaseConnector } from './base-connector.js';

   export class SlackConnector extends BaseConnector {
     key = 'slack';
     name = 'Slack';
     description = 'Send messages to Slack channels';
     authTypes = ['BEARER'];

     getBaseUrl() {
       return 'https://slack.com/api';
     }

     getTestRequest() {
       return { method: 'GET', path: '/auth.test' };
     }

     // Slack reports most failures inside a 200 response.
     detectError(response) {
       if (response.data?.ok === false) {
         return { code: 'UPSTREAM_REJECTED', message: 'Slack rejected the request' };
       }
       return super.detectError(response);
     }
   }
   ```

2. Add it to the list in `connectors/index.js`.
3. Run `npm run db:setup`, which adds it to the catalog.
4. Test it against a mock server. State in the table above whether it has been tried with the real service.

This is an example, not a working Slack integration. The engine needs no change: a test registers a connector of this shape and runs it.

Rules:

- Error messages must be fixed text. Do not copy text from the response, which could contain anything.
- Never change a `key` once integrations use it.
- A fixed address belongs in code, not in settings.

## Catalog table

Code defines what a connector does; the `connectors` table lists what is available. Setting `enabled` to false stops that connector for every organization at once, for example during a security incident. `db:setup` keeps names up to date and does not switch a disabled connector back on.
