import { BaseConnector } from '../modules/connectors/base-connector.js';
import { defaultConnectors } from '../modules/connectors/index.js';
import { PostmanEchoConnector } from '../modules/connectors/postman-echo.connector.js';
import { createConnectorRegistry } from '../modules/connectors/registry.js';
import { RestConnector } from '../modules/connectors/rest.connector.js';

class Minimal extends BaseConnector {
  key = 'minimal';
  name = 'Minimal';
  description = 'For tests';
}

describe('registry', () => {
  test('contains the built-in connectors, which all describe themselves', () => {
    const connectors = defaultConnectors.list();
    expect(connectors.map(({ key }) => key)).toEqual(['rest', 'json-placeholder', 'postman-echo']);
    for (const connector of connectors) {
      const config = connector.configSchema.parse(
        connector.key === 'rest' ? { baseUrl: 'https://api.example.com' } : {},
      );
      expect(new URL(connector.getBaseUrl(config)).protocol).toBe('https:');
      expect(connector.getTestRequest(config).method).toBe('GET');
    }
  });

  test('refuses duplicates, bad keys and objects of another type', () => {
    expect(() => createConnectorRegistry([new Minimal(), new Minimal()])).toThrow(/twice/);
    expect(() => createConnectorRegistry([{ key: 'x' }])).toThrow(/extend BaseConnector/);
    const unnamed = Object.assign(new Minimal(), { key: 'Not Valid' });
    expect(() => createConnectorRegistry([unnamed])).toThrow(/needs a key/);
  });
});

describe('request building', () => {
  const connector = new RestConnector();
  const config = connector.configSchema.parse({
    baseUrl: 'https://api.example.com/v2/',
    headers: { 'X-Tenant': 'acme' },
  });
  const build = (input) => connector.buildRequest(config, { method: 'GET', path: '/', ...input });

  test('joins path, query, headers and body', () => {
    const request = build({
      method: 'POST',
      path: '/items',
      query: { q: 'a b&c' },
      headers: { 'x-tenant': 'other' },
      body: { a: 1 },
    });
    expect(request.url.href).toBe('https://api.example.com/v2/items?q=a+b%26c');
    expect(request.headers).toMatchObject({
      'x-tenant': 'other',
      'content-type': 'application/json',
    });
    expect(request.body.toString()).toBe('{"a":1}');
  });

  test.each(['/../admin', '/%2e%2e/admin', '/..\\admin', '/x/../../admin'])(
    'refuses %s, which leaves the base path',
    (path) => {
      expect(() => build({ path })).toThrow(/within the base URL/);
    },
  );

  test.each(['//evil.example/x', '/\\evil.example', '/@evil.example'])(
    'keeps %s on the configured host',
    (path) => {
      expect(build({ path }).url.origin).toBe('https://api.example.com');
    },
  );

  test.each(['Host', 'Content-Length', 'X-Forwarded-For', 'Cookie', 'Authorization', 'X-Api-Key'])(
    'does not accept %s as a plain header',
    (name) => {
      const input = { baseUrl: 'https://a.example', headers: { [name]: 'x' } };
      expect(connector.configSchema.safeParse(input).success).toBe(false);
    },
  );
});

test('statuses are classified, and only temporary ones can be retried', () => {
  const connector = new Minimal();
  const classify = (status) => {
    const error = connector.detectError({ status });
    return error && [error.code, error.retryable ?? false];
  };
  expect(classify(204)).toBeNull();
  expect(classify(401)).toEqual(['UPSTREAM_AUTH_FAILED', false]);
  expect(classify(404)).toEqual(['UPSTREAM_REJECTED', false]);
  expect(classify(429)).toEqual(['UPSTREAM_RATE_LIMITED', true]);
  expect(classify(503)).toEqual(['UPSTREAM_ERROR', true]);
});

test('Postman Echo responses get one shape for every method', () => {
  const connector = new PostmanEchoConnector();
  const normalize = (data) => connector.normalizeData({ data });
  expect(normalize({ args: { a: '1' }, headers: { h: 'x' } })).toEqual({
    query: { a: '1' },
    headers: { h: 'x' },
    body: null,
  });
  expect(normalize({ args: {}, headers: {}, json: { b: 2 } }).body).toEqual({ b: 2 });
});
