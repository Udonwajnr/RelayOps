import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const headerName = z.string().toLowerCase().regex(/^[a-z0-9-]{1,100}$/, 'Invalid header name');

const common = {
  signatureHeader: headerName,
  /** Text before the signature, such as "sha256=". */
  prefix: z.string().max(20).default(''),
  algorithm: z.enum(['sha256', 'sha512']).default('sha256'),
  encoding: z.enum(['hex', 'base64']).default('hex'),
  /**
   * Where the sender puts its event ID. Prefer the body, which is signed. Without
   * this, events are told apart by a hash of the body.
   */
  eventId: z
    .discriminatedUnion('in', [
      z.strictObject({ in: z.literal('body'), name: z.string().min(1).max(100) }),
      z.strictObject({ in: z.literal('header'), name: headerName }),
    ])
    .optional(),
};

/** There is deliberately no option to accept unsigned requests. */
export const verificationSchema = z.discriminatedUnion('strategy', [
  z.strictObject({ strategy: z.literal('hmac-body'), ...common }),
  z.strictObject({
    strategy: z.literal('hmac-timestamped'),
    ...common,
    timestampHeader: headerName,
    signedPayload: z
      .string()
      .max(100)
      .regex(/^[^{}]*\{timestamp\}[^{}]*\{body\}[^{}]*$/, 'Must contain {timestamp} then {body}')
      .default('{timestamp}.{body}'),
    toleranceSeconds: z.number().int().min(30).max(900).default(300),
  }),
]);

/** Builds the exact bytes the sender signed, for each strategy. */
const STRATEGIES = {
  'hmac-body': ({ body }) => ({ signed: body }),

  'hmac-timestamped': ({ verification, headers, body, now }) => {
    const timestamp = headers[verification.timestampHeader];
    if (!/^\d{1,12}$/.test(timestamp ?? '')) return { failure: 'MISSING_TIMESTAMP' };
    if (Math.abs(now / 1000 - Number(timestamp)) > verification.toleranceSeconds) {
      return { failure: 'STALE_TIMESTAMP' };
    }
    const [before, after] = verification.signedPayload.split('{body}');
    return {
      signed: Buffer.concat([
        Buffer.from(before.replace('{timestamp}', timestamp)),
        body,
        Buffer.from(after),
      ]),
    };
  },
};

/** Returns null if the request is authentic, or the reason it is not. */
export function verifySignature({ verification, secret, headers, body, now = Date.now() }) {
  const received = headers[verification.signatureHeader];
  if (typeof received !== 'string') return 'MISSING_SIGNATURE';

  const { signed, failure } = STRATEGIES[verification.strategy]({ verification, headers, body, now });
  if (failure) return failure;

  const digest = createHmac(verification.algorithm, secret).update(signed);
  const expected = Buffer.from(verification.prefix + digest.digest(verification.encoding));
  const actual = Buffer.from(received);
  const matches = actual.length === expected.length && timingSafeEqual(actual, expected);
  return matches ? null : 'INVALID_SIGNATURE';
}
