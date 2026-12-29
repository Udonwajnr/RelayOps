/**
 * The only place that talks to the API. It holds the access token in memory,
 * where scripts from other pages and later visits cannot find it. The refresh
 * token is an HttpOnly cookie that JavaScript never sees.
 */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');
/** Webhook URLs are outside /api/v1. */
export const API_ORIGIN = API_URL.replace(/\/api\/v1$/, '');

const TIMEOUT_MS = 20_000;
const CONFLICT_RETRIES = 3;

export class ApiError extends Error {
  constructor({ status, code, message, details = [], requestId = null, retryAfter = null }) {
    super(message);
    this.name = 'ApiError';
    Object.assign(this, { status, code, details, requestId, retryAfter });
  }
}

let accessToken = null;
let refreshing = null;
const listeners = { session: () => {}, expired: () => {} };

/** The session store registers here, so that the client does not depend on it. */
export function onSessionChange({ session, expired }) {
  Object.assign(listeners, { session, expired });
}
export function forgetToken() {
  accessToken = null;
}

function toUrl(path, query = {}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(name, value);
  }
  const text = params.toString();
  return `${API_URL}${path}${text && `?${text}`}`;
}

async function send(path, { method = 'GET', body, query, headers, signal, timeoutMs = TIMEOUT_MS }) {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response;
  let text;
  try {
    response = await fetch(toUrl(path, query), {
      method,
      credentials: 'include',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(accessToken && { authorization: `Bearer ${accessToken}` }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    text = await response.text();
  } catch (err) {
    // The caller lost interest. This is not a failure to report.
    if (signal?.aborted) throw err;
    throw timeout.aborted
      ? new ApiError({ status: 0, code: 'TIMEOUT', message: 'RelayOps took too long to answer. Try again.' })
      : new ApiError({
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'RelayOps could not be reached. Check your connection and try again.',
        });
  }

  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    // Handled below: without a payload there is neither data nor an error.
  }
  if (response.ok && (payload || !text)) return payload ?? { data: null };

  const seconds = Number(response.headers.get('retry-after'));
  const retryAfter = response.status === 429 && seconds > 0 ? seconds : null;
  const error = payload?.error ?? {
    code: 'INVALID_RESPONSE',
    message: 'RelayOps gave an unexpected answer. Try again.',
    requestId: response.headers.get('x-request-id'),
  };
  throw new ApiError({
    ...error,
    status: response.status,
    retryAfter,
    message: retryAfter ? `Too many requests. Try again in ${retryAfter} seconds.` : error.message,
  });
}

function startSession({ data }) {
  accessToken = data.accessToken;
  listeners.session(data.user);
  return data.user;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Gets a new access token. Concurrent callers share one request: refresh tokens
 * work once, so using one twice would look like theft and end the session.
 * Another tab can still get there first, which the API reports as a conflict.
 */
export function refreshSession() {
  refreshing ??= (async () => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return startSession(await send('/auth/refresh', { method: 'POST' }));
      } catch (err) {
        if (err.code !== 'REFRESH_CONFLICT' || attempt > CONFLICT_RETRIES) throw err;
        await wait(200 * attempt);
      }
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** For requests that start a session: login and registration. */
export const requestSession = async (path, body) =>
  startSession(await send(path, { method: 'POST', body }));

/** Returns `{ data, meta }`. A request that finds its token expired is repeated once. */
export async function request(path, options = {}) {
  const usedToken = accessToken;
  try {
    return await send(path, options);
  } catch (err) {
    if (err.status !== 401 || options.isPublic) throw err;
    try {
      // Another request may have refreshed while this one was on its way.
      if (accessToken === usedToken) await refreshSession();
    } catch (refreshError) {
      if (refreshError.status === 401) {
        forgetToken();
        listeners.expired();
      }
      throw refreshError;
    }
    return send(path, options);
  }
}

export const get = (path, options) => request(path, options);
export const post = (path, body, options) => request(path, { ...options, method: 'POST', body });
export const patch = (path, body, options) => request(path, { ...options, method: 'PATCH', body });
export const put = (path, body, options) => request(path, { ...options, method: 'PUT', body });
export const del = (path, options) => request(path, { ...options, method: 'DELETE' });
export const dataOf = ({ data }) => data;

/** Reads every page of a list that is known to be short, such as workflows. */
export async function getAll(path, { query, signal } = {}) {
  const items = [];
  let cursor;
  do {
    const { data, meta } = await get(path, { query: { ...query, limit: 100, cursor }, signal });
    items.push(...data);
    cursor = meta.nextCursor;
  } while (cursor);
  return items;
}
