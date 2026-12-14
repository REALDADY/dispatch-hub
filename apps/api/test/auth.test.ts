import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { bearer, login, setupTestApp, testConfig } from './helpers.js';

const ctx = setupTestApp();

describe('POST /api/auth/login', () => {
  it('returns an access token and sets an httpOnly refresh cookie', async () => {
    const { res, token } = await login(ctx.app, ctx.fx.dispatcher.email);
    expect(res.statusCode).toBe(200);
    expect(token).toMatch(/^ey/);
    expect(res.json().user).toMatchObject({ email: 'dispatcher@test.dev', role: 'dispatcher' });
    expect(res.json().user).not.toHaveProperty('password_hash');

    const cookie = res.cookies.find((c) => c.name === 'dh_refresh');
    expect(cookie).toMatchObject({ httpOnly: true, path: '/api/auth', sameSite: 'Lax' });
  });

  it('is case-insensitive on email', async () => {
    const { res } = await login(ctx.app, 'DISPATCHER@test.dev');
    expect(res.statusCode).toBe(200);
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const wrong = await login(ctx.app, ctx.fx.admin.email, 'nope');
    const unknown = await login(ctx.app, 'ghost@test.dev', 'nope');
    expect(wrong.res.statusCode).toBe(401);
    expect(unknown.res.statusCode).toBe(401);
    expect(wrong.res.json().error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.res.json().error.message).toBe(wrong.res.json().error.message);
  });

  it('rejects deactivated users', async () => {
    await ctx.db.query('UPDATE users SET active = false WHERE id = $1', [ctx.fx.driver.id]);
    const { res } = await login(ctx.app, ctx.fx.driver.email);
    expect(res.statusCode).toBe(401);
  });

  it('validates the request body', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'not-an-email' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
    expect(res.json().error.details.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(['body/email', 'body/password']),
    );
  });

  it('rate-limits repeated attempts on one account', async () => {
    const app = await buildApp({ config: { ...testConfig, loginRateLimitMax: 3 }, db: ctx.db });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 4; i++) {
        codes.push((await login(app, 'target@test.dev', 'wrong')).res.statusCode);
      }
      expect(codes).toEqual([401, 401, 401, 429]);
      // A different account from the same client is still allowed.
      expect((await login(app, ctx.fx.admin.email)).res.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});

describe('GET /api/auth/me', () => {
  it('requires a bearer token', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a tampered token', async () => {
    const { token } = await login(ctx.app, ctx.fx.driver.email);
    const [header, payload] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(payload!, 'base64url').toString()),
        role: 'admin',
      }),
    ).toString('base64url');
    const forged = `${header}.${forgedPayload}.${token.split('.')[2]}`;
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(forged),
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns the current user', async () => {
    const { token } = await login(ctx.app, ctx.fx.driver.email);
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(token),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: ctx.fx.driver.id, role: 'driver' });
  });
});

describe('refresh token rotation', () => {
  const refresh = (cookie: string | undefined) =>
    ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: cookie ? { dh_refresh: cookie } : {},
    });

  it('requires the refresh cookie', async () => {
    const res = await refresh(undefined);
    expect(res.statusCode).toBe(401);
  });

  it('issues a new access token and a new refresh token', async () => {
    const { refreshCookie } = await login(ctx.app, ctx.fx.admin.email);
    const res = await refresh(refreshCookie);
    expect(res.statusCode).toBe(200);
    expect(res.json().user.role).toBe('admin');
    const next = res.cookies.find((c) => c.name === 'dh_refresh')?.value;
    expect(next).toBeTruthy();
    expect(next).not.toBe(refreshCookie);
  });

  it('stores only a hash of the refresh token', async () => {
    const { refreshCookie } = await login(ctx.app, ctx.fx.admin.email);
    const { rows } = await ctx.db.query<{ token_hash: string }>(
      'SELECT token_hash FROM refresh_tokens',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).not.toContain(refreshCookie);
    expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('detects reuse of a rotated token and revokes the whole session', async () => {
    const { refreshCookie: first } = await login(ctx.app, ctx.fx.admin.email);
    const rotated = await refresh(first);
    const second = rotated.cookies.find((c) => c.name === 'dh_refresh')!.value;

    // An attacker replays the old token...
    const replay = await refresh(first);
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error.code).toBe('TOKEN_REUSED');

    // ...and the legitimate user's newer token is now revoked too.
    const legit = await refresh(second);
    expect(legit.statusCode).toBe(401);
  });

  it('rejects expired refresh tokens', async () => {
    const { refreshCookie } = await login(ctx.app, ctx.fx.admin.email);
    await ctx.db.query(`UPDATE refresh_tokens SET expires_at = now() - interval '1 minute'`);
    const res = await refresh(refreshCookie);
    expect(res.statusCode).toBe(401);
  });

  it('logout revokes the session', async () => {
    const { refreshCookie } = await login(ctx.app, ctx.fx.admin.email);
    const out = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      cookies: { dh_refresh: refreshCookie! },
    });
    expect(out.statusCode).toBe(204);
    const res = await refresh(refreshCookie);
    expect(res.statusCode).toBe(401);
  });
});
