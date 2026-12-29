import { z } from 'zod';
import { pageQuery } from '../../utils/pagination.js';
import { nameSchema } from '../../utils/schemas.js';
import { headersSchema } from '../connectors/base-connector.js';
import { organizationParams } from '../organizations/organizations.schemas.js';

export { credentialsSchema } from './credentials.js';

export const integrationParams = organizationParams.extend({ integrationId: z.uuid() });
export const executionParams = organizationParams.extend({ executionId: z.uuid() });

// The connector checks config, because its rules differ by connector.
const configSchema = z.record(z.string(), z.unknown());

export const createIntegrationSchema = z.strictObject({
  connector: z.string().min(1).max(100),
  name: nameSchema,
  config: configSchema.default({}),
});

export const updateIntegrationSchema = z
  .strictObject({
    name: nameSchema.optional(),
    config: configSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update');

export const executeSchema = z
  .strictObject({
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
    path: z.string().startsWith('/').max(2000).regex(/^[^?#\s]*$/, 'Put query values in "query"'),
    query: z.record(z.string().min(1).max(200), z.string().max(4000)).default({}),
    headers: headersSchema.default({}),
    body: z.json().optional(),
  })
  .refine(({ method, body }) => method !== 'GET' || body === undefined, {
    path: ['body'],
    message: 'GET requests cannot have a body',
  });

export const executeHeaders = z.object({
  'idempotency-key': z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,128}$/, 'Use 8 to 128 letters, digits, "_" or "-"')
    .optional(),
});

export const executionListQuery = pageQuery.extend({
  integrationId: z.uuid().optional(),
  status: z.enum(['RUNNING', 'SUCCEEDED', 'FAILED']).optional(),
});
