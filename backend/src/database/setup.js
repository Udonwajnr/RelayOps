import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ownerConnectionUrls } from '../config/connection-security.js';
import { defaultConnectors } from '../modules/connectors/index.js';
import { createPrismaClient } from './client.js';

const backendDir = fileURLToPath(new URL('../../', import.meta.url));
const prismaCli = fileURLToPath(new URL('../../node_modules/.bin/prisma', import.meta.url));

/** Leaves `enabled` alone, so a connector that was switched off stays off. */
async function syncConnectorCatalog(db) {
  for (const { key, name, description } of defaultConnectors.list()) {
    await db.connector.upsert({
      where: { key },
      create: { key, name, description },
      update: { name, description },
    });
  }
}

/** Applies migrations as the owner, then prepares the API's login and the catalog. */
export async function setupDatabase({ ownerUrl, appUrl }) {
  const appUser = decodeURIComponent(new URL(appUrl).username);
  const appPassword = decodeURIComponent(new URL(appUrl).password);
  if (appUser === decodeURIComponent(new URL(ownerUrl).username)) {
    throw new Error('DATABASE_URL and MIGRATION_DATABASE_URL must use different users');
  }

  const { cli, driver } = ownerConnectionUrls(ownerUrl);
  await promisify(execFile)(prismaCli, ['migrate', 'deploy'], {
    cwd: backendDir,
    env: { ...process.env, MIGRATION_DATABASE_URL: cli },
  });

  const owner = createPrismaClient(driver);
  try {
    // DDL takes no bind parameters, so PostgreSQL's format() does the quoting.
    const [{ sql }] = await owner.$queryRaw`
      SELECT format(
        CASE WHEN EXISTS (SELECT FROM pg_roles WHERE rolname = ${appUser})
          THEN 'ALTER ROLE %I LOGIN PASSWORD %L'
          ELSE 'CREATE ROLE %I LOGIN PASSWORD %L' END,
        ${appUser}::text, ${appPassword}::text) AS sql`;
    await owner.$executeRawUnsafe(sql);
    const [{ grant }] = await owner.$queryRaw`
      SELECT format('GRANT relayops_app TO %I', ${appUser}::text) AS grant`;
    await owner.$executeRawUnsafe(grant);
    // Set for the role, because a transaction pooler does not pass on settings of
    // a connection. A query or an idle transaction that takes this long is a fault,
    // and would hold its connection and locks.
    for (const setting of ['statement_timeout', 'idle_in_transaction_session_timeout']) {
      const [{ alter }] = await owner.$queryRaw`
        SELECT format('ALTER ROLE %I SET %I = %L', ${appUser}::text, ${setting}::text, '30s') AS alter`;
      await owner.$executeRawUnsafe(alter);
    }
    // Lets the API and worker check at startup that the schema fits their code.
    await owner.$executeRawUnsafe('GRANT SELECT ON _prisma_migrations TO relayops_app');
    await syncConnectorCatalog(owner);
  } finally {
    await owner.$disconnect();
  }
}
