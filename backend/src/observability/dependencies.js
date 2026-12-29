import { createProbe } from './probe.js';

/**
 * Checks of the services this process needs, by name. Each resolves to true or
 * false, and uses the connections that the process has anyway.
 */
export function createDependencies({ prisma, queues, logger }) {
  const watch = (dependency, check) => {
    const probe = createProbe(check, {
      onChange({ ok, error }) {
        if (ok) logger.info({ dependency }, 'Dependency is available again');
        else logger.error({ err: error, dependency }, 'Dependency is unavailable');
      },
    });
    return async () => (await probe()).ok;
  };
  return {
    postgresql: watch('postgresql', () => prisma.$queryRaw`SELECT 1`),
    ...(queues && { redis: watch('redis', () => queues.ping()) }),
  };
}

/**
 * Whether this process should get work. `required` names the dependencies it
 * cannot do without. Unlike liveness, a failure here must not cause a restart.
 */
export function createReadiness({ dependencies, required }) {
  let isDraining = false;
  return {
    async isReady() {
      if (isDraining) return false;
      const results = await Promise.all(required.map((name) => dependencies[name]()));
      return results.every(Boolean);
    },
    /** Called when shutdown begins, while running work still finishes. */
    drain() {
      isDraining = true;
    },
  };
}
