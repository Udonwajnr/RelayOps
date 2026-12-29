import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// The Prisma CLI connects as the schema owner. The API uses DATABASE_URL, a
// restricted user that row-level security applies to.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.MIGRATION_DATABASE_URL ?? '' },
});
