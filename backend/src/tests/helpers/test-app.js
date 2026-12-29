import { Writable } from 'node:stream';
import { createApp } from '../../app.js';
import { loadConfig } from '../../config/env.js';
import { createLogger } from '../../config/logger.js';
import { testEnv } from './test-env.js';

/** Builds an app with explicit config and captures its log lines as objects. */
export function createTestApp({ env = {}, apiRouter, prisma, ...dependencies } = {}) {
  const logs = [];
  const destination = new Writable({
    write(chunk, encoding, callback) {
      logs.push(JSON.parse(chunk.toString()));
      callback();
    },
  });
  const app = createApp({
    config: loadConfig({ ...testEnv, ...env }),
    logger: createLogger({ destination }),
    prisma,
    apiRouter,
    ...dependencies,
  });
  return { app, logs };
}
