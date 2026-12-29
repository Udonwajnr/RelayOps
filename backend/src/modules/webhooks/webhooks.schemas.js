import { z } from 'zod';
import { pageQuery } from '../../utils/pagination.js';
import { nameSchema } from '../../utils/schemas.js';
import { organizationParams } from '../organizations/organizations.schemas.js';
import { verificationSchema } from './signatures.js';

const secretSchema = z.string().min(16).max(500);

export const webhookParams = organizationParams.extend({ webhookId: z.uuid() });
export const webhookEventParams = webhookParams.extend({ eventId: z.uuid() });

export const createWebhookSchema = z.strictObject({
  integrationId: z.uuid(),
  name: nameSchema,
  verification: verificationSchema,
  // Some senders issue the secret; for the others one is generated.
  signingSecret: secretSchema.optional(),
});

export const updateWebhookSchema = z
  .strictObject({
    name: nameSchema.optional(),
    enabled: z.boolean().optional(),
    verification: verificationSchema.optional(),
    signingSecret: secretSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update');

export const webhookListQuery = pageQuery.extend({ integrationId: z.uuid().optional() });
export const eventListQuery = pageQuery.extend({
  status: z.enum(['RECEIVED', 'PROCESSED', 'FAILED']).optional(),
});
export const deliveryListQuery = pageQuery.extend({
  outcome: z.enum(['ACCEPTED', 'DUPLICATE', 'REJECTED']).optional(),
});
