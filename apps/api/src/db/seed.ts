import { pathToFileURL } from 'node:url';
import { hashPassword } from '../auth/passwords.js';
import { loadConfig } from '../config.js';
import { migrate } from './migrate.js';
import type { Db } from './pool.js';
import { createPool, withTransaction } from './pool.js';

export const DEMO_PASSWORD = 'DispatchDemo2026';

export const DEMO_USERS = [
  { email: 'admin@dispatchhub.dev', name: 'Aisha Rahman', role: 'admin' },
  { email: 'dispatcher@dispatchhub.dev', name: 'Omar Haddad', role: 'dispatcher' },
  { email: 'driver1@dispatchhub.dev', name: 'Yusuf Karim', role: 'driver' },
  { email: 'driver2@dispatchhub.dev', name: 'Ravi Menon', role: 'driver' },
] as const;

const CUSTOMERS = [
  [
    'Marina Heights Residence',
    '+971 50 123 4501',
    'Dubai Marina',
    'Tower B, Apt 1204, Marina Walk',
  ],
  ['Al Barsha Clinic', '+971 4 555 0102', 'Al Barsha', 'Building 7, Street 21, Al Barsha 1'],
  ['Jumeirah Café', '+971 55 987 6603', 'Jumeirah', 'Villa 18, Jumeirah Beach Road'],
  ['Deira Trading Office', '+971 4 222 1904', 'Deira', 'Office 302, Al Maktoum Road'],
  ['Silicon Oasis Family', '+971 52 444 7705', 'Dubai Silicon Oasis', 'Cedre Villas, Villa 42'],
  ['Business Bay Studio', '+971 56 321 0006', 'Business Bay', 'Bay Square, Building 3, Unit 110'],
] as const;

const PRODUCTS = ['5 gal water bottle', '1.5L water (case of 12)', '500ml water (case of 24)'];

/** Inserts demo users, customers and orders. Does nothing if users already exist. */
export async function seed(db: Db): Promise<boolean> {
  const existing = await db.query('SELECT 1 FROM users LIMIT 1');
  if (existing.rowCount) return false;

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  await withTransaction(db, async (client) => {
    const users: Record<string, string> = {};
    for (const u of DEMO_USERS) {
      const { rows } = await client.query<{ id: string }>(
        'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id',
        [u.email, u.name, u.role, passwordHash],
      );
      users[u.role === 'driver' ? u.email : u.role] = rows[0]!.id;
    }
    const dispatcher = users.dispatcher!;
    const drivers = [users['driver1@dispatchhub.dev']!, users['driver2@dispatchhub.dev']!];

    const customerIds: string[] = [];
    for (const [name, phone, area, address] of CUSTOMERS) {
      const { rows } = await client.query<{ id: string }>(
        'INSERT INTO customers (name, phone, area, address) VALUES ($1, $2, $3, $4) RETURNING id',
        [name, phone, area, address],
      );
      customerIds.push(rows[0]!.id);
    }

    // A spread of orders around today so the dashboard has something to show.
    const plan = [
      { status: 'pending', day: 0 },
      { status: 'pending', day: 1 },
      { status: 'pending', day: 2 },
      { status: 'assigned', day: 0 },
      { status: 'assigned', day: 1 },
      { status: 'out_for_delivery', day: 0 },
      { status: 'out_for_delivery', day: 0 },
      { status: 'delivered', day: 0 },
      { status: 'delivered', day: -1 },
      { status: 'delivered', day: -2 },
      { status: 'cancelled', day: -1 },
    ] as const;

    for (const [i, item] of plan.entries()) {
      const driver =
        item.status === 'pending' || item.status === 'cancelled' ? null : drivers[i % 2]!;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO orders (customer_id, driver_id, status, product, quantity, delivery_date, created_by)
         VALUES ($1, $2, $3, $4, $5, CURRENT_DATE + $6::int, $7) RETURNING id`,
        [
          customerIds[i % customerIds.length],
          driver,
          item.status,
          PRODUCTS[i % PRODUCTS.length],
          1 + (i % 4),
          item.day,
          dispatcher,
        ],
      );
      const orderId = rows[0]!.id;
      const events: [string, string | null, string | null, string, string | null][] = [
        ['created', null, 'pending', dispatcher, null],
      ];
      if (driver) events.push(['assigned', 'pending', 'assigned', dispatcher, 'Assigned by seed']);
      if (item.status === 'out_for_delivery' || item.status === 'delivered') {
        events.push(['status_changed', 'assigned', 'out_for_delivery', driver!, null]);
      }
      if (item.status === 'delivered') {
        events.push(['status_changed', 'out_for_delivery', 'delivered', driver!, null]);
      }
      if (item.status === 'cancelled') {
        events.push(['status_changed', 'pending', 'cancelled', dispatcher, 'Customer travelling']);
      }
      for (const [type, from, to, actor, note] of events) {
        await client.query(
          `INSERT INTO order_events (order_id, actor_id, type, from_status, to_status, note)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [orderId, actor, type, from, to, note],
        );
      }
    }
  });
  return true;
}

// Run directly: `npm run seed`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  if (config.env === 'production' && process.env.SEED_DEMO_DATA !== 'true') {
    console.log('Skipping demo seed (set SEED_DEMO_DATA=true to load demo data in production).');
    process.exit(0);
  }
  const db = createPool(config.databaseUrl, config.databaseSsl);
  try {
    await migrate(db);
    const inserted = await seed(db);
    console.log(inserted ? 'Seeded demo data.' : 'Users already exist; seed skipped.');
  } finally {
    await db.end();
  }
}
