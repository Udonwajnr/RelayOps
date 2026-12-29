import express from 'express';
import { errorHandler } from './middleware/error-handler.js';
import { httpMetrics } from './middleware/http-metrics.js';
import { notFound } from './middleware/not-found.js';
import { requestId } from './middleware/request-id.js';
import { requestLogger } from './middleware/request-logger.js';
import { createRateLimiterFactory } from './middleware/rate-limit.js';
import { corsPolicy, securityHeaders } from './middleware/security.js';
import { defaultConnectors } from './modules/connectors/index.js';
import { healthRouter } from './modules/health/health.routes.js';
import { hooksRouter } from './modules/webhooks/hooks.routes.js';
import { createDependencies, createReadiness } from './observability/dependencies.js';
import { createMetrics } from './observability/metrics.js';
import { createHttpClient } from './outbound/http-client.js';
import { v1Router } from './routes/v1.js';
import { createServices } from './services.js';

/** Not Redis: without it the API still accepts work and limits requests per process. */
export const API_REQUIRES = ['postgresql'];

/**
 * Builds the Express app without listening, so tests can use it directly.
 * Middleware order matters: IDs and logging come first so that every later
 * rejection is traceable, and CORS precedes the limiter so that browsers can
 * read 429 responses.
 */
export function createApp({
  config,
  logger,
  prisma,
  redis = null,
  queues = null,
  rateLimiter = createRateLimiterFactory({ redis, logger, env: config.env }),
  connectors = defaultConnectors,
  httpClient = createHttpClient(),
  metrics = createMetrics(),
  readiness = createReadiness({
    dependencies: createDependencies({ prisma, queues, logger }),
    required: API_REQUIRES,
  }),
  details,
  services = createServices({ config, logger, prisma, connectors, httpClient, queues, metrics }),
  apiRouter = v1Router({ config, services, rateLimiter }),
}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);

  app.use(requestId);
  app.use(requestLogger(logger));
  app.use(securityHeaders());
  app.use(corsPolicy(config.corsOrigin));

  app.use('/health', healthRouter({ readiness, details, token: config.metrics.token }));

  // After the probes, which would otherwise dominate the numbers of a quiet API.
  app.use(httpMetrics(metrics));

  // Before the JSON parser: signatures are checked against the raw body.
  app.use('/hooks', hooksRouter({ ...services, rateLimiter, config }));

  app.use(
    '/api',
    rateLimiter({ name: 'api', ...config.rateLimit }),
    express.json({ limit: '100kb' }),
  );
  app.use('/api/v1', apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
