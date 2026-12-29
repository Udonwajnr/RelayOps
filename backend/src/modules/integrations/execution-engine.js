import { setTimeout as delay } from 'node:timers/promises';
import { OutboundError } from '../../outbound/outbound-error.js';
import { applyCredentials, createScrubber } from './credentials.js';

// The caller is waiting, so all attempts together must fit in this.
const TOTAL_BUDGET_MS = 60_000;
const MAX_DELAY_MS = 10_000;
const RETRYABLE = new Set(['TIMEOUT', 'DNS_FAILURE', 'CONNECTION_FAILED']);
const RETURNED_HEADERS =
  /^(content-type|etag|last-modified|link|retry-after|x-request-id|(x-)?ratelimit(-.*)?)$/;

function parseBody({ headers, body }, scrub) {
  if (body.length === 0) return null;
  const contentType = headers['content-type'] ?? '';
  if (!/json|text|xml|javascript|x-www-form-urlencoded/i.test(contentType)) return null;
  const text = scrub(body.toString('utf8'));
  if (!/json/i.test(contentType)) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Seconds or a date, as milliseconds from now. Null if absent or unreadable. */
function parseRetryAfter(value) {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? null : Math.max(0, ms);
}

/**
 * Sends one request through a connector and reports the outcome. Failures of
 * the remote service are results, not exceptions. It knows nothing about
 * specific services, organizations or storage.
 */
export function createExecutionEngine({ httpClient, sleep = delay }) {
  async function attempt({ connector, request, scrub, timeoutMs }) {
    try {
      const raw = await httpClient.send({ ...request, timeoutMs });
      const encoding = raw.headers['content-encoding'];
      if (encoding && encoding !== 'identity') {
        throw new OutboundError('INVALID_RESPONSE', 'The server sent an unrequested encoding');
      }
      const headers = Object.fromEntries(
        Object.entries(raw.headers)
          .filter(([name]) => RETURNED_HEADERS.test(name))
          .map(([name, value]) => [name, scrub(String(value))]),
      );
      const response = { status: raw.status, headers, data: parseBody(raw, scrub) };
      return {
        httpStatus: raw.status,
        responseBytes: raw.body.length,
        error: connector.detectError(response),
        response: { ...response, data: connector.normalizeData(response) },
      };
    } catch (err) {
      if (!(err instanceof OutboundError)) throw err;
      const { code, message } = err;
      return { error: { code, message, retryable: RETRYABLE.has(code) } };
    }
  }

  return {
    async run({ connector, request, config, authType, secret }) {
      const startedAt = Date.now();
      const authorized = applyCredentials(request, authType, secret);
      const scrub = createScrubber(authType, secret);
      const maxAttempts = request.method === 'GET' ? config.retry.maxAttempts : 1;

      for (let attempts = 1; ; attempts += 1) {
        const remaining = startedAt + TOTAL_BUDGET_MS - Date.now();
        const timeoutMs = Math.min(config.timeoutMs, remaining);
        const result = await attempt({ connector, request: authorized, scrub, timeoutMs });

        const done = () => ({ ...result, attempts, durationMs: Date.now() - startedAt });
        if (!result.error?.retryable || attempts >= maxAttempts) return done();

        // Jitter keeps many clients from retrying in step.
        const backoff = config.retry.baseDelayMs * 2 ** (attempts - 1) * (0.5 + Math.random() / 2);
        const wait = parseRetryAfter(result.response?.headers['retry-after']) ?? backoff;
        const outOfTime = Date.now() + wait + config.timeoutMs > startedAt + TOTAL_BUDGET_MS;
        if (wait > MAX_DELAY_MS || outOfTime) return done();
        await sleep(wait);
      }
    },
  };
}
