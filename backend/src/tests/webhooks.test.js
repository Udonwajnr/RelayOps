import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createPrismaClient } from '../database/client.js';
import { verificationSchema, verifySignature } from '../modules/webhooks/signatures.js';
import { createApi } from './helpers/api.js';
import { createTestApp } from './helpers/test-app.js';
import { OWNER_URL, testEnv } from './helpers/test-env.js';

const SECRET = 'whsec-0123456789abcdef';
const hmac = (payload, { algorithm = 'sha256', encoding = 'hex', secret = SECRET } = {}) =>
  createHmac(algorithm, secret).update(payload).digest(encoding);

describe('signature strategies', () => {
  const now = 1_700_000_000_000;
  const seconds = String(now / 1000);
  const verify = (config, headers, body = 'hello') =>
    verifySignature({
      verification: verificationSchema.parse(config),
      secret: SECRET,
      headers,
      body: Buffer.from(body),
      now,
    });

  test('documented vector: GitHub’s published example', () => {
    // From GitHub's "Validating webhook deliveries" documentation.
    const result = verifySignature({
      verification: verificationSchema.parse({
        strategy: 'hmac-body',
        signatureHeader: 'X-Hub-Signature-256',
        prefix: 'sha256=',
      }),
      secret: "It's a Secret to Everybody",
      headers: {
        'x-hub-signature-256':
          'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17',
      },
      body: Buffer.from('Hello, World!'),
    });
    expect(result).toBeNull();
  });

  test('body signature with SHA-512, as Paystack describes', () => {
    const config = { strategy: 'hmac-body', signatureHeader: 'x-paystack-signature', algorithm: 'sha512' };
    const signature = hmac('hello', { algorithm: 'sha512' });
    expect(verify(config, { 'x-paystack-signature': signature })).toBeNull();
    expect(verify(config, { 'x-paystack-signature': hmac('hello') })).toBe('INVALID_SIGNATURE');
  });

  test('timestamped signature with a custom layout, as Slack describes', () => {
    const config = {
      strategy: 'hmac-timestamped',
      signatureHeader: 'x-slack-signature',
      timestampHeader: 'x-slack-request-timestamp',
      prefix: 'v0=',
      signedPayload: 'v0:{timestamp}:{body}',
    };
    const headers = (timestamp) => ({
      'x-slack-request-timestamp': timestamp,
      'x-slack-signature': `v0=${hmac(`v0:${timestamp}:hello`)}`,
    });
    const at = (offset) => String(now / 1000 + offset);
    expect(verify(config, headers(seconds))).toBeNull();
    expect(verify(config, headers(at(-300)))).toBeNull();
    expect(verify(config, headers(at(-301)))).toBe('STALE_TIMESTAMP');
    expect(verify(config, headers(at(301)))).toBe('STALE_TIMESTAMP');
    expect(verify(config, headers('NaN'))).toBe('MISSING_TIMESTAMP');
    // A captured signature cannot be given a fresh timestamp.
    const replayed = { ...headers(at(-9999)), 'x-slack-request-timestamp': seconds };
    expect(verify(config, replayed)).toBe('INVALID_SIGNATURE');
  });

  test('unsigned verification cannot be configured', () => {
    expect(verificationSchema.safeParse({ strategy: 'none' }).success).toBe(false);
    expect(verify({ strategy: 'hmac-body', signatureHeader: 'x-sig' }, {})).toBe('MISSING_SIGNATURE');
  });
});

