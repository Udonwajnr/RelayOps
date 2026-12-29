import { availableCpus } from '../../utils/available-cpus.js';
import { createThreadPool } from '../../utils/thread-pool.js';

/**
 * bcrypt takes a quarter of a second of pure computation. On the event loop it
 * would stall every other request of the process for that long. One pool serves
 * the whole process. It leaves a processor free where there are several.
 */
const pool = createThreadPool(new URL('./password-worker.js', import.meta.url), {
  size: Math.min(4, Math.max(1, Math.floor(availableCpus()) - 1)),
  maxWaiting: 20,
});

export function createPasswordHasher(cost) {
  const hash = (password) => pool.run({ password, cost });
  // Compared against when an account does not exist, so that response time does
  // not reveal which email addresses are registered.
  let decoyHash;
  const getDecoyHash = () => {
    decoyHash ??= hash('decoy').catch((err) => {
      decoyHash = undefined;
      throw err;
    });
    return decoyHash;
  };

  return {
    hash,
    /** Prepares the decoy, so that the first login with an unknown address is not slower. */
    warmUp: () => getDecoyHash().then(() => {}, () => {}),
    verify: async (password, storedHash) => {
      const matches = await pool.run({ password, hash: storedHash ?? (await getDecoyHash()) });
      return matches && storedHash !== undefined;
    },
  };
}
