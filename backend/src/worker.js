import 'dotenv/config';
import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { assertRestrictedDatabaseUser, createPrismaClient } from './database/client.js';
import { assertSchemaIsCurrent } from './database/schema-version.js';
import { defaultConnectors } from './modules/connectors/index.js';
import { collectDependencies, collectPool } from './observability/collectors.js';
import { createDependencies, createReadiness } from './observability/dependencies.js';
import { createMetrics } from './observability/metrics.js';
import { createOpsServer } from './observability/ops-server.js';
import { createHttpClient } from './outbound/http-client.js';
import { createShutdown } from './utils/graceful-shutdown.js';
import { createWorkerRuntime } from './workers/worker-runtime.js';

const service = 'relayops-worker';

function readConfigOrExit() {
  try {
    const config = loadConfig(process.env);
    if (!config.queueRedisUrl) {
      throw new Error('Invalid environment configuration: REDIS_URL: Required by the worker');
    }
    return config;
  } catch (err) {
    createLogger({ service }).fatal(err.message);
    process.exit(1);
  }
}

const config = readConfigOrExit();
const logger = createLogger({ level: config.logLevel, service });
const metrics = createMetrics({ processMetrics: true });
const prisma = createPrismaClient(config.databaseUrl, {
  poolMax: config.databasePoolMax,
  onPool: (pool) => collectPool(metrics, pool),
});

try {
  await assertRestrictedDatabaseUser(prisma);
  await assertSchemaIsCurrent(prisma);
} catch (err) {
  logger.fatal({ err }, 'Database check failed');
  process.exit(1);
}

const runtime = createWorkerRuntime({
  config,
  logger,
  prisma,
  connectors: defaultConnectors,
  httpClient: createHttpClient(),
  metrics,
});
const dependencies = createDependencies({ prisma, queues: runtime.queues, logger });
const readiness = createReadiness({ dependencies, required: ['postgresql', 'redis'] });
collectDependencies(metrics, dependencies);
const ops = createOpsServer({ metrics, readiness, token: config.metrics.token, logger });

const shutdown = createShutdown({
  server: {
    // Running jobs can take a while to finish, and stay visible until then.
    close(done) {
      readiness.drain();
      runtime.close().then(() => done(), done);
    },
  },
  logger,
  timeoutMs: config.worker.shutdownTimeoutMs,
  onClosed: async () => {
    await ops.close();
    await prisma.$disconnect();
  },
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

runtime.start();
if (config.metrics.enabled) {
  ops.start({ host: config.metrics.host, port: config.metrics.workerPort });
}
logger.info({ env: config.env, version: config.version }, 'Worker started');