describe('endpoints', () => {
  const prisma = createPrismaClient(testEnv.DATABASE_URL);
  const ownerDb = createPrismaClient(OWNER_URL);
  const { app, logs } = createTestApp({ prisma });
  const api = createApi(app);
  let owner;
  let organization;
  let base;
  let integration;

  beforeAll(async () => {
    owner = await api.registerUser('owner');
    organization = await api.createOrganization(owner);
    base = `/organizations/${organization.id}`;
    const body = { connector: 'rest', name: 'x', config: { baseUrl: 'https://api.example.com' } };
    integration = (await api.as(owner).post(`${base}/integrations`, body).expect(201)).body.data;
  });
  afterAll(() => Promise.all([prisma.$disconnect(), ownerDb.$disconnect()]));

  const bodySignature = {
    strategy: 'hmac-body',
    signatureHeader: 'x-signature',
    eventId: { in: 'body', name: 'id' },
  };
  async function createWebhook({ verification = bodySignature, signingSecret = SECRET } = {}) {
    const body = { integrationId: integration.id, name: 'Orders', verification, signingSecret };
    const { data } = (await api.as(owner).post(`${base}/webhooks`, body).expect(201)).body;
    return { ...data, url: data.path, manage: `${base}/webhooks/${data.id}` };
  }
  const deliver = (webhook, body, headers = { 'X-Signature': hmac(body) }) =>
    request(app).post(webhook.url).set('Content-Type', 'application/json').set(headers).send(body);
  const listOf = async (webhook, kind) =>
    (await api.as(owner).get(`${webhook.manage}/${kind}`).expect(200)).body.data;

  test('the URL and a generated secret are shown once and stored safely', async () => {
    const body = { integrationId: integration.id, name: 'Generated', verification: bodySignature };
    const res = await api.as(owner).post(`${base}/webhooks`, body).expect(201);
    const { id, path, signingSecret } = res.body.data;
    const token = path.replace('/hooks/', '');
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    const payload = JSON.stringify({ id: 'evt_1' });
    await deliver({ url: path }, payload, { 'X-Signature': hmac(payload, { secret: signingSecret }) }).expect(202);

    const stored = JSON.stringify(await ownerDb.webhookEndpoint.findUnique({ where: { id } }));
    const shown = (await api.as(owner).get(`${base}/webhooks/${id}`).expect(200)).text;
    const listed = (await api.as(owner).get(`${base}/webhooks`).expect(200)).text;
    for (const text of [stored, shown, listed, JSON.stringify(logs)]) {
      expect(text).not.toContain(token);
      expect(text).not.toContain(signingSecret);
    }
    expect(logs).toContainEqual(
      expect.objectContaining({ req: expect.objectContaining({ path: '/hooks/[REDACTED]' }) }),
    );
  });

  test('a verified event is recorded exactly as it was signed', async () => {
    const webhook = await createWebhook();
    // Unusual spacing would be lost if the body were parsed and serialized again.
    const body = '{ "id":"evt_1",  "total": 10.00 }';
    const res = await deliver(webhook, body).expect(202);
    expect(res.body).toEqual({ data: { status: 'accepted' } });

    const [event] = await listOf(webhook, 'events');
    expect(event).toMatchObject({ status: 'RECEIVED', failureReason: null, processedAt: null });
    expect(event).not.toHaveProperty('body');
    const detail = await api.as(owner).get(`${webhook.manage}/events/${event.id}`).expect(200);
    expect(detail.body.data.body).toBe(body);
    expect(await listOf(webhook, 'deliveries')).toEqual([
      expect.objectContaining({ outcome: 'ACCEPTED', eventId: event.id, bodyBytes: body.length }),
    ]);
  });

  test.each([
    ['a wrong signature', { 'X-Signature': hmac('other') }, 'INVALID_SIGNATURE'],
    ['another secret', { 'X-Signature': hmac('{"id":1}', { secret: 'x'.repeat(16) }) }, 'INVALID_SIGNATURE'],
    ['no signature', {}, 'MISSING_SIGNATURE'],
  ])('%s is refused, and the attempt is recorded', async (_, headers, failureReason) => {
    const webhook = await createWebhook();
    const res = await deliver(webhook, '{"id":1}', headers).expect(401);
    expect(res.text).not.toContain(failureReason === 'MISSING_SIGNATURE' ? failureReason : 'hmac');
    expect(await listOf(webhook, 'events')).toEqual([]);
    expect(await listOf(webhook, 'deliveries')).toEqual([
      expect.objectContaining({ outcome: 'REJECTED', failureReason, eventId: null }),
    ]);
  });

  test('a stale but correctly signed request is refused', async () => {
    const verification = {
      strategy: 'hmac-timestamped',
      signatureHeader: 'x-signature',
      timestampHeader: 'x-timestamp',
    };
    const webhook = await createWebhook({ verification });
    const signedAt = (timestamp) => ({
      'X-Timestamp': String(timestamp),
      'X-Signature': hmac(`${timestamp}.{}`),
    });
    const now = Math.floor(Date.now() / 1000);
    await deliver(webhook, '{}', signedAt(now)).expect(202);
    await deliver(webhook, '{}', signedAt(now - 3600)).expect(401);
    const [latest] = await listOf(webhook, 'deliveries');
    expect(latest.failureReason).toBe('STALE_TIMESTAMP');
  });

  test('repeated deliveries of one event are recorded once, even together', async () => {
    const webhook = await createWebhook();
    const body = JSON.stringify({ id: 'evt_dup' });
    const results = await Promise.all(Array.from({ length: 5 }, () => deliver(webhook, body)));
    const statuses = results.map((res) => res.body.data.status).sort();
    expect(statuses).toEqual(['accepted', 'duplicate', 'duplicate', 'duplicate', 'duplicate']);
    expect(results.every((res) => res.status === 202)).toBe(true);
    // Same ID with other content, as when a sender adds a retry counter.
    const retried = await deliver(webhook, JSON.stringify({ id: 'evt_dup', attempt: 2 }));
    expect(retried.body.data.status).toBe('duplicate');
    expect(await listOf(webhook, 'events')).toHaveLength(1);
    expect(await listOf(webhook, 'deliveries')).toHaveLength(6);

    // Another endpoint may see the same ID.
    const second = await deliver(await createWebhook(), body);
    expect(second.body.data.status).toBe('accepted');
  });

  test('without an event ID, identical bodies count as one event', async () => {
    const webhook = await createWebhook({
      verification: { strategy: 'hmac-body', signatureHeader: 'x-signature' },
    });
    const send = async (body) => (await deliver(webhook, body).expect(202)).body.data.status;
    expect([await send('{"a":1}'), await send('{"a":1}'), await send('{"a":2}')]).toEqual([
      'accepted',
      'duplicate',
      'accepted',
    ]);
  });

  test('verified but unreadable events are kept as failed', async () => {
    const webhook = await createWebhook();
    await deliver(webhook, 'not json').expect(202);
    const nul = '{"a":"\u0000"}';
    await deliver(webhook, nul).expect(202);
    const events = await api.as(owner).get(`${webhook.manage}/events?status=FAILED`).expect(200);
    expect(events.body.data.map(({ failureReason }) => failureReason)).toEqual([
      'INVALID_PAYLOAD',
      'INVALID_PAYLOAD',
    ]);
  });

  test('replacing the secret takes effect at once', async () => {
    const webhook = await createWebhook();
    const next = 'another-secret-value-123';
    const res = await api.as(owner).patch(webhook.manage, { signingSecret: next }).expect(200);
    expect(res.text).not.toContain(next);
    await deliver(webhook, '{"id":1}').expect(401);
    await deliver(webhook, '{"id":1}', { 'X-Signature': hmac('{"id":1}', { secret: next }) }).expect(202);
  });

  test('unknown, disabled and deleted endpoints all give the same 404', async () => {
    const webhook = await createWebhook();
    const messageOf = async (target) => (await deliver(target, '{}').expect(404)).body.error.message;
    const unknown = await messageOf({ url: `/hooks/${randomUUID()}` });
    await api.as(owner).patch(webhook.manage, { enabled: false }).expect(200);
    expect(await messageOf(webhook)).toBe(unknown);
    await api.as(owner).patch(webhook.manage, { enabled: true }).expect(200);
    await api.as(owner).patch(`${base}/integrations/${integration.id}`, { enabled: false });
    expect(await messageOf(webhook)).toBe(unknown);
    await api.as(owner).patch(`${base}/integrations/${integration.id}`, { enabled: true });
    await deliver(webhook, '{"id":1}').expect(202);
    await api.as(owner).delete(webhook.manage).expect(204);
    expect(await messageOf(webhook)).toBe(unknown);
  });

  test('oversized bodies are refused and receiving is rate limited', async () => {
    const webhook = await createWebhook();
    await deliver(webhook, 'x'.repeat(1024 * 1024 + 1)).expect(413);
    const limited = createTestApp({ prisma, env: { WEBHOOK_RATE_LIMIT_MAX: '1' } }).app;
    const send = () => request(limited).post(webhook.url).set('X-Signature', hmac('{}')).send('{}');
    await send().expect(202);
    await send().expect(429);
  });

  test('only admins of the organization can manage endpoints and read events', async () => {
    const webhook = await createWebhook();
    await deliver(webhook, '{"id":1}').expect(202);
    const [event] = await listOf(webhook, 'events');
    const member = await api.addMember(organization, owner, 'MEMBER');
    const mallory = await api.registerUser('mallory');
    const own = `/organizations/${(await api.createOrganization(mallory)).id}`;

    const attempts = (user, prefix) => {
      const client = api.as(user);
      const path = `${prefix}/webhooks/${webhook.id}`;
      return [
        client.get(path),
        client.patch(path, { enabled: false }),
        client.delete(path),
        client.get(`${path}/events`),
        client.get(`${path}/events/${event.id}`),
        client.get(`${path}/deliveries`),
      ];
    };
    const statuses = async (requests) => [...new Set((await Promise.all(requests)).map((r) => r.status))];
    expect(await statuses(attempts(undefined, base))).toEqual([401]);
    expect(await statuses(attempts(member, base))).toEqual([403]);
    expect(await statuses(attempts(mallory, base))).toEqual([404]);
    expect(await statuses(attempts(mallory, own))).toEqual([404]);
    // Nor can an endpoint be attached to another organization's integration.
    const body = { integrationId: integration.id, name: 'x', verification: bodySignature };
    await api.as(mallory).post(`${own}/webhooks`, body).expect(404);
    await api.as(owner).get(webhook.manage).expect(200);
  });
});
