import pg from 'pg';
import { migrate } from '../src/db/migrate.js';
import { TEST_DATABASE_URL } from './db-url.js';

/** Recreate the schema from scratch and run every migration once per test run. */
export default async function setup() {
  const db = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(db);
  } finally {
    await db.end();
  }
}
