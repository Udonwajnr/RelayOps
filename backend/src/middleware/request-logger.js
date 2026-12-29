import { pinoHttp } from 'pino-http';

// The token in a webhook URL grants access, so it is a secret as well.
const toLoggedPath = (url) => url.split('?')[0].replace(/^(\/+hooks\/+).+/i, '$1[REDACTED]');

const PROBES = new Set(['/health', '/health/live', '/health/ready']);

export function requestLogger(logger) {
  return pinoHttp({
    logger,
    genReqId: (req) => req.id,
    // Probes run every few seconds and would drown out real traffic.
    autoLogging: { ignore: (req) => PROBES.has(req.url) },
    customLogLevel: (req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    // Headers and query strings can carry credentials, so neither is logged.
    serializers: {
      req: (req) => ({
        id: req.id,
        method: req.method,
        path: toLoggedPath(req.url),
        remoteAddress: req.remoteAddress,
      }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  });
}
