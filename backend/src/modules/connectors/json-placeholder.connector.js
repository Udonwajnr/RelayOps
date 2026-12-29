import { BaseConnector } from './base-connector.js';

/** Public sample API. It has no accounts, and changes sent to it are not saved. */
export class JsonPlaceholderConnector extends BaseConnector {
  key = 'json-placeholder';
  name = 'JSONPlaceholder';
  description = 'Free sample data for trying out integrations';
  authTypes = ['NONE'];

  constructor({ baseUrl = 'https://jsonplaceholder.typicode.com' } = {}) {
    super();
    this.baseUrl = baseUrl;
  }

  getBaseUrl() {
    return this.baseUrl;
  }

  getTestRequest() {
    return { method: 'GET', path: '/posts/1' };
  }
}
