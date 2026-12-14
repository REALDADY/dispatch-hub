import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import type { Config } from '../src/config.js';
import type { Db } from '../src/db/pool.js';
import { createPool } from '../src/db/pool.js';
import type { Role } from '../src/domain/roles.js';
import { TEST_DATABASE_URL } from './db-url.js';

export const PASSWORD = 'correct-horse-battery';

export const testConfig: Config = {
  env: 'test',
  port: 0,
  host: '127.0.0.1',
  databaseUrl: TEST_DATABASE_URL,
  databaseSsl: false,
  jwtSecret: 'test-secret-that-is-definitely-longer-than-32-chars',
  accessTokenTtlSeconds: 900,
  refreshTokenTtlDays: 14,
  corsOrigins: ['http://localhost:5173'],
  cookieSecure: false,
  cookieSameSite: 'lax',
  // High by default so tests can log in freely; the rate-limit test builds its own app.
  loginRateLimitMax: 1000,
  logLevel: 'silent',
};

export type TestUser = { id: string; email: string; role: Role };
export type Fixtures = {
  admin: TestUser;
  dispatcher: TestUser;
  driver: TestUser;
  otherDriver: TestUser;
  customerId: string;
};

let passwordHash: string | undefined;

async function resetData(db: Db): Promise<Fixtures> {
  await db.query(
    'TRUNCATE order_events, orders, customers, refresh_tokens, users RESTART IDENTITY CASCADE',
  );
  passwordHash ??= await hashPassword(PASSWORD);
  const make = async (email: string, role: Role, name: string): Promise<TestUser> => {
    const { rows } = await db.query<{ id: string }>(
      'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id',
      [email, name, role, passwordHash],
    );
    return { id: rows[0]!.id, email, role };
  };
  const admin = await make('admin@test.dev', 'admin', 'Admin');
  const dispatcher = await make('dispatcher@test.dev', 'dispatcher', 'Dispatcher');
  const driver = await make('driver@test.dev', 'driver', 'Driver One');
  const otherDriver = await make('driver2@test.dev', 'driver', 'Driver Two');
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO customers (name, phone, area, address)
     VALUES ('Test Customer', '+971 50 000 0000', 'Dubai Marina', 'Tower 1, Apt 1') RETURNING id`,
  );
  return { admin, dispatcher, driver, otherDriver, customerId: rows[0]!.id };
}

/**
 * Registers hooks that build one app per test file and reset the database
 * before every test. Returns a context object filled in by those hooks.
 */
export function setupTestApp(overrides: Partial<Config> = {}) {
  const ctx = {} as { app: FastifyInstance; db: Db; fx: Fixtures };
  beforeAll(async () => {
    ctx.db = createPool(TEST_DATABASE_URL, false);
    ctx.app = await buildApp({ config: { ...testConfig, ...overrides }, db: ctx.db });
  });
  beforeEach(async () => {
    ctx.fx = await resetData(ctx.db);
  });
  afterAll(async () => {
    await ctx.app?.close();
    await ctx.db?.end();
  });
  return ctx;
}

export async function login(app: FastifyInstance, email: string, password = PASSWORD) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  });
  const cookie = res.cookies.find((c) => c.name === 'dh_refresh');
  return { res, token: res.json().accessToken as string, refreshCookie: cookie?.value };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
