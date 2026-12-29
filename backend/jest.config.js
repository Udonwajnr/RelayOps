export default {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/tests/**/*.test.js'],
  // Creates and migrates the test database once per run.
  globalSetup: '<rootDir>/src/tests/helpers/global-setup.js',
  // Source is native ESM, so no transpilation step is needed.
  transform: {},
};
