import { Redis } from 'ioredis';

/**
 * Fails fast instead of queueing commands while disconnected, so that an outage
 * cannot stall requests. Callers must handle rejected commands.
 */
export function createRedisClient(url, logger, { commandTimeout = 500 } = {}) {
  const redis = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout,
    connectTimeout: 5000,
  });
  return reportOutages(redis, logger);
}

/**
 * For BullMQ workers, which wait for jobs with commands that block. Those must
 * neither time out nor give up, so a worker resumes by itself after an outage.
 */
export function createWorkerRedisClient(url, logger) {
  const redis = new Redis(url, { maxRetriesPerRequest: null, connectTimeout: 5000 });
  return reportOutages(redis, logger);
}

function reportOutages(redis, logger) {
  let reported = false;
  redis.on('error', (err) => {
    // ioredis emits this on every reconnect attempt; one line per outage is enough.
    if (!reported) logger.error({ err }, 'Redis connection failed');
    reported = true;
  });
  redis.on('ready', () => {
    reported = false;
    logger.info('Redis connected');
  });
  return redis;
}
