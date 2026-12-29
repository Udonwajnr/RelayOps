import { JsonPlaceholderConnector } from './json-placeholder.connector.js';
import { PostmanEchoConnector } from './postman-echo.connector.js';
import { createConnectorRegistry } from './registry.js';
import { RestConnector } from './rest.connector.js';

/** Add new connectors here, then run `npm run db:setup` to list them in the catalog. */
export const defaultConnectors = createConnectorRegistry([
  new RestConnector(),
  new JsonPlaceholderConnector(),
  new PostmanEchoConnector(),
]);
