/** Definitions in the format of the API, with every default written out. */
export const INTEGRATION_ID = '3f0e8a53-4c1e-4f0c-8a51-0f1f2f3f4f5f';
export const WEBHOOK_ID = '5b1d9c52-7f7c-4d55-9f0a-2a3b4c5d6e7f';

export const http = (id, extra = {}, request = {}) => ({
  id,
  onError: 'stop',
  type: 'http',
  integrationId: INTEGRATION_ID,
  request: { method: 'GET', path: '/items', query: {}, headers: {}, ...request },
  timeoutSeconds: 30,
  retry: { maxAttempts: 1, delaySeconds: 10 },
  ...extra,
});
export const wait = (id, seconds = 60) => ({ id, onError: 'stop', type: 'delay', seconds });
export const transform = (id, output = { ok: 'yes' }) => ({ id, onError: 'stop', type: 'transform', output });
export const condition = (id, yes = [], no = [], rules) => ({
  id,
  onError: 'stop',
  type: 'condition',
  match: 'all',
  rules: rules ?? [{ left: '{{trigger.body.total}}', operator: 'greater_than', right: 100 }],
  then: yes,
  else: no,
});
export const define = (steps, trigger = { type: 'manual' }) => ({
  schemaVersion: 1,
  trigger,
  settings: { maxDurationSeconds: 3600 },
  steps,
});
export const EVERYTHING = define(
  [
    http('fetch', { name: 'Fetch order', retry: { maxAttempts: 3, delaySeconds: 5 } }, { query: { id: '{{trigger.body.id}}' }, headers: { 'X-Trace': '{{execution.id}}' } }),
    condition(
      'is_large',
      [http('notify', { onError: 'continue' }, { method: 'POST', path: '/messages', body: { text: 'Order {{trigger.body.id ?? "?"}}', tags: [1, null, true] } }), wait('pause', 90)],
      [condition('nested', [transform('small', '{{steps.fetch.output}}')], [])],
      [
        { left: '{{steps.fetch.output.total}}', operator: 'greater_than', right: 100 },
        { left: '{{steps.fetch.output.email}}', operator: 'exists' },
        { left: '5', operator: 'equals', right: null },
      ],
    ),
    transform('result', { id: '{{trigger.body.id}}', state: '{{steps.notify.status}}' }),
  ],
  { type: 'webhook', webhookId: WEBHOOK_ID },
);
