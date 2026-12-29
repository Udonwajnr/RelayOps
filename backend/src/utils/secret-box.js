import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Encrypts secrets at rest with AES-256-GCM.
 *
 * `context` names the row a value belongs to. It is authenticated but not
 * stored, so ciphertext copied to another row or organization does not decrypt.
 * `keys` maps version numbers to 32-byte keys: new values use the active one,
 * and older ones stay readable until they are re-encrypted.
 */
export function createSecretBox({ keys, activeVersion }) {
  return {
    activeVersion,

    encrypt(value, context) {
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, keys.get(activeVersion), nonce);
      cipher.setAAD(Buffer.from(context));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return {
        ciphertext: Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64'),
        keyVersion: activeVersion,
      };
    },

    decrypt({ ciphertext, keyVersion }, context) {
      const key = keys.get(keyVersion);
      if (!key) throw new Error(`Encryption key version ${keyVersion} is not configured`);
      const data = Buffer.from(ciphertext, 'base64');
      const nonce = data.subarray(0, NONCE_BYTES);
      const tag = data.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES);
      const decipher = createDecipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(tag);
      const encrypted = data.subarray(NONCE_BYTES + TAG_BYTES);
      return JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString());
    },
  };
}

export const credentialContext = ({ organizationId, integrationId }) =>
  `credential:${organizationId}:${integrationId}`;

export const webhookSecretContext = ({ organizationId, tokenHash }) =>
  `webhook:${organizationId}:${tokenHash}`;

export const jobInputContext = ({ organizationId, id }) => `job:${organizationId}:${id}`;

export const workflowInputContext = ({ organizationId, id }) =>
  `workflow-input:${organizationId}:${id}`;

export const workflowOutputContext = ({ organizationId, executionId, stepId }) =>
  `workflow-output:${organizationId}:${executionId}:${stepId}`;

export const scheduleInputContext = ({ organizationId, id }) => `schedule:${organizationId}:${id}`;
