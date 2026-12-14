import { describe, expect, it } from 'vitest';
import { bearer, login, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

describe('role-based access', () => {
  it('keeps customer data away from drivers', async () => {
    const { token } = await login(ctx.app, ctx.fx.driver.email);
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/customers',
      headers: bearer(token),
    });
    expect(res.statusCode).toBe(403);
  });

  it('lets staff create and search customers', async () => {
    const { token } = await login(ctx.app, ctx.fx.dispatcher.email);
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: bearer(token),
      payload: {
        name: 'Palm Villa',
        phone: '+971 55 111 2222',
        area: 'Palm Jumeirah',
        address: 'Frond C, Villa 9',
      },
    });
    expect(created.statusCode).toBe(201);
    const found = await ctx.app.inject({
      method: 'GET',
      url: '/api/customers?q=palm',
      headers: bearer(token),
    });
    expect(found.json().data).toHaveLength(1);
    expect(found.json().pagination.total).toBe(1);
  });

  it('only lets admins create users, and rejects duplicate emails', async () => {
    const payload = {
      email: 'new.driver@test.dev',
      name: 'New Driver',
      role: 'driver',
      password: 'a-long-enough-password',
    };
    const asDispatcher = await ctx.app.inject({
      method: 'POST',
      url: '/api/users',
      headers: bearer((await login(ctx.app, ctx.fx.dispatcher.email)).token),
      payload,
    });
    expect(asDispatcher.statusCode).toBe(403);

    const adminToken = (await login(ctx.app, ctx.fx.admin.email)).token;
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/users',
      headers: bearer(adminToken),
      payload,
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).not.toHaveProperty('password_hash');

    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: '/api/users',
      headers: bearer(adminToken),
      payload: { ...payload, email: 'NEW.DRIVER@test.dev' },
    });
    expect(duplicate.statusCode).toBe(409);
  });

  it('rejects weak passwords for new users', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/users',
      headers: bearer((await login(ctx.app, ctx.fx.admin.email)).token),
      payload: { email: 'x@test.dev', name: 'X Person', role: 'driver', password: 'short' },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('system endpoints', () => {
  it('reports health with database status', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({ status: 'ok', database: 'ok' });
  });

  it('serves the OpenAPI document', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json().paths)).toEqual(
      expect.arrayContaining(['/api/auth/login', '/api/orders', '/api/orders/{id}/status']),
    );
  });

  it('returns the error envelope for unknown routes', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toMatchObject({ code: 'NOT_FOUND' });
    expect(res.json().error.requestId).toBeTruthy();
  });

  it('sends security headers', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });
});
