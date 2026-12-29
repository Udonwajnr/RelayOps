import base from './jest.config.js';

/** Suites that need neither PostgreSQL nor Redis. Every other one is an integration test. */
export const UNIT_SUITES = [
  'app',
  'connectors',
  'env',
  'graceful-shutdown',
  'monitoring-files',
  'observability',
  'outbound',
  'secret-box',
  'thread-pool',
  'workflow-definition',
];

export default {
  ...base,
  globalSetup: undefined,
  testMatch: UNIT_SUITES.map((name) => `<rootDir>/src/tests/${name}.test.js`),
};
