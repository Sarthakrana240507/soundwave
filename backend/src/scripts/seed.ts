/** Usage: npm run seed. Idempotent; see seedData.ts for what is created. */
import { connectMongo, disconnectMongo } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { seedCatalog } from './seedData.js';

async function main() {
  await connectMongo();
  const created = await seedCatalog();
  logger.info({ created, storageDir: env.STORAGE_DIR }, 'Seed complete');
  console.log(`Seed complete: ${created} new song(s) created.`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(disconnectMongo);
