import { describe, expect, it } from 'vitest';
import { bearer, login, setupTestApp } from './helpers.js';

const ctx = setupTestApp();

const today = () => new Date().toISOString().slice(0, 10);

async function tokenFor(email: string) {
  return (await login(ctx.app, email)).token;
}

async function createOrder(token: string, extra: Record<string, unknown> = {}) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: bearer(token),
    payload: {
      customerId: ctx.fx.customerId,
      product: '5 gal water bottle',
      quantity: 2,
      deliveryDate: today(),
      ...extra,
    },
  });
}

async function setStatus(token: string, id: string, status: string, note?: string) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/orders/${id}/status`,
    headers: bearer(token),
    payload: note ? { status, note } : { status },
  });
}

async function assign(token: string, id: string, driverId: string) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/orders/${id}/assign`,
    headers: bearer(token),
    payload: { driverId },
  });
}

describe('creating orders', () => {
  it('lets a dispatcher create an order and records a "created" event', async () => {
    const token = await tokenFor(ctx.fx.dispatcher.email);
    const res = await createOrder(token);
    expect(res.statusCode).toBe(201);
    const order = res.json();
    expect(order).toMatchObject({ status: 'pending', quantity: 2, driver: null });
    expect(order.reference).toMatch(/^DH-\d+$/);
    expect(order.events).toHaveLength(1);
    expect(order.events[0]).toMatchObject({ type: 'created', toStatus: 'pending' });
    expect(order.canAssign).toBe(true);
  });

  it('assigns immediately when a driver is given', async () => {
    const token = await tokenFor(ctx.fx.dispatcher.email);
    const res = await createOrder(token, { driverId: ctx.fx.driver.id });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'assigned', driver: { id: ctx.fx.driver.id } });
    expect(res.json().events.map((e: { type: string }) => e.type)).toEqual(['created', 'assigned']);
  });

  it('forbids drivers from creating orders', async () => {
    const res = await createOrder(await tokenFor(ctx.fx.driver.email));
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN');
  });

  it('validates the payload', async () => {
    const token = await tokenFor(ctx.fx.dispatcher.email);
    const res = await createOrder(token, { quantity: 0, deliveryDate: '14/12/2026' });
    expect(res.statusCode).toBe(400);
    const paths = res.json().error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['body/quantity', 'body/deliveryDate']));
  });

  it('rejects unknown customers and non-driver assignees', async () => {
    const token = await tokenFor(ctx.fx.dispatcher.email);
    const badCustomer = await createOrder(token, {
      customerId: '00000000-0000-4000-8000-000000000000',
    });
    expect(badCustomer.statusCode).toBe(400);
    const notADriver = await createOrder(token, { driverId: ctx.fx.admin.id });
    expect(notADriver.statusCode).toBe(400);
    expect(notADriver.json().error.message).toMatch(/active driver/);
  });
});

describe('order lifecycle', () => {
  it('runs pending → assigned → out_for_delivery → delivered with an audit trail', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const driver = await tokenFor(ctx.fx.driver.email);
    const { id } = (await createOrder(staff)).json();

    expect((await assign(staff, id, ctx.fx.driver.id)).json().status).toBe('assigned');

    const out = await setStatus(driver, id, 'out_for_delivery');
    expect(out.statusCode).toBe(200);
    expect(out.json().allowedTransitions).toEqual(['delivered']);

    const done = await setStatus(driver, id, 'delivered', 'Left with reception');
    expect(done.statusCode).toBe(200);
    const order = done.json();
    expect(order.status).toBe('delivered');
    expect(order.allowedTransitions).toEqual([]);
    expect(
      order.events.map((e: { fromStatus: string | null; toStatus: string }) => [
        e.fromStatus,
        e.toStatus,
      ]),
    ).toEqual([
      [null, 'pending'],
      ['pending', 'assigned'],
      ['assigned', 'out_for_delivery'],
      ['out_for_delivery', 'delivered'],
    ]);
    expect(order.events[3]).toMatchObject({
      note: 'Left with reception',
      actor: { id: ctx.fx.driver.id },
    });
  });

  it('refuses to skip a step', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const { id } = (await createOrder(staff)).json();
    const res = await setStatus(staff, id, 'delivered');
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('INVALID_TRANSITION');
  });

  it('requires a reason to cancel', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const { id } = (await createOrder(staff)).json();
    expect((await setStatus(staff, id, 'cancelled')).statusCode).toBe(400);
    const res = await setStatus(staff, id, 'cancelled', 'Customer cancelled by phone');
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('cancelled');
  });

  it('does not let a driver cancel their order', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const driver = await tokenFor(ctx.fx.driver.email);
    const { id } = (await createOrder(staff, { driverId: ctx.fx.driver.id })).json();
    const res = await setStatus(driver, id, 'cancelled', 'not today');
    expect(res.statusCode).toBe(403);
  });

  it('cannot reassign an order once it is out for delivery', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const { id } = (await createOrder(staff, { driverId: ctx.fx.driver.id })).json();
    await setStatus(staff, id, 'out_for_delivery');
    const res = await assign(staff, id, ctx.fx.otherDriver.id);
    expect(res.statusCode).toBe(409);
  });

  it('reassigns and notes it in the history', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const { id } = (await createOrder(staff, { driverId: ctx.fx.driver.id })).json();
    const res = await assign(staff, id, ctx.fx.otherDriver.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().driver.id).toBe(ctx.fx.otherDriver.id);
    expect(res.json().events.at(-1).note).toBe('Reassigned to Driver Two');
    expect((await assign(staff, id, ctx.fx.otherDriver.id)).statusCode).toBe(409);
  });
});

