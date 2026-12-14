import { describe, expect, it } from 'vitest';
import { allowedTransitions, canAssign, checkTransition } from './order-status.js';

const dispatcher = { id: 'd-1', role: 'dispatcher' as const };
const driver = { id: 'drv-1', role: 'driver' as const };
const otherDriver = { id: 'drv-2', role: 'driver' as const };

describe('order status machine', () => {
  it('lets staff cancel a pending order only with a reason', () => {
    const order = { status: 'pending' as const, driverId: null };
    expect(checkTransition(order, 'cancelled', dispatcher)).toEqual({
      ok: false,
      reason: 'note_required',
    });
    expect(checkTransition(order, 'cancelled', dispatcher, 'Customer asked')).toEqual({ ok: true });
  });

  it('rejects skipping steps', () => {
    const order = { status: 'pending' as const, driverId: null };
    expect(checkTransition(order, 'delivered', dispatcher)).toEqual({
      ok: false,
      reason: 'invalid_transition',
    });
    expect(
      checkTransition({ status: 'assigned', driverId: 'drv-1' }, 'delivered', dispatcher),
    ).toEqual({ ok: false, reason: 'invalid_transition' });
  });

  it('only lets the assigned driver progress an order', () => {
    const order = { status: 'assigned' as const, driverId: 'drv-1' };
    expect(checkTransition(order, 'out_for_delivery', driver).ok).toBe(true);
    expect(checkTransition(order, 'out_for_delivery', otherDriver)).toEqual({
      ok: false,
      reason: 'forbidden',
    });
  });

  it('never lets a driver cancel', () => {
    const order = { status: 'out_for_delivery' as const, driverId: 'drv-1' };
    expect(checkTransition(order, 'cancelled', driver, 'flat tyre')).toEqual({
      ok: false,
      reason: 'forbidden',
    });
  });

  it('treats delivered and cancelled as final', () => {
    expect(allowedTransitions({ status: 'delivered', driverId: 'drv-1' }, dispatcher)).toEqual([]);
    expect(allowedTransitions({ status: 'cancelled', driverId: null }, dispatcher)).toEqual([]);
  });

  it('lists the actions available to each role', () => {
    const order = { status: 'out_for_delivery' as const, driverId: 'drv-1' };
    expect(allowedTransitions(order, driver)).toEqual(['delivered']);
    expect(allowedTransitions(order, dispatcher)).toEqual(['delivered', 'cancelled']);
    expect(allowedTransitions(order, otherDriver)).toEqual([]);
  });

  it('allows assignment only for staff on pending or assigned orders', () => {
    expect(canAssign({ status: 'pending', driverId: null }, dispatcher)).toBe(true);
    expect(canAssign({ status: 'assigned', driverId: 'drv-1' }, dispatcher)).toBe(true);
    expect(canAssign({ status: 'out_for_delivery', driverId: 'drv-1' }, dispatcher)).toBe(false);
    expect(canAssign({ status: 'pending', driverId: null }, driver)).toBe(false);
  });
});
