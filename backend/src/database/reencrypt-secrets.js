import {
  credentialContext,
  jobInputContext,
  scheduleInputContext,
  webhookSecretContext,
  workflowInputContext,
  workflowOutputContext,
} from '../utils/secret-box.js';

const BATCH_SIZE = 100;

/**
 * Re-encrypts everything that does not use the active key, so an old key can be
 * retired. Needs the owner connection, because it works across organizations.
 * Safe to run while the API is in use, and to run again after an interruption.
 */
export async function reencryptSecrets({ ownerDb, secretBox }) {
  const { activeVersion } = secretBox;
  const outdated = { keyVersion: { not: activeVersion } };
  let count = 0;

  async function convert(model, field, contextOf) {
    for (;;) {
      const rows = await model.findMany({ where: outdated, take: BATCH_SIZE });
      if (rows.length === 0) return;
      for (const row of rows) {
        const { id, keyVersion, [field]: ciphertext } = row;
        const context = contextOf(row);
        const value = secretBox.decrypt({ ciphertext, keyVersion }, context);
        const next = secretBox.encrypt(value, context);
        // Matching the old ciphertext avoids undoing an update made meanwhile.
        const updated = await model.updateMany({
          where: { id, [field]: ciphertext },
          data: { [field]: next.ciphertext, keyVersion: next.keyVersion },
        });
        count += updated.count;
      }
    }
  }

  await convert(ownerDb.integrationCredential, 'ciphertext', credentialContext);
  await convert(ownerDb.webhookEndpoint, 'secretCiphertext', webhookSecretContext);
  await convert(ownerDb.jobSchedule, 'inputCiphertext', scheduleInputContext);
  await convert(ownerDb.backgroundJob, 'inputCiphertext', jobInputContext);
  await convert(ownerDb.workflowExecution, 'inputCiphertext', workflowInputContext);
  await convert(ownerDb.workflowStepExecution, 'outputCiphertext', workflowOutputContext);
  return count;
}
