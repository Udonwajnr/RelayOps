import { readdir } from 'node:fs/promises';

const MIGRATIONS = new URL('../../prisma/migrations/', import.meta.url);

/** The migrations this version of the code was written for. */
export async function requiredMigrations(directory = MIGRATIONS) {
  const entries = await readdir(directory, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

/**
 * Refuses to start on a database that lacks a migration this code needs.
 * Migrations it does not know are accepted: after a rollback, the previous
 * version must be able to run on the newer schema.
 */
export async function assertSchemaIsCurrent(prisma, required) {
  const expected = required ?? (await requiredMigrations());
  let rows;
  try {
    rows = await prisma.$queryRaw`
      SELECT migration_name AS name FROM _prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  } catch (err) {
    throw new Error('Cannot read the applied migrations. Run `npm run db:setup` first', { cause: err });
  }
  const applied = new Set(rows.map((row) => row.name));
  const missing = expected.filter((name) => !applied.has(name));
  if (missing.length > 0) {
    throw new Error(`The database lacks migrations: ${missing.join(', ')}. Run \`npm run db:setup\` first`);
  }
}
