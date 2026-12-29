import { z } from 'zod';
import { isReservedHeader } from '../connectors/base-connector.js';

const visible = (max) =>
  z.string().min(1).max(max).regex(/^[\x21-\x7e]+$/, 'Must be printable ASCII without spaces');

/** What a client sends to set credentials. */
export const credentialsSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('NONE') }),
  z.strictObject({
    type: z.literal('API_KEY'),
    in: z.enum(['header', 'query']).default('header'),
    name: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/, 'Invalid name')
      .refine((name) => !isReservedHeader(name), 'This name cannot be used'),
    value: visible(4000),
  }),
  z.strictObject({ type: z.literal('BEARER'), token: visible(8000) }),
  z.strictObject({
    type: z.literal('BASIC'),
    username: z.string().min(1).max(500).regex(/^[^:\p{Cc}]+$/u, 'Must not contain a colon'),
    password: z.string().max(1000).regex(/^\P{Cc}*$/u, 'Must not contain control characters'),
  }),
  // Groundwork: tokens are supplied by the client. Obtaining and refreshing them
  // needs an authorization flow, which does not exist yet.
  z.strictObject({
    type: z.literal('OAUTH2'),
    accessToken: visible(8000),
    refreshToken: visible(8000).optional(),
    clientId: visible(500).optional(),
    clientSecret: visible(2000).optional(),
    expiresAt: z.iso.datetime().transform((value) => new Date(value)).optional(),
  }),
]);

const basicToken = ({ username, password }) =>
  Buffer.from(`${username}:${password}`).toString('base64');

/** Adds credentials to a request that the engine is about to send. */
export function applyCredentials(request, type, secret) {
  const url = new URL(request.url);
  const headers = { ...request.headers };
  switch (type) {
    case 'NONE':
      break;
    case 'API_KEY':
      if (secret.in === 'query') url.searchParams.set(secret.name, secret.value);
      else headers[secret.name.toLowerCase()] = secret.value;
      break;
    case 'BEARER':
      headers.authorization = `Bearer ${secret.token}`;
      break;
    case 'OAUTH2':
      headers.authorization = `Bearer ${secret.accessToken}`;
      break;
    case 'BASIC':
      headers.authorization = `Basic ${basicToken(secret)}`;
      break;
    default:
      throw new Error(`Unsupported credential type: ${type}`);
  }
  return { ...request, url, headers };
}

/**
 * Returns a function that removes the credentials from text. Some services echo
 * request headers, which would otherwise reveal a stored secret to the caller.
 */
export function createScrubber(type, secret) {
  if (type === 'NONE') return (text) => text;
  const values = [
    secret.value,
    secret.token,
    secret.password,
    secret.accessToken,
    secret.refreshToken,
    secret.clientSecret,
    type === 'BASIC' ? basicToken(secret) : undefined,
  ];
  const forms = values
    // Replacing very short values would corrupt unrelated text.
    .filter((value) => value?.length >= 4)
    .flatMap((value) => [
      value,
      JSON.stringify(value).slice(1, -1),
      encodeURIComponent(value),
      Buffer.from(value).toString('base64'),
    ])
    .sort((a, b) => b.length - a.length);
  return (text) => forms.reduce((result, form) => result.replaceAll(form, '[REDACTED]'), text);
}
