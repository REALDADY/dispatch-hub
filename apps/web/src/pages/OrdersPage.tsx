import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, toQuery } from '../api/client';
import type { Order, OrderStatus, Page } from '../api/types';
import { ORDER_STATUSES } from '../api/types';
import { useUser } from '../auth/AuthContext';
import { ErrorMessage } from '../components/ErrorMessage';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate, STATUS_LABELS } from '../format';

export function OrdersPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as OrderStatus | '';
  const q = params.get('q') ?? '';
  const driverId = params.get('driverId') ?? undefined;
  const page = Number(params.get('page') ?? '1') || 1;
  const [search, setSearch] = useState(q);

  // Debounce the search box into the URL.
  useEffect(() => {
    const handle = setTimeout(() => {
      if (search !== q) update({ q: search || undefined, page: undefined });
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function update(changes: Record<string, string | undefined>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  }

  const query = toQuery({ status: status || undefined, q: q || undefined, driverId, page });
  const { data, error, isPending, isFetching } = useQuery({
    queryKey: ['orders', query],
    queryFn: () => api<Page<Order>>(`/api/orders${query}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <div className="page-header">
        <h1>{user.role === 'driver' ? 'My deliveries' : 'Orders'}</h1>
        {user.role !== 'driver' && (
          <Link className="btn btn--primary" to="/orders/new">
            New order
          </Link>
        )}
      </div>

      <div className="filters" role="search">
        <div className="field">
          <label htmlFor="order-search">Search</label>
          <input
            id="order-search"
            type="search"
            placeholder="Reference, customer or area"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="order-status">Status</label>
          <select
            id="order-status"
            value={status}
            onChange={(e) => update({ status: e.target.value || undefined, page: undefined })}
          >
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        {driverId && (
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => update({ driverId: undefined, page: undefined })}
          >
            Clear driver filter
          </button>
        )}
      </div>

      <ErrorMessage error={error} />
      {isPending ? (
        <p className="muted">Loading orders…</p>
      ) : data && data.data.length === 0 ? (
        <p className="empty">No orders match these filters.</p>
      ) : data ? (
        <div className="panel panel--flush" aria-busy={isFetching}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Customer</th>
                <th scope="col">Delivery</th>
                <th scope="col">Driver</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link to={`/orders/${order.id}`} className="ref">
                      {order.reference}
                    </Link>
                    <div className="muted small">
                      {order.quantity} × {order.product}
                    </div>
                  </td>
                  <td>
                    {order.customer.name}
                    <div className="muted small">{order.customer.area}</div>
                  </td>
                  <td>{formatDate(order.deliveryDate)}</td>
                  <td>{order.driver?.name ?? <span className="muted">Unassigned</span>}</td>
                  <td>
                    <StatusBadge status={order.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            pagination={data.pagination}
            onPageChange={(next) => update({ page: next > 1 ? String(next) : undefined })}
          />
        </div>
      ) : null}
    </>
  );
}
