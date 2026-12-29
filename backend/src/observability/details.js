import { createProbe } from './probe.js';

/**
 * What a deployment needs to know but the public must not: the running version,
 * and the state of everything behind the API. Reports facts and never rejects;
 * the caller decides what is acceptable.
 */
export function createDetails({ version, dependencies, queues, ops, metricsEnabled }) {
  const workers = queues && createProbe(() => queues.workerCounts());

  function metricsState() {
    if (!metricsEnabled) return 'disabled';
    return ops.server.listening ? 'available' : 'unavailable';
  }

  return async function details() {
    const [entries, counts] = await Promise.all([
      Promise.all(Object.entries(dependencies).map(async ([name, isUp]) => [name, await isUp()])),
      workers?.(),
    ]);
    return {
      version,
      dependencies: Object.fromEntries(entries),
      // Live workers per queue, or null if they cannot be counted
      workers: counts?.ok ? counts.value : null,
      metrics: metricsState(),
    };
  };
}
