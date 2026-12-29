import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { isPublicAddress } from './address-policy.js';
import { OutboundError } from './outbound-error.js';

const MAX_REDIRECTS = 3;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const DNS_ERRORS = new Set(['ENOTFOUND', 'ENODATA', 'EAI_AGAIN', 'EAI_NODATA', 'EAI_NONAME']);
const TLS_ERROR = /^(CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|HOSTNAME_MISMATCH|ERR_TLS|ERR_SSL|EPROTO)/;

const blocked = () =>
  new OutboundError('DESTINATION_BLOCKED', 'This destination is not allowed');

/**
 * HTTP client for destinations chosen by customers. It must be the only way the
 * application calls them.
 *
 * The defaults are the production policy. They can be replaced only in code, by
 * tests that need a local server, so no environment variable can weaken them.
 */
export function createHttpClient({
  allowHttp = false,
  isAllowedAddress = isPublicAddress,
  resolve = (hostname) => dns.lookup(hostname, { all: true }),
  maxResponseBytes = MAX_RESPONSE_BYTES,
  tls = {},
} = {}) {
  /** Checks what can be known without DNS. Throws an OutboundError. */
  function assertUrlAllowed(url) {
    if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
      throw new OutboundError('DESTINATION_BLOCKED', 'Only https URLs are allowed');
    }
    if (url.username || url.password) {
      throw new OutboundError('DESTINATION_BLOCKED', 'URLs must not contain credentials');
    }
    // The URL parser has already turned forms like 0x7f.1 into dotted decimal.
    // Node skips the lookup function for literal addresses, so check them here.
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(hostname) && !isAllowedAddress(hostname)) throw blocked();
  }

  /**
   * Node connects to exactly the addresses returned here. Checking inside the
   * lookup leaves no gap in which DNS could return something else (rebinding).
   */
  function guardedLookup(hostname, options, callback) {
    resolve(hostname).then(
      (addresses) => {
        const { family } = options;
        const usable = addresses.filter((entry) => !family || entry.family === family);
        // One forbidden address is enough to refuse: a mixed answer is a warning sign.
        if (!addresses.every((entry) => isAllowedAddress(entry.address))) return callback(blocked());
        if (usable.length === 0) {
          return callback(Object.assign(new Error('No address'), { code: 'ENOTFOUND' }));
        }
        if (options.all) return callback(null, usable);
        callback(null, usable[0].address, usable[0].family);
      },
      (err) => callback(err),
    );
  }

  function classify(err, signal) {
    if (err instanceof OutboundError) return err;
    const wrap = (code, message) => new OutboundError(code, message, { cause: err });
    if (signal.aborted) return wrap('TIMEOUT', 'The request timed out');
    if (DNS_ERRORS.has(err.code)) return wrap('DNS_FAILURE', 'The host name could not be resolved');
    if (TLS_ERROR.test(err.code)) return wrap('TLS_ERROR', 'A secure connection could not be made');
    if (err.code?.startsWith('HPE_')) {
      return wrap('INVALID_RESPONSE', 'The server sent an invalid HTTP response');
    }
    return wrap('CONNECTION_FAILED', 'The connection failed');
  }

  function sendOnce(url, { method, headers, body, signal }) {
    assertUrlAllowed(url);
    return new Promise((resolvePromise, rejectPromise) => {
      const reject = (err) => rejectPromise(classify(err, signal));
      const transport = url.protocol === 'https:' ? https : http;
      const req = transport.request(
        url,
        {
          ...tls,
          method,
          headers: {
            ...headers,
            // Compressed responses could expand far beyond the size limit.
            'accept-encoding': 'identity',
            ...(body && { 'content-length': body.length }),
          },
          // A fresh connection each time, so the address check always applies.
          agent: false,
          lookup: guardedLookup,
          signal,
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxResponseBytes) {
              const err = new OutboundError('RESPONSE_TOO_LARGE', 'The response is too large');
              reject(err);
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on('error', reject);
          res.on('end', () =>
            resolvePromise({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  return {
    assertUrlAllowed,

    /** timeoutMs covers everything: DNS, connection, redirects and the full body. */
    async send({ url, method, headers = {}, body, timeoutMs }) {
      const signal = AbortSignal.timeout(timeoutMs);
      let target = url;
      for (let redirects = 0; ; redirects += 1) {
        const response = await sendOnce(target, { method, headers, body, signal });
        const { location } = response.headers;
        if (response.status < 300 || response.status >= 400 || !location) return response;

        // Headers include credentials, so only follow within the same origin.
        // Other methods are not repeated, because they may have had an effect.
        const next = URL.parse(location, target);
        if (method !== 'GET' || next?.origin !== target.origin || redirects === MAX_REDIRECTS) {
          throw new OutboundError('REDIRECT_BLOCKED', 'The server sent a redirect that is not followed');
        }
        target = next;
      }
    },
  };
}
