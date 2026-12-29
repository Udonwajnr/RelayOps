import { z } from 'zod';
import { isWithinDepth } from '../../utils/json-limits.js';
import { nameSchema } from '../../utils/schemas.js';
import { headersSchema } from '../connectors/base-connector.js';
import { cronSchema, timezoneSchema } from '../jobs/jobs.schemas.js';
import { BINARY_OPERATORS, UNARY_OPERATORS } from './conditions.js';
import { LIMITS } from './limits.js';
import { checkDefinition } from './plan.js';
import { FORBIDDEN_KEYS } from './template.js';

/** Any JSON value. The outer depth check has already run. */
const jsonSchema = z.unknown().refine((value) => value !== undefined, 'Required');

const stepBase = {
  id: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,49}$/, 'Use lower-case letters, digits and "_", starting with a letter')
    .refine((id) => !FORBIDDEN_KEYS.has(id), 'This ID is not allowed'),
  name: nameSchema.optional(),
  // What happens to the execution when this step fails.
  onError: z.enum(['stop', 'continue']).default('stop'),
};

const httpStep = z
  .strictObject({
    ...stepBase,
    type: z.literal('http'),
    // Requests go through an integration only. There is no free URL, so its
    // address rules and credentials always apply.
    integrationId: z.uuid(),
    request: z.strictObject({
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      path: z.string().startsWith('/').max(2000),
      query: z.record(z.string().min(1).max(200), z.string().max(4000)).default({}),
      headers: headersSchema.default({}),
      body: jsonSchema.optional(),
    }),
    timeoutSeconds: z.number().int().min(1).max(30).default(30),
    retry: z
      .strictObject({
        maxAttempts: z.number().int().min(1).max(5).default(1),
        delaySeconds: z.number().int().min(1).max(3600).default(10),
      })
      .prefault({}),
  })
  .refine(({ request, retry }) => request.method === 'GET' || retry.maxAttempts === 1, {
    path: ['retry', 'maxAttempts'],
    message: 'Only GET can be retried: repeating another method could repeat its effect',
  })
  .refine(({ request }) => request.method !== 'GET' || request.body === undefined, {
    path: ['request', 'body'],
    message: 'GET requests cannot have a body',
  });

const transformStep = z.strictObject({
  ...stepBase,
  type: z.literal('transform'),
  output: jsonSchema,
});

const delayStep = z.strictObject({
  ...stepBase,
  type: z.literal('delay'),
  seconds: z.number().int().min(1).max(LIMITS.maxDurationSeconds),
});

const ruleSchema = z.union([
  z.strictObject({
    left: jsonSchema,
    operator: z.enum(Object.keys(BINARY_OPERATORS)),
    right: jsonSchema,
  }),
  z.strictObject({ left: jsonSchema, operator: z.enum(Object.keys(UNARY_OPERATORS)) }),
]);

const stepSchema = z.lazy(() =>
  z.discriminatedUnion('type', [httpStep, transformStep, delayStep, conditionStep]),
);

const conditionStep = z.strictObject({
  ...stepBase,
  type: z.literal('condition'),
  match: z.enum(['all', 'any']).default('all'),
  rules: z.array(ruleSchema).min(1).max(20),
  then: z.array(stepSchema).default([]),
  else: z.array(stepSchema).default([]),
});

const triggerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('manual') }),
  z.strictObject({ type: z.literal('webhook'), webhookId: z.uuid() }),
  z.strictObject({
    type: z.literal('schedule'),
    pattern: cronSchema,
    timezone: timezoneSchema.default('UTC'),
  }),
]);

/** Version 1 of the workflow language. A later version gets its own schema. */
export const definitionV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  trigger: triggerSchema,
  settings: z
    .strictObject({
      maxDurationSeconds: z
        .number()
        .int()
        .min(10)
        .max(LIMITS.maxDurationSeconds)
        .default(LIMITS.defaultDurationSeconds),
    })
    .prefault({}),
  steps: z.array(stepSchema),
});

export const definitionSchema = z
  .unknown()
  .refine((value) => isWithinDepth(value, LIMITS.definitionDepth), {
    message: 'The definition is nested too deeply',
    // The recursive schema must not see it.
    abort: true,
  })
  .pipe(definitionV1Schema)
  .superRefine((definition, ctx) => {
    for (const { path, message } of checkDefinition(definition)) {
      ctx.addIssue({ code: 'custom', path, message });
    }
  });
