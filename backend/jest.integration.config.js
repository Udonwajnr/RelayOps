import base from './jest.config.js';
import { UNIT_SUITES } from './jest.unit.config.js';

/** Needs PostgreSQL and Redis. A new suite lands here unless it is listed as a unit suite. */
export default {
  ...base,
  testPathIgnorePatterns: ['/node_modules/', `/src/tests/(${UNIT_SUITES.join('|')})\\.test\\.js$`],
};
