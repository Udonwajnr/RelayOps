import { createPrismaClient } from '../../database/client.js';
import { setupDatabase } from '../../database/setup.js';
import {
  JOBS_OWNER_URL,
  jobsEnv,
  OWNER_URL,
  testEnv,
  WORKFLOWS_OWNER_URL,
  workflowsEnv,
} from './test-env.js';

export default async function globalSetup() {
  await prepareDatabase(OWNER_URL, testEnv.DATABASE_URL);
  await prepareDatabase(JOBS_OWNER_URL, jobsEnv.DATABASE_URL);
  await prepareDatabase(WORKFLOWS_OWNER_URL, workflowsEnv.DATABASE_URL);
}

async function prepareDatabase(ownerUrl, appUrl) {
  const databaseName = new URL(ownerUrl).pathname.slice(1);
  // This empties the database, so never accept one that is not clearly for tests.
  if (!/^\w+_test$/.test(databaseName)) {
    throw new Error('The test database name must end in _test');
  }

  const maintenanceUrl = new URL(ownerUrl);
  maintenanceUrl.pathname = '/postgres';
  const server = createPrismaClient(maintenanceUrl.href);
  try {
    const found = await server.$queryRaw`
      SELECT 1 AS found FROM pg_database WHERE datname = ${databaseName}`;
    if (found.length === 0) await server.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await server.$disconnect();
  }

  await setupDatabase({ ownerUrl, appUrl });

  const owner = createPrismaClient(ownerUrl);
  try {
    await owner.$executeRaw`TRUNCATE users, organizations CASCADE`;
  } finally {
    await owner.$disconnect();
  }
}
