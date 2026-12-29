import { BaseConnector } from './base-connector.js';

/** Public service that returns what it receives. Useful for checking requests. */
export class PostmanEchoConnector extends BaseConnector {
  key = 'postman-echo';
  name = 'Postman Echo';
  description = 'Echoes requests back, for checking headers, queries and bodies';

  constructor({ baseUrl = 'https://postman-echo.com' } = {}) {
    super();
    this.baseUrl = baseUrl;
  }

  getBaseUrl() {
    return this.baseUrl;
  }

  getTestRequest() {
    return { method: 'GET', path: '/get' };
  }

  /** Reduces the echo to one shape, whichever method was used. */
  normalizeData({ data }) {
    if (data === null || typeof data !== 'object' || !data.headers) return data;
    return { query: data.args ?? {}, headers: data.headers, body: data.json ?? data.data ?? null };
  }
}
