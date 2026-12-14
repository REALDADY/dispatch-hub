import { loadConfig } from '../config.js';
import { migrate } from './migrate.js';
import { createPool } from './pool.js';

const config = loadConfig();
const db = createPool(config.databaseUrl, config.databaseSsl);
try {
  const { applied, skipped } = await migrate(db);
  console.log(
    applied.length
      ? `Applied ${applied.length} migration(s): ${applied.join(', ')}`
      : `Database is up to date (${skipped} migration(s) already applied).`,
  );
} finally {
  await db.end();
}
