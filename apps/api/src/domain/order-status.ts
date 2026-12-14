import type { AuthUser, Role } from './roles.js';

export const ORDER_STATUSES = [
  'pending',
  'assigned',
  'out_for_delivery',
  'delivered',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

type Rule = {
  roles: readonly Role[];
  /** Drivers may only act on orders assigned to them. */
  driverMustBeAssignee?: boolean;
  /** A reason is required, e.g. why an order was cancelled. */
  requiresNote?: boolean;
};

const STAFF: readonly Role[] = ['admin', 'dispatcher'];
const STAFF_AND_DRIVER: readonly Role[] = ['admin', 'dispatcher', 'driver'];

/**
 * Status changes allowed by POST /orders/:id/status. pending → assigned happens
 * only through assignment (POST /orders/:id/assign), which also sets the driver.
 */
const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, Rule>>> = {
  pending: {
    cancelled: { roles: STAFF, requiresNote: true },
  },
  assigned: {
    out_for_delivery: { roles: STAFF_AND_DRIVER, driverMustBeAssignee: true },
    cancelled: { roles: STAFF, requiresNote: true },
  },
  out_for_delivery: {
    delivered: { roles: STAFF_AND_DRIVER, driverMustBeAssignee: true },
    cancelled: { roles: STAFF, requiresNote: true },
  },
  delivered: {},
  cancelled: {},
};

const ASSIGNABLE: readonly OrderStatus[] = ['pending', 'assigned'];

export type OrderState = { status: OrderStatus; driverId: string | null };

export type TransitionCheck =
  { ok: true } | { ok: false; reason: 'invalid_transition' | 'forbidden' | 'note_required' };

export function checkTransition(
  order: OrderState,
  to: OrderStatus,
  actor: Pick<AuthUser, 'id' | 'role'>,
  note?: string | null,
): TransitionCheck {
  const rule = TRANSITIONS[order.status][to];
  if (!rule) return { ok: false, reason: 'invalid_transition' };
  if (!rule.roles.includes(actor.role)) return { ok: false, reason: 'forbidden' };
  if (rule.driverMustBeAssignee && actor.role === 'driver' && order.driverId !== actor.id) {
    return { ok: false, reason: 'forbidden' };
  }
  if (rule.requiresNote && !note?.trim()) return { ok: false, reason: 'note_required' };
  return { ok: true };
}

/** Target statuses this actor may move the order to (notes are not checked here). */
export function allowedTransitions(
  order: OrderState,
  actor: Pick<AuthUser, 'id' | 'role'>,
): OrderStatus[] {
  return ORDER_STATUSES.filter((to) => {
    const check = checkTransition(order, to, actor, 'x');
    return check.ok;
  });
}

export function canAssign(order: OrderState, actor: Pick<AuthUser, 'role'>): boolean {
  return STAFF.includes(actor.role) && ASSIGNABLE.includes(order.status);
}

export function transitionRequiresNote(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from][to]?.requiresNote ?? false;
}
