import jwt from 'jsonwebtoken';
import { createPrismaClient } from '../database/client.js';
import { hashToken } from '../utils/secure-token.js';
import {
  PASSWORD,
  cookiePair,
  createApi,
  duringTransaction,
  refreshCookie,
  uniqueEmail,
} from './helpers/api.js';
import { authRepository } from '../modules/auth/auth.repository.js';
import { createTestApp } from './helpers/test-app.js';
import { testEnv } from './helpers/test-env.js';

const prisma = createPrismaClient(testEnv.DATABASE_URL);
const { app, logs } = createTestApp({ prisma });
const api = createApi(app);
const anonymous = api.as();

afterAll(() => prisma.$disconnect());

const refresh = (cookie) => anonymous.post('/auth/refresh').set('Cookie', cookie);
const rowFor = (cookie) =>
  prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(cookie.split('=')[1]) } });
const signToken = (claims, { secret = testEnv.JWT_SECRET, ...options } = {}) =>
  jwt.sign(claims, secret, {
    issuer: 'relayops',
    audience: 'relayops-api',
    expiresIn: 60,
    ...options,
  });

describe('registration', () => {
  test('creates a user, signs them in and never returns the password', async () => {
    const email = uniqueEmail();
    const body = { email: ` ${email.toUpperCase()} `, password: PASSWORD, name: 'Ada' };
    const res = await anonymous.post('/auth/register', body).expect(201);

    expect(res.body.data).toEqual({
      user: { id: expect.any(String), email, name: 'Ada', createdAt: expect.any(String) },
      accessToken: expect.any(String),
      expiresIn: 900,
    });
    expect(res.headers['cache-control']).toBe('no-store');
    const stored = await prisma.user.findUnique({ where: { email } });
    expect(stored.passwordHash).toMatch(/^\$2b\$/);
  });

  test('sets a cookie that scripts and other sites cannot use', async () => {
    const body = { email: uniqueEmail(), password: PASSWORD, name: 'Ada' };
    const cookie = refreshCookie(await anonymous.post('/auth/register', body));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookie).not.toMatch(/Secure/);

    const env = { NODE_ENV: 'production', FRONTEND_URL: 'https://a.example', BCRYPT_COST: '12', RATE_LIMIT_STORE: 'memory' };
    const production = createApi(createTestApp({ prisma, env }).app).as();
    const res = await production.post('/auth/register', { ...body, email: uniqueEmail() });
    expect(refreshCookie(res)).toMatch(/Secure/);
  });

  test('rejects an email that is already registered, in any case', async () => {
    const { email } = await api.registerUser();
    const body = { email: email.toUpperCase(), password: PASSWORD, name: 'Eve' };
    const res = await anonymous.post('/auth/register', body).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  test.each([
    ['a short password', { password: 'short' }, 'password'],
    ['a password over 72 bytes', { password: 'é'.repeat(37) }, 'password'],
    ['a password containing the email', { password: 'xx-ada@example.com' }, 'password'],
    ['an invalid email', { email: 'nope' }, 'email'],
    ['a name with control characters', { name: 'a\u0000b' }, 'name'],
    ['a missing name', { name: undefined }, 'name'],
    ['an unknown field', { isAdmin: true }, ''],
  ])('rejects %s', async (_, change, field) => {
    const body = { email: 'ada@example.com', password: PASSWORD, name: 'Ada', ...change };
    const res = await anonymous.post('/auth/register', body).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([
      { in: 'body', field, message: expect.any(String) },
    ]);
  });

  test('a request without a body is a validation error', async () => {
    await anonymous.post('/auth/register').expect(400);
  });
});

describe('login', () => {
  test('succeeds with the right password', async () => {
    const user = await api.registerUser();
    const body = { email: user.email, password: PASSWORD };
    const res = await anonymous.post('/auth/login', body).expect(200);
    expect(res.body.data.user.id).toBe(user.id);
    await api.as(res.body.data).get('/auth/me').expect(200);
  });

  test('gives the same answer for a wrong password and an unknown email', async () => {
    const { email } = await api.registerUser();
    const wrong = await anonymous.post('/auth/login', { email, password: 'wrong' }).expect(401);
    const unknown = await anonymous
      .post('/auth/login', { email: uniqueEmail(), password: PASSWORD })
      .expect(401);
    const visible = ({ body: { error } }) => ({ code: error.code, message: error.message });
    expect(visible(wrong)).toEqual(visible(unknown));
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(refreshCookie(wrong)).toBeUndefined();
  });

  test('a disabled user cannot log in, refresh or use an existing token', async () => {
    const user = await api.registerUser();
    await prisma.user.update({ where: { id: user.id }, data: { disabledAt: new Date() } });
    await anonymous.post('/auth/login', { email: user.email, password: PASSWORD }).expect(401);
    await refresh(user.cookie).expect(401);
    await api.as(user).get('/auth/me').expect(401);
  });

  test('is rate limited, while other endpoints keep working', async () => {
    const limited = createApi(createTestApp({ prisma, env: { AUTH_RATE_LIMIT_MAX: '2' } }).app).as();
    const body = { email: uniqueEmail(), password: 'wrong' };
    await limited.post('/auth/login', body).expect(401);
    await limited.post('/auth/login', body).expect(401);
    const res = await limited.post('/auth/login', body).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    await limited.post('/auth/register', {}).expect(429);
    await limited.get('/').expect(200);
  });
});

describe('access tokens', () => {
  let user;
  let sid;
  beforeAll(async () => {
    user = await api.registerUser();
    ({ sid } = jwt.decode(user.accessToken));
  });
  const me = (accessToken) => api.as({ accessToken }).get('/auth/me');

  test('identify the current user', async () => {
    const res = await me(user.accessToken).expect(200);
    const { id, email, name } = user;
    expect(res.body.data).toEqual({ id, email, name, createdAt: expect.any(String) });
  });

  test('a correctly signed token is accepted (control for the cases below)', async () => {
    await me(signToken({ sid }, { subject: user.id })).expect(200);
  });

  test.each([
    ['expired', () => signToken({ sid }, { subject: user.id, expiresIn: -1 })],
    ['signed with another key', () => signToken({ sid }, { subject: user.id, secret: 'x'.repeat(40) })],
    ['signed with another algorithm', () => signToken({ sid }, { subject: user.id, algorithm: 'HS512' })],
    ['for another audience', () => signToken({ sid }, { subject: user.id, audience: 'other' })],
    ['from another issuer', () => signToken({ sid }, { subject: user.id, issuer: 'other' })],
    ['unsigned', () => signToken({ sid }, { subject: user.id, algorithm: 'none', secret: '' })],
    ['for a session of another user', () => signToken({ sid }, { subject: sid })],
    ['malformed', () => 'garbage'],
  ])('rejects a token that is %s', async (_, makeToken) => {
    const res = await me(makeToken()).expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('rejects a missing header and other schemes', async () => {
    await anonymous.get('/auth/me').expect(401);
    await anonymous.get('/auth/me').set('Authorization', 'Basic abc').expect(401);
  });
});

describe('refresh', () => {
  test('rotates the token and keeps the original session expiry', async () => {
    const user = await api.registerUser();
    const res = await refresh(user.cookie).expect(200);
    const rotated = cookiePair(res);
    expect(rotated).not.toBe(user.cookie);
    await api.as(res.body.data).get('/auth/me').expect(200);

    const [before, after] = await Promise.all([rowFor(user.cookie), rowFor(rotated)]);
    expect(before.usedAt).not.toBeNull();
    expect(after.expiresAt).toEqual(before.expiresAt);
    await refresh(rotated).expect(200);
  });

  test('of two simultaneous requests one wins, and the session survives', async () => {
    const user = await api.registerUser();
    const results = await Promise.all([refresh(user.cookie), refresh(user.cookie)]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    const winner = results.find((res) => res.status === 200);
    expect(refreshCookie(results.find((res) => res.status === 409))).toBeUndefined();
    await refresh(cookiePair(winner)).expect(200);
  });

  test('later reuse of an old token revokes the whole session', async () => {
    const user = await api.registerUser();
    const res = await refresh(user.cookie).expect(200);
    const { id } = await rowFor(user.cookie);
    const usedAt = new Date(Date.now() - 60_000);
    await prisma.refreshToken.update({ where: { id }, data: { usedAt } });

    await refresh(user.cookie).expect(401);
    await refresh(cookiePair(res)).expect(401);
    await api.as(res.body.data).get('/auth/me').expect(401);
    expect(logs).toContainEqual(expect.objectContaining({ userId: user.id, level: 40 }));
  });

  test('a refresh that overlaps a revocation cannot outlive it', async () => {
    const user = await api.registerUser();
    const { familyId } = await rowFor(user.cookie);
    const res = await duringTransaction(
      prisma,
      async (tx) => {
        await authRepository.lockFamily(tx, familyId);
        await authRepository.revokeFamily(tx, familyId);
      },
      () => refresh(user.cookie),
    );
    expect(res.status).toBe(401);
  });

  test('rejects expired, unknown and missing tokens', async () => {
    const user = await api.registerUser();
    const { id } = await rowFor(user.cookie);
    await prisma.refreshToken.update({ where: { id }, data: { expiresAt: new Date(0) } });
    await refresh(user.cookie).expect(401);
    await refresh('relayops_refresh=unknown').expect(401);
    await anonymous.post('/auth/refresh').expect(401);
  });
});

describe('logout', () => {
  test('revokes the session at once, including its access token', async () => {
    const user = await api.registerUser();
    const other = await anonymous.post('/auth/login', { email: user.email, password: PASSWORD });

    const res = await anonymous.post('/auth/logout').set('Cookie', user.cookie).expect(204);
    expect(refreshCookie(res)).toMatch(/^relayops_refresh=;/);
    await api.as(user).get('/auth/me').expect(401);
    await refresh(user.cookie).expect(401);
    // Sessions on other devices are unaffected.
    await api.as(other.body.data).get('/auth/me').expect(200);
  });

  test('succeeds without a session', async () => {
    await anonymous.post('/auth/logout').expect(204);
    await anonymous.post('/auth/logout').set('Cookie', 'relayops_refresh=unknown').expect(204);
  });
});

test('no credential reaches the logs', async () => {
  const user = await api.registerUser();
  await refresh(user.cookie).expect(200);
  const output = JSON.stringify(logs);
  expect(output).not.toContain(PASSWORD);
  expect(output).not.toContain(user.accessToken);
  expect(output).not.toContain(user.cookie.split('=')[1]);
});
