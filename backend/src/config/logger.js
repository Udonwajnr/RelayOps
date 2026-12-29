import pino from 'pino';

// Safety net only: callers should not log secrets in the first place.
const REDACTED_PATHS = ['password', 'token', 'secret', 'authorization', 'cookie'].flatMap(
  (key) => [key, `*.${key}`],
);

export function createLogger({ level = 'info', destination, service = 'relayops-api' } = {}) {
  return pino(
    {
      level,
      base: { service },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
    },
    destination,
  );
}