describe('driver visibility', () => {
  it("hides other drivers' orders from list, detail and updates", async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const mine = (await createOrder(staff, { driverId: ctx.fx.driver.id })).json();
    const theirs = (await createOrder(staff, { driverId: ctx.fx.otherDriver.id })).json();
    await createOrder(staff); // unassigned

    const driver = await tokenFor(ctx.fx.driver.email);
    const list = await ctx.app.inject({
      method: 'GET',
      // Passing someone else's driverId must not widen the scope.
      url: `/api/orders?driverId=${ctx.fx.otherDriver.id}`,
      headers: bearer(driver),
    });
    expect(list.json().data.map((o: { id: string }) => o.id)).toEqual([mine.id]);

    const detail = await ctx.app.inject({
      method: 'GET',
      url: `/api/orders/${theirs.id}`,
      headers: bearer(driver),
    });
    expect(detail.statusCode).toBe(404);
    expect((await setStatus(driver, theirs.id, 'out_for_delivery')).statusCode).toBe(404);
  });
});

describe('listing orders', () => {
  it('filters and paginates', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    for (let i = 0; i < 3; i++) await createOrder(staff);
    const assigned = (await createOrder(staff, { driverId: ctx.fx.driver.id })).json();

    const page = await ctx.app.inject({
      method: 'GET',
      url: '/api/orders?status=pending&pageSize=2&page=2',
      headers: bearer(staff),
    });
    expect(page.json().pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    expect(page.json().data).toHaveLength(1);

    const search = await ctx.app.inject({
      method: 'GET',
      url: `/api/orders?q=${assigned.reference}`,
      headers: bearer(staff),
    });
    expect(search.json().data.map((o: { id: string }) => o.id)).toEqual([assigned.id]);
  });

  it('rejects invalid filters', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/orders?status=lost&pageSize=1000',
      headers: bearer(staff),
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('dashboard', () => {
  it('counts orders by status and shows driver workload', async () => {
    const staff = await tokenFor(ctx.fx.dispatcher.email);
    await createOrder(staff);
    await createOrder(staff, { driverId: ctx.fx.driver.id });
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/dashboard',
      headers: bearer(staff),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().byStatus).toMatchObject({ pending: 1, assigned: 1, delivered: 0 });
    expect(res.json().today).toEqual({ total: 2, delivered: 0 });
    expect(res.json().drivers).toEqual([
      { id: ctx.fx.driver.id, name: 'Driver One', openOrders: 1 },
      { id: ctx.fx.otherDriver.id, name: 'Driver Two', openOrders: 0 },
    ]);

    const driverView = await ctx.app.inject({
      method: 'GET',
      url: '/api/dashboard',
      headers: bearer(await tokenFor(ctx.fx.otherDriver.email)),
    });
    expect(driverView.json().byStatus.assigned).toBe(0);
    expect(driverView.json().drivers).toEqual([]);
  });
});
