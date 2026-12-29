import { define, INTEGRATION_ID, wait } from './definitions';

export const workflow = (extra = {}) => ({
  id: 'wf-1',
  name: 'Sync orders',
  description: null,
  status: 'INACTIVE',
  revision: 1,
  publishedVersion: null,
  hasUnpublishedChanges: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  definition: define([wait('first'), wait('second')]),
  ...extra,
});
export const integration = (extra = {}) => ({
  id: INTEGRATION_ID,
  name: 'Orders API',
  connector: 'rest',
  enabled: true,
  connectionStatus: 'UNTESTED',
  lastTestedAt: null,
  config: { baseUrl: 'https://api.example.com', testPath: '/', timeoutMs: 10_000, headers: {}, retry: { maxAttempts: 1, baseDelayMs: 500 } },
  credentials: { type: 'NONE', configured: false, updatedAt: null, expiresAt: null },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});
export const execution = (extra = {}) => ({
  id: 'ex-1',
  workflowId: 'wf-1',
  version: 1,
  status: 'SUCCEEDED',
  trigger: 'MANUAL',
  error: null,
  input: { type: 'manual', body: { id: 7 } },
  requestId: 'request-1',
  createdAt: '2026-01-02T10:00:00.000Z',
  startedAt: '2026-01-02T10:00:01.000Z',
  finishedAt: '2026-01-02T10:00:03.000Z',
  deadlineAt: '2026-01-02T11:00:00.000Z',
  steps: [],
  ...extra,
});
export const HEALTH = { data: [{ name: 'workflow-executions', status: 'ok' }] };
/** As GET /connectors describes it. */
export const REST_CONNECTOR = {
  key: 'rest',
  name: 'REST API',
  description: 'Connect to any HTTP API by its base URL',
  authTypes: ['NONE', 'API_KEY', 'BEARER', 'BASIC', 'OAUTH2'],
  configSchema: {
    type: 'object',
    properties: { headers: {}, timeoutMs: {}, retry: {}, baseUrl: { type: 'string', format: 'uri' }, testPath: { type: 'string' } },
    required: ['baseUrl'],
  },
};
