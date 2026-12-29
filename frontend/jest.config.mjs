import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: './' });

const loadConfig = createJestConfig({
  coverageProvider: 'v8',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // An address that tests can read and change.
    '^next/navigation$': '<rootDir>/tests/helpers/navigation.js',
  },
  testMatch: ['<rootDir>/tests/**/*.test.js'],
});

/** Next.js ignores all of node_modules, but React Flow and what it uses are ES modules only. */
export default async function jestConfig() {
  const config = await loadConfig();
  return { ...config, transformIgnorePatterns: ['/node_modules/(?!@xyflow/|d3-)', '^.+\\.module\\.(css|sass|scss)$'] };
}
