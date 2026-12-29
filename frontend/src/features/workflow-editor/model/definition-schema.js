import { z } from 'zod';
import { isStepId } from './templates';

/**
 * The rules of the API for single steps, with messages for people. The API has
 * the last word; a test compares both. See
 * backend/src/modules/workflows/definition.schemas.js.
 */
export const LIMITS = { steps: 50, branchDepth: 5, maxDurationSeconds: 30 * 24 * 3600 };

const RESERVED_HEADER =
  /^(host|connection|content-length|transfer-encoding|te|trailer|upgrade|keep-alive|expect|accept-encoding|forwarded|via|cookie2?|proxy-.*|x-forwarded-.*|x-real-ip|x-request-id)$/i;
const SECRET_HEADER = /authorization|token|secret|password|api-?key|signature/i;

const whole = (min, max) => {
  const message = `Enter a whole number from ${min} to ${max}`;
  return z.number(message).int(message).min(min, message).max(max, message);
};
const base = {
  id: z.string().refine(isStepId, 'Use lower-case letters, digits and "_", starting with a letter'),
  name: z.string().max(100, 'Use at most 100 characters').regex(/^\P{Cc}*$/u, 'Must not contain control characters').optional(),
  onError: z.enum(['stop', 'continue']),
};
const present = (message) => z.unknown().refine((value) => value !== undefined, message);

const STEPS = {
  http: z.object({
    ...base,
    integrationId: z.uuid('Choose an integration'),
    request: z.object({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      path: z.string().startsWith('/', 'Must start with "/"').max(2000, 'Use at most 2000 characters'),
      query: z.record(z.string().max(200, 'A name is too long'), z.string().max(4000, 'A value is too long')),
      headers: z
        .record(
          z
            .string()
            .regex(/^[A-Za-z0-9-]{1,100}$/, 'A header name can have letters, digits and "-"')
            .refine((name) => !RESERVED_HEADER.test(name), 'RelayOps sets one of these headers itself')
            .refine((name) => !SECRET_HEADER.test(name), 'Secrets belong in the credentials of the integration'),
          z.string().max(2000, 'A value is too long').regex(/^[\x20-\x7e]*$/, 'A value has characters that headers cannot have'),
        )
        .refine((headers) => Object.keys(headers).length <= 30, 'Use at most 30 headers'),
    }),
    timeoutSeconds: whole(1, 30),
    retry: z.object({ maxAttempts: whole(1, 5), delaySeconds: whole(1, 3600) }),
  }),
  transform: z.object({ ...base, output: present('Enter the output') }),
  delay: z.object({ ...base, seconds: whole(1, LIMITS.maxDurationSeconds) }),
  condition: z.object({
    ...base,
    rules: z.array(z.unknown()).min(1, 'Add at least one rule').max(20, 'Use at most 20 rules'),
  }),
};

const isTimezone = (timeZone) => {
  try {
    return Boolean(timeZone && Intl.DateTimeFormat('en', { timeZone }));
  } catch {
    return false;
  }
};
const TRIGGERS = {
  manual: z.object({}),
  webhook: z.object({ webhookId: z.uuid('Choose a webhook') }),
  schedule: z.object({
    pattern: z.string().max(100, 'Too long').regex(/^\S+(\s+\S+){4}$/, 'Use five fields: minute, hour, day, month, weekday'),
    timezone: z.string().refine(isTimezone, 'Use an IANA time zone, such as Europe/Berlin'),
  }),
};
const settingsSchema = z.object({ maxDurationSeconds: whole(10, LIMITS.maxDurationSeconds) });

const issuesOf = (schema, value) =>
  (schema.safeParse(value).error?.issues ?? []).map(({ path, message, issues }) => ({
    field: path.join('.'),
    // An invalid name in a record wraps the reason.
    message: issues?.[0]?.message ?? message,
  }));

export const checkStep = (step) => issuesOf(STEPS[step.type], step);
export const checkTrigger = ({ trigger, settings }) => [
  ...issuesOf(TRIGGERS[trigger.type], trigger),
  ...issuesOf(settingsSchema, settings),
];
