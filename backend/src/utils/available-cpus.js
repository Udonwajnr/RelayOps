import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

/**
 * Processors this process may use, possibly a fraction. Node sees every
 * processor of the machine when a container's limit is below one, and threads
 * that compete for such a small share make each other much slower.
 */
export function availableCpus({ limitFile = '/sys/fs/cgroup/cpu.max', visible = availableParallelism() } = {}) {
  try {
    const [quota, period] = readFileSync(limitFile, 'utf8').trim().split(' ');
    const limit = Number(quota) / Number(period);
    // Without a limit the quota is "max", which is not a number.
    return limit > 0 ? Math.min(limit, visible) : visible;
  } catch {
    return visible;
  }
}
