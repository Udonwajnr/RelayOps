import { withOrganization } from '../../database/access-context.js';
import { isUniqueViolation } from '../../database/client.js';
import { AppError } from '../../utils/app-error.js';
import { fingerprint } from '../../utils/fingerprint.js';
import { toPage } from '../../utils/pagination.js';
import { scheduleInputContext } from '../../utils/secret-box.js';
import { schedulesRepository as repository } from './schedules.repository.js';

// Each schedule can start a job every minute, on workers that all organizations share.
const MAX_SCHEDULES = 100;

export function createScheduleService({ prisma, secretBox, executionService, jobService, logger }) {
  return {
    async create({ organizationId, integrationId, userId, name, pattern, timezone, input }) {
      try {
        const schedule = await withOrganization(prisma, organizationId, async (tx) => {
          await executionService.assertExecutable(tx, { organizationId, integrationId, input });
          if ((await repository.count(tx, organizationId)) >= MAX_SCHEDULES) {
            const message = `An organization can have at most ${MAX_SCHEDULES} schedules`;
            throw new AppError(409, 'SCHEDULE_LIMIT_REACHED', message);
          }
          const row = await repository.create(tx, {
            organizationId,
            integrationId,
            name,
            pattern,
            timezone,
            createdById: userId,
            fingerprint: fingerprint({ integrationId, pattern, timezone, input }),
            // Replaced below: the encryption is bound to the ID.
            inputCiphertext: '',
            keyVersion: secretBox.activeVersion,
          });
          const context = scheduleInputContext({ organizationId, id: row.id });
          const { ciphertext, keyVersion } = secretBox.encrypt(input, context);
          const encrypted = { inputCiphertext: ciphertext, keyVersion };
          await repository.setInput(tx, organizationId, row.id, encrypted);
          return row;
        });
        logger.info({ organizationId, scheduleId: schedule.id }, 'Schedule created');
        return schedule;
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        throw new AppError(409, 'CONFLICT', 'An identical schedule already exists');
      }
    },

    async list(organizationId, page) {
      const rows = await withOrganization(prisma, organizationId, (tx) =>
        repository.list(tx, organizationId, page),
      );
      return toPage(rows, page.limit);
    },

    /** Jobs it already created are not affected. */
    async remove(organizationId, scheduleId) {
      const removed = await withOrganization(prisma, organizationId, (tx) =>
        repository.remove(tx, organizationId, scheduleId),
      );
      if (!removed) throw new AppError(404, 'NOT_FOUND', 'Schedule not found');
      logger.info({ organizationId, scheduleId }, 'Schedule deleted');
    },

    /**
     * Creates the job for one tick. The tick's time is part of a unique key, so
     * a tick that is delivered twice still creates one job.
     */
    async trigger({ organizationId, scheduleId, tickAt }) {
      try {
        const job = await withOrganization(prisma, organizationId, async (tx) => {
          const schedule = await repository.findForRun(tx, organizationId, scheduleId);
          if (!schedule) return null;
          const input = secretBox.decrypt(
            { ciphertext: schedule.inputCiphertext, keyVersion: schedule.keyVersion },
            scheduleInputContext(schedule),
          );
          return jobService.enqueue(tx, {
            type: 'integration.execute',
            organizationId,
            integrationId: schedule.integrationId,
            scheduleId,
            requestedById: schedule.createdById,
            idempotencyKey: `schedule:${scheduleId}:${tickAt}`,
            input,
          });
        });
        logger.info({ organizationId, scheduleId, jobId: job?.id }, 'Schedule triggered');
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        logger.info({ organizationId, scheduleId }, 'Schedule tick was already handled');
      }
    },
  };
}
