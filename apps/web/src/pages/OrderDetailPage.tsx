import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { OrderDetail, OrderEvent, OrderStatus, StaffUser } from '../api/types';
import { ErrorMessage } from '../components/ErrorMessage';
import { OrderActions } from '../components/OrderActions';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate, formatDateTime, STATUS_LABELS } from '../format';

function describeEvent(event: OrderEvent) {
  if (event.type === 'created') return 'Order created';
  if (event.type === 'assigned') return event.note ?? 'Driver assigned';
  return `${STATUS_LABELS[event.fromStatus!]} → ${STATUS_LABELS[event.toStatus!]}`;
}

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const key = ['order', id];
  const {
    data: order,
    error,
    isPending,
  } = useQuery({
    queryKey: key,
    queryFn: () => api<OrderDetail>(`/api/orders/${id}`),
  });

  const onUpdated = (updated: OrderDetail) => {
    queryClient.setQueryData(key, updated);
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const transition = useMutation({
    mutationFn: (input: { status: OrderStatus; note?: string }) =>
      api<OrderDetail>(`/api/orders/${id}/status`, { method: 'POST', body: input }),
    onSuccess: onUpdated,
  });

  const assign = useMutation({
    mutationFn: (driverId: string) =>
      api<OrderDetail>(`/api/orders/${id}/assign`, { method: 'POST', body: { driverId } }),
    onSuccess: onUpdated,
  });

  if (isPending) return <p className="muted">Loading order…</p>;
  if (error || !order) return <ErrorMessage error={error ?? new Error('Order not found')} />;

  return (
    <>
      <p>
        <Link to="/orders">← All orders</Link>
      </p>
      <div className="page-header">
        <h1>
          Order {order.reference} <StatusBadge status={order.status} />
        </h1>
      </div>

      <div className="grid">
        <section className="panel" aria-labelledby="details-heading">
          <h2 id="details-heading">Delivery</h2>
          <dl className="details">
            <dt>Customer</dt>
            <dd>
              {order.customer.name}
              <div className="muted small">{order.customer.phone}</div>
            </dd>
            <dt>Address</dt>
            <dd>
              {order.customer.address}, {order.customer.area}
            </dd>
            <dt>Items</dt>
            <dd>
              {order.quantity} × {order.product}
            </dd>
            <dt>Delivery date</dt>
            <dd>{formatDate(order.deliveryDate)}</dd>
            <dt>Driver</dt>
            <dd>{order.driver?.name ?? <span className="muted">Unassigned</span>}</dd>
            {order.notes && (
              <>
                <dt>Notes</dt>
                <dd>{order.notes}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="panel" aria-labelledby="actions-heading">
          <h2 id="actions-heading">Actions</h2>
          <ErrorMessage error={transition.error ?? assign.error} />
          {order.canAssign && (
            <AssignDriver
              currentDriverId={order.driver?.id}
              busy={assign.isPending}
              onAssign={(driverId) => assign.mutate(driverId)}
            />
          )}
          <OrderActions
            allowed={order.allowedTransitions}
            busy={transition.isPending}
            onTransition={(status, note) => transition.mutate({ status, note })}
          />
        </section>
      </div>

      <section className="panel" aria-labelledby="history-heading">
        <h2 id="history-heading">History</h2>
        <ol className="timeline">
          {order.events.map((event) => (
            <li key={event.id}>
              <div>
                <strong>{describeEvent(event)}</strong>
                {event.type === 'status_changed' && event.note && (
                  <span className="muted"> — {event.note}</span>
                )}
              </div>
              <div className="muted small">
                {event.actor.name} ·{' '}
                <time dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function AssignDriver({
  currentDriverId,
  busy,
  onAssign,
}: {
  currentDriverId?: string;
  busy: boolean;
  onAssign: (driverId: string) => void;
}) {
  const [driverId, setDriverId] = useState('');
  const { data } = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api<{ data: StaffUser[] }>('/api/users?role=driver'),
  });
  const drivers = data?.data.filter((d) => d.active && d.id !== currentDriverId) ?? [];

  return (
    <form
      className="assign"
      onSubmit={(e) => {
        e.preventDefault();
        if (driverId) onAssign(driverId);
      }}
    >
      <label htmlFor="driver">{currentDriverId ? 'Reassign to' : 'Assign driver'}</label>
      <div className="assign__row">
        <select id="driver" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
          <option value="">Choose a driver…</option>
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn--primary" disabled={!driverId || busy}>
          Assign
        </button>
      </div>
    </form>
  );
}
