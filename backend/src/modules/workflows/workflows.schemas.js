import { z } from 'zod';
import { pageQuery } from '../../utils/pagination.js';
import { nameSchema } from '../../utils/schemas.js';
import { executeHeaders } from '../integrations/integrations.schemas.js';
import { organizationQuery } from '../jobs/jobs.schemas.js';
import { definitionSchema } from './definition.schemas.js';

export { executeHeaders, organizationQuery };

export const workflowParams = z.object({ workflowId: z.uuid() });
export const workflowExecutionParams = z.object({ executionId: z.uuid() });

// PostgreSQL text cannot hold NUL. Line breaks are fine in a description.
const descriptionSchema = z.string().trim().max(1000).regex(/^[^\0]*$/, 'Must not contain NUL');
const revisionSchema = z.number().int().min(1);

const emptyDefinition = () => definitionSchema.parse({
  schemaVersion: 1,
  trigger: { type: 'manual' },
  steps: [],
});

export const createWorkflowSchema = z.strictObject({
  name: nameSchema,
  description: descriptionSchema.optional(),
  definition: definitionSchema.optional().transform((value) => value ?? emptyDefinition()),
});

export const updateWorkflowSchema = z
  .strictObject({
    // The revision that the edit is based on.
    revision: revisionSchema,
    name: nameSchema.optional(),
    description: descriptionSchema.nullable().optional(),
    definition: definitionSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 1, 'Provide at least one field to update');

export const duplicateWorkflowSchema = z.strictObject({ name: nameSchema.optional() });
export const publishWorkflowSchema = z.strictObject({ revision: revisionSchema.optional() });
export const executeWorkflowSchema = z.strictObject({ input: z.unknown().default({}) });

export const workflowListQuery = pageQuery.extend({
  organizationId: z.uuid(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});
export const workflowExecutionListQuery = pageQuery.extend({
  organizationId: z.uuid(),
  status: z.enum(['QUEUED', 'RUNNING', 'WAITING', 'SUCCEEDED', 'FAILED', 'CANCELLED']).optional(),
});
