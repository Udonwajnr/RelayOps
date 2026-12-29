import { z } from 'zod';
import { pageQuery } from '../../utils/pagination.js';
import { emailSchema, nameSchema } from '../../utils/schemas.js';

const slugSchema = z
  .string()
  .min(3)
  .max(50)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case letters, digits and single hyphens');

export const createOrganizationSchema = z.strictObject({ name: nameSchema, slug: slugSchema });

export const updateOrganizationSchema = createOrganizationSchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update');

export const organizationParams = z.object({ organizationId: z.uuid() });
export const memberParams = organizationParams.extend({ memberId: z.uuid() });
export const invitationParams = organizationParams.extend({ invitationId: z.uuid() });
export const listQuery = pageQuery;

export const updateMemberSchema = z.strictObject({ role: z.enum(['OWNER', 'ADMIN', 'MEMBER']) });

// Ownership is granted by promoting an existing member, never by a link.
export const createInvitationSchema = z.strictObject({
  email: emailSchema,
  role: z.enum(['ADMIN', 'MEMBER']).default('MEMBER'),
});
