import { ApiError, get, getAll, post, refreshSession } from '@/lib/api-client';
import { login, logout } from '@/lib/session';
import { failure, mockApi, session } from './helpers/app';

const expired = failure(401, 'UNAUTHENTICATED');
const catchError = (promise) => promise.then(() => null, (error) => error);

test('repeats a request once after refreshing an expired token', async () => {
  const api = mockApi({
    'GET /thing': ({ headers }) => (headers.authorization === 'Bearer new' ? { data: 1 } : expired),
    'POST /auth/refresh': session('new'),
  });
  await expect(get('/thing')).resolves.toEqual({ data: 1 });
  expect(api.calls.map(({ path }) => path)).toEqual(['/thing', '/auth/refresh', '/thing']);
});

test('requests at the same time share one refresh', async () => {
  const api = mockApi({
    'GET /thing': ({ headers }) => (headers.authorization === 'Bearer new' ? { data: 1 } : expired),
    'POST /auth/refresh': session('new'),
  });
  await Promise.all([get('/thing'), get('/thing'), get('/thing')]);
  expect(api.sent('POST', '/auth/refresh')).toHaveLength(1);
});

test('does not refresh for ever', async () => {
  const api = mockApi({ 'GET /thing': expired, 'POST /auth/refresh': session() });
  expect(await catchError(get('/thing'))).toMatchObject({ status: 401 });
  expect(api.sent('GET', '/thing')).toHaveLength(2);
});

test('waits when another tab is refreshing', async () => {
  let attempts = 0;
  mockApi({ 'POST /auth/refresh': () => ((attempts += 1) === 1 ? failure(409, 'REFRESH_CONFLICT') : session()) });
  await expect(refreshSession()).resolves.toMatchObject({ name: 'Ada' });
  expect(attempts).toBe(2);
});

test('sends the cookie, and the token only in the header', async () => {
  const api = mockApi({ 'POST /auth/login': session('secret-token'), 'GET /thing': { data: 1 } });
  await login({ email: 'a@b.co', password: 'x' });
  await get('/thing');
  expect(api.calls[1].headers.authorization).toBe('Bearer secret-token');
  expect(global.fetch.mock.calls[0][1].credentials).toBe('include');
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret-token');
});

test('logout forgets the token even when the API fails', async () => {
  const api = mockApi({ 'POST /auth/login': session(), 'POST /auth/logout': failure(500, 'INTERNAL_ERROR'), 'GET /thing': { data: 1 } });
  await login({});
  await catchError(logout());
  await get('/thing');
  expect(api.calls.at(-1).headers.authorization).toBeUndefined();
});

describe('errors', () => {
  test('keep code, details and request ID', async () => {
    mockApi({ 'POST /thing': failure(400, 'VALIDATION_ERROR', 'Invalid', [{ field: 'name', message: 'Required' }]) });
    const error = await catchError(post('/thing', {}));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', requestId: 'request-1', details: [{ field: 'name' }] });
  });
  test('say how long to wait after too many requests', async () => {
    mockApi({ 'GET /thing': { ...failure(429, 'RATE_LIMITED'), headers: { 'retry-after': '30' } } });
    expect(await catchError(get('/thing'))).toMatchObject({ retryAfter: 30, message: expect.stringContaining('30 seconds') });
  });
  test('explain an unreachable API', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await catchError(get('/thing'))).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });
  test('explain an answer that is not JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 502, headers: new Headers(), text: async () => '<html>' });
    expect(await catchError(get('/thing'))).toMatchObject({ status: 502, code: 'INVALID_RESPONSE' });
  });
  test('a cancelled request is not reported as a failure', async () => {
    mockApi({ 'GET /thing': { data: 1 } });
    expect(await catchError(get('/thing', { signal: AbortSignal.abort() }))).not.toBeInstanceOf(ApiError);
  });
});

test('reads all pages of a list', async () => {
  mockApi({ 'GET /things': ({ query }) => (query.cursor ? { data: [3], meta: { nextCursor: null } } : { data: [1, 2], meta: { nextCursor: 'c' } }) });
  await expect(getAll('/things')).resolves.toEqual([1, 2, 3]);
});
