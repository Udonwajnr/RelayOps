import 'dotenv/config';
import { loadConfig } from '../src/config/env.js';
import { createPrismaClient } from '../src/database/client.js';
import { reencryptSecrets } from '../src/database/reencrypt-secrets.js';
import { createSecretBox } from '../src/utils/secret-box.js';

if (!process.env.MIGRATION_DATABASE_URL) {
  console.error('MIGRATION_DATABASE_URL is required');
  process.exit(1);
}
const { encryption } = loadConfig(process.env);
const ownerDb = createPrismaClient(process.env.MIGRATION_DATABASE_URL);
try {
  const count = await reencryptSecrets({ ownerDb, secretBox: createSecretBox(encryption) });
  console.log(`Re-encrypted ${count} secrets with key version ${encryption.activeVersion}`);
} finally {
  await ownerDb.$disconnect();
}
