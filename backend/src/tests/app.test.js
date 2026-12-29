import { Router } from 'express';
import request from 'supertest';
import { AppError } from '../utils/app-error.js';
import { createTestApp } from './helpers/test-app.js';

const UUID = /^[0-9a-f-]{36}$/;

/** Routes that exist only to drive the shared middleware. */
function probeRouter() {
  const router = Router();
  router.post('/echo', (req, res) => res.json({ data: req.body }));
  router.get('/items/:id', (req, res) => res.json({ data: req.params.id }));
  router.get('/conflict', () => {
    throw new AppError(409, 'CONFLICT', 'Already exists', { details: [{ field: 'slug' }] });
  });
  router.get('/crash', async () => {
    throw new Error('db password is hunter2');
  });
  router.get('/upstream', async () => {
    throw Object.assign(new Error('upstream said no'), { status: 404 });
  });
  return router;
}

describe('routing', () => {
  test('GET /health reports liveness and is not cacheable', async () => {
    const res = await request(createTestApp().app).get('/health').expect(200);
    expect(res.body).toEqual({ data: { status: 'ok', uptimeSeconds: expect.any(Number) } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  test('GET /api/v1 identifies the API version', async () => {
    const res = await request(createTestApp().app).get('/api/v1').expect(200);
    expect(res.body).toEqual({ data: { name: 'RelayOps API', version: 'v1' } });
  });

  test.each(['/nope', '/api/v1/nope', '/api/v2'])('GET %s returns a JSON 404', async (path) => {
    const res = await request(createTestApp().app).get(path).expect(404);
    expect(res.body.error).toEqual({
      code: 'NOT_FOUND',
      message: 'The requested resource was not found',
      requestId: res.headers['x-request-id'],
    });
  });
});

describe('error handling', () => {
  test('AppError keeps its status, code and details', async () => {
    const { app } = createTestApp({ apiRouter: probeRouter() });
    const res = await request(app).get('/api/v1/conflict').expect(409);
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', details: [{ field: 'slug' }] });
  });

  test('unexpected errors are logged but not exposed', async () => {
    const { app, logs } = createTestApp({ apiRouter: probeRouter() });
    const res = await request(app).get('/api/v1/crash').expect(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.text).not.toContain('hunter2');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      level: 50,
      req: { id: res.body.error.requestId },
      err: { message: 'db password is hunter2', stack: expect.any(String) },
    });
  });

  test('a status on an upstream error does not become our status', async () => {
    const { app } = createTestApp({ apiRouter: probeRouter() });
    await request(app).get('/api/v1/upstream').expect(500);
  });

  test('malformed JSON returns 400', async () => {
    const { app } = createTestApp({ apiRouter: probeRouter() });
    const res = await request(app)
      .post('/api/v1/echo')
      .set('Content-Type', 'application/json')
      .send('{"a":')
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  test('an oversized body returns 413', async () => {
    const { app } = createTestApp({ apiRouter: probeRouter() });
    const res = await request(app)
      .post('/api/v1/echo')
      .send({ a: 'x'.repeat(101 * 1024) })
      .expect(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('a malformed URL parameter returns 400', async () => {
    const { app } = createTestApp({ apiRouter: probeRouter() });
    const res = await request(app).get('/api/v1/items/%E0%A4%A').expect(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });
});

describe('request IDs and logging', () => {
  test('generates an ID, and reuses a valid one from the caller', async () => {
    const { app } = createTestApp();
    const generated = await request(app).get('/health');
    expect(generated.headers['x-request-id']).toMatch(UUID);
    const reused = await request(app).get('/health').set('X-Request-Id', 'trace-12345');
    expect(reused.headers['x-request-id']).toBe('trace-12345');
  });

  test.each(['short', 'has spaces in it', 'x'.repeat(129)])('replaces invalid ID %p', async (id) => {
    const res = await request(createTestApp().app).get('/health').set('X-Request-Id', id);
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  test('logs one line per request without credentials', async () => {
    const { app, logs } = createTestApp();
    await request(app).get('/api/v1?token=hunter2').set('Authorization', 'Bearer hunter2');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      level: 30,
      req: { method: 'GET', path: '/api/v1' },
      res: { statusCode: 200 },
    });
    expect(JSON.stringify(logs)).not.toContain('hunter2');
  });

  test('does not log health probes', async () => {
    const { app, logs } = createTestApp();
    await request(app).get('/health');
    expect(logs).toHaveLength(0);
  });
});

describe('security middleware', () => {
  test('sets hardening headers', async () => {
    const { headers } = await request(createTestApp().app).get('/health');
    expect(headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toBeDefined();
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('allows only the configured origin', async () => {
    const { app } = createTestApp({ env: { FRONTEND_URL: 'https://app.example.com' } });
    const allowed = await request(app).get('/api/v1').set('Origin', 'https://app.example.com');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const denied = await request(app).get('/api/v1').set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('rate limits the API but not health probes', async () => {
    const { app } = createTestApp({ env: { RATE_LIMIT_MAX: '1' } });
    await request(app).get('/api/v1').expect(200);
    const res = await request(app)
      .get('/api/v1')
      .set('Origin', 'http://localhost:3000')
      .expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    await request(app).get('/health').expect(200);
  });
});
