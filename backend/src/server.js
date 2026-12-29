import 'dotenv/config';
import { createServer } from 'node:http';
import { API_REQUIRES, createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createRedisClient } from './config/redis.js';
import { assertRestrictedDatabaseUser, createPrismaClient } from './database/client.js';
import { assertSchemaIsCurrent } from './database/schema-version.js';
import { collectDependencies, collectPlatform, collectPool } from './observability/collectors.js';
import { createDependencies, createReadiness } from './observability/dependencies.js';
import { createDetails } from './observability/details.js';
import { createMetrics } from './observability/metrics.js';
import { createOpsServer } from './observability/ops-server.js';
import { createQueues } from './queues/queues.js';
import { createShutdown } from './utils/graceful-shutdown.js';

function readConfigOrExit() {
  try {
    return loadConfig(process.env);
  } catch (err) {
    createLogger().fatal(err.message);
    process.exit(1);
  }
}

const config = readConfigOrExit();
const logger = createLogger({ level: config.logLevel });
const metrics = createMetrics({ processMetrics: true });
const prisma = createPrismaClient(config.databaseUrl, {
  poolMax: config.databasePoolMax,
  onPool: (pool) => collectPool(metrics, pool),
});
const redis = config.redisUrl ? createRedisClient(config.redisUrl, logger) : null;
const queues = config.queueRedisUrl
  ? createQueues({
      redisUrl: config.queueRedisUrl,
      prefix: config.queuePrefix,
      jobs: config.jobs,
      logger,
    })
  : null;
const dependencies = createDependencies({ prisma, queues, logger });
const readiness = createReadiness({ dependencies, required: API_REQUIRES });
collectDependencies(metrics, dependencies);
collectPlatform(metrics, { prisma, queues, logger });
const ops = createOpsServer({ metrics, readiness, token: config.metrics.token, logger });
const details = createDetails({
  version: config.version,
  dependencies,
  queues,
  ops,
  metricsEnabled: config.metrics.enabled,
});
const server = createServer(
  createApp({ config, logger, prisma, redis, queues, metrics, readiness, details }),
);
// Longer than proxies keep an idle connection (Render, Caddy: up to a minute or
// two). If this side closed first, a request could meet a closing connection.
server.keepAliveTimeout = 125_000;
// Slow or stalled senders must not hold connections: the largest body is 1 MB.
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;
const shutdown = createShutdown({
  server: {
    close(done) {
      readiness.drain();
      server.close(done);
    },
  },
  logger,
  timeoutMs: config.shutdownTimeoutMs,
  onClosed: async () => {
    await ops.close();
    redis?.disconnect();
    await queues?.close();
    await prisma.$disconnect();
  },
});

server.on('error', (err) => {
  logger.fatal({ err, port: config.port }, 'HTTP server error');
  process.exit(1);
});

try {
  await assertRestrictedDatabaseUser(prisma);
  await assertSchemaIsCurrent(prisma);
} catch (err) {
  logger.fatal({ err }, 'Database check failed');
  process.exit(1);
}

server.listen(config.port, () => {
  logger.info({ port: server.address().port, env: config.env, version: config.version }, 'HTTP server listening');
  if (config.metrics.enabled) {
    ops.start({ host: config.metrics.host, port: config.metrics.apiPort });
  }
  if (!redis) {
    logger.warn('Rate limits are held in memory: run a single instance only');
  }
  if (!queues) {
    logger.warn('REDIS_URL is not set: queue status is unavailable here, and jobs need a worker');
  }
});

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// State is unknown after either of these, so drain and let the supervisor restart us.
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
