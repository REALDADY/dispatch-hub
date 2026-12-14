import type { OrderStatus, Role } from './api/types';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  assigned: 'Assigned',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

/** Button labels for moving an order *to* a status. */
export const ACTION_LABELS: Record<OrderStatus, string> = {
  pending: 'Reopen',
  assigned: 'Assign',
  out_for_delivery: 'Start delivery',
  delivered: 'Mark delivered',
  cancelled: 'Cancel order',
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  dispatcher: 'Dispatcher',
  driver: 'Driver',
};

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** 'YYYY-MM-DD' → 'Mon, 14 Dec' without shifting through UTC. */
export function formatDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return dateFormat.format(new Date(y!, m! - 1, d!));
}

export const formatDateTime = (iso: string) => dateTimeFormat.format(new Date(iso));

export function todayIso() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
