import 'dotenv/config';
import { setupDatabase } from '../src/database/setup.js';

const { MIGRATION_DATABASE_URL: ownerUrl, DATABASE_URL: appUrl } = process.env;
if (!ownerUrl || !appUrl) {
  console.error('MIGRATION_DATABASE_URL and DATABASE_URL are required');
  process.exit(1);
}
await setupDatabase({ ownerUrl, appUrl });
console.log('Migrations applied and API database user ready');
