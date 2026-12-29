import { CronExpressionParser } from 'cron-parser';
import { z } from 'zod';
import { JOB_TYPES, QUEUES } from '../../queues/queue-config.js';
import { pageQuery } from '../../utils/pagination.js';
import { nameSchema } from '../../utils/schemas.js';
import { executeSchema } from '../integrations/integrations.schemas.js';
import { organizationParams } from '../organizations/organizations.schemas.js';

const MAX_DELAY_MS = 365 * 24 * 60 * 60 * 1000;

export const jobParams = z.object({ jobId: z.uuid() });
export const scheduleParams = organizationParams.extend({ scheduleId: z.uuid() });

/** These routes are not below an organization, so the caller names it here. */
export const organizationQuery = z.strictObject({ organizationId: z.uuid() });
export const jobListQuery = pageQuery.extend({
  organizationId: z.uuid(),
  status: z.enum(['QUEUED', 'ACTIVE', 'COMPLETED', 'FAILED', 'CANCELLED']).optional(),
  queue: z.enum(Object.values(QUEUES)).optional(),
  type: z.enum(Object.keys(JOB_TYPES)).optional(),
  integrationId: z.uuid().optional(),
});

export const createJobSchema = z.strictObject({
  request: executeSchema,
  runAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .refine((date) => date > new Date(), 'Must be in the future')
    .refine((date) => date - Date.now() <= MAX_DELAY_MS, 'Must be within one year')
    .optional(),
});

/** Five fields only: a sixth would allow schedules that run every second. */
export const cronSchema = z
  .string()
  .trim()
  .max(100)
  .regex(/^\S+(\s+\S+){4}$/, 'Use five fields: minute, hour, day, month, weekday')
  .refine((pattern) => {
    try {
      // Also rejects dates that never occur, such as 30 February.
      CronExpressionParser.parse(pattern, { tz: 'UTC' }).next();
      return true;
    } catch {
      return false;
    }
  }, 'Not a valid cron expression');

export const timezoneSchema = z.string().max(100).refine((timeZone) => {
  try {
    Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}, 'Use an IANA time zone, such as Europe/Berlin');

export const createScheduleSchema = z.strictObject({
  name: nameSchema,
  pattern: cronSchema,
  timezone: timezoneSchema.default('UTC'),
  request: executeSchema,
});
