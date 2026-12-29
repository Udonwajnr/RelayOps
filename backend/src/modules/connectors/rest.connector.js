import { z } from 'zod';
import { BaseConnector, commonConfigSchema } from './base-connector.js';

/** Any HTTP API, at an address the customer provides. */
export class RestConnector extends BaseConnector {
  key = 'rest';
  name = 'REST API';
  description = 'Connect to any HTTP API by its base URL';
  configSchema = commonConfigSchema.extend({
    baseUrl: z
      .url()
      .max(2000)
      .refine((url) => !/[?#]/.test(url), 'Must not contain a query or fragment'),
    testPath: z.string().startsWith('/').max(2000).default('/'),
  });

  getBaseUrl(config) {
    return config.baseUrl;
  }

  getTestRequest(config) {
    return { method: 'GET', path: config.testPath };
  }
}
