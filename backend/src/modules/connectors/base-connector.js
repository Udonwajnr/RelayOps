import { z } from 'zod';
import { AppError } from '../../utils/app-error.js';

export const AUTH_TYPES = ['NONE', 'API_KEY', 'BEARER', 'BASIC', 'OAUTH2'];

const HEADER_NAME = /^[A-Za-z0-9-]{1,100}$/;
// Set by the HTTP client, or able to change how a request is routed or framed.
const RESERVED_HEADER =
  /^(host|connection|content-length|transfer-encoding|te|trailer|upgrade|keep-alive|expect|accept-encoding|forwarded|via|cookie2?|proxy-.*|x-forwarded-.*|x-real-ip|x-request-id)$/i;
// Settings and history are readable by all members, so secrets do not belong there.
const SECRET_HEADER = /authorization|token|secret|password|api-?key|signature/i;

export const isReservedHeader = (name) => RESERVED_HEADER.test(name);

export const headersSchema = z
  .record(
    z
      .string()
      .regex(HEADER_NAME, 'Invalid header name')
      .refine((name) => !isReservedHeader(name), 'This header cannot be set')
      .refine((name) => !SECRET_HEADER.test(name), 'Store secrets as credentials instead'),
    z.string().max(2000).regex(/^[\x20-\x7e]*$/, 'Invalid header value'),
  )
  .refine((headers) => Object.keys(headers).length <= 30, 'Too many headers');

/** Settings every connector supports. Subclasses extend this with their own. */
export const commonConfigSchema = z.strictObject({
  headers: headersSchema.default({}),
  timeoutMs: z.number().int().min(500).max(30_000).default(10_000),
  // Applies to GET only: repeating other methods could repeat their effect.
  retry: z
    .strictObject({
      maxAttempts: z.number().int().min(1).max(4).default(1),
      baseDelayMs: z.number().int().min(50).max(5000).default(500),
    })
    .prefault({}),
});

/**
 * What the engine needs to know about an external service. To add a service,
 * extend this class and list it in connectors/index.js. Connectors only describe
 * requests and interpret responses: they never open connections, see
 * credentials or access the database.
 */
export class BaseConnector {
  /** Stable identifier, stored with each integration. */
  key;
  name;
  description;
  authTypes = AUTH_TYPES;
  configSchema = commonConfigSchema;

  /** The address all requests stay under. */
  getBaseUrl(config) {
    throw new Error(`${this.constructor.name} must implement getBaseUrl()`);
  }

  /** The request used to test a connection. It must not change anything. */
  getTestRequest(config) {
    return { method: 'GET', path: '/' };
  }

  /** Turns execution input into a request. Rejects paths that leave the base URL. */
  buildRequest(config, { method, path, query = {}, headers = {}, body }) {
    const base = new URL(this.getBaseUrl(config));
    const basePath = base.pathname.replace(/\/+$/, '');
    const url = URL.parse(`${base.origin}${basePath}${path}`);
    if (!url || url.origin !== base.origin || !`${url.pathname}/`.startsWith(`${basePath}/`)) {
      throw new AppError(400, 'INVALID_PATH', 'The path must stay within the base URL');
    }
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);

    const merged = new Headers({ accept: 'application/json', 'user-agent': 'RelayOps/1.0' });
    for (const [name, value] of Object.entries({ ...config.headers, ...headers })) {
      merged.set(name, value);
    }
    let payload;
    if (body !== undefined) {
      const isText = typeof body === 'string';
      payload = Buffer.from(isText ? body : JSON.stringify(body));
      if (!merged.has('content-type')) {
        merged.set('content-type', isText ? 'text/plain; charset=utf-8' : 'application/json');
      }
    }
    return { method, url, headers: Object.fromEntries(merged), body: payload };
  }

  /** Receives { status, headers, data } and returns the data to hand to the caller. */
  normalizeData(response) {
    return response.data;
  }

  /**
   * Returns null for success, or { code, message, retryable }. Override it for
   * services that report failures in the body of a 200 response.
   */
  detectError({ status }) {
    if (status >= 200 && status < 400) return null;
    if (status === 401 || status === 403) {
      return { code: 'UPSTREAM_AUTH_FAILED', message: 'The service rejected the credentials' };
    }
    if (status === 429) {
      return { code: 'UPSTREAM_RATE_LIMITED', message: 'The service is limiting requests', retryable: true };
    }
    if (status >= 500) {
      return { code: 'UPSTREAM_ERROR', message: 'The service reported an internal error', retryable: true };
    }
    return { code: 'UPSTREAM_REJECTED', message: 'The service rejected the request' };
  }
}
