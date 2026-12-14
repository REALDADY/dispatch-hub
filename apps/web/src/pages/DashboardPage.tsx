import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Dashboard } from '../api/types';
import { ORDER_STATUSES } from '../api/types';
import { useUser } from '../auth/AuthContext';
import { ErrorMessage } from '../components/ErrorMessage';
import { STATUS_LABELS } from '../format';

export function DashboardPage() {
  const user = useUser();
  const { data, error, isPending } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Dashboard>('/api/dashboard'),
    refetchInterval: 30_000,
  });

  return (
    <>
      <div className="page-header">
        <h1>Good to see you, {user.name.split(' ')[0]}</h1>
        {user.role !== 'driver' && (
          <Link className="btn btn--primary" to="/orders/new">
            New order
          </Link>
        )}
      </div>
      <ErrorMessage error={error} />
      {isPending ? (
        <p className="muted">Loading…</p>
      ) : data ? (
        <>
          <section aria-labelledby="today-heading" className="panel">
            <h2 id="today-heading">Today</h2>
            <p className="today">
              <strong>{data.today.delivered}</strong> of <strong>{data.today.total}</strong>{' '}
              deliveries completed
            </p>
            <div
              className="progress"
              role="progressbar"
              aria-label="Deliveries completed today"
              aria-valuemin={0}
              aria-valuemax={data.today.total}
              aria-valuenow={data.today.delivered}
            >
              <span
                style={{
                  width: `${data.today.total ? (data.today.delivered / data.today.total) * 100 : 0}%`,
                }}
              />
            </div>
          </section>

          <section aria-labelledby="status-heading">
            <h2 id="status-heading" className="section-title">
              Orders by status
            </h2>
            <ul className="stats">
              {ORDER_STATUSES.map((status) => (
                <li key={status}>
                  <Link to={`/orders?status=${status}`} className={`stat stat--${status}`}>
                    <span className="stat__value">{data.byStatus[status]}</span>
                    <span className="stat__label">{STATUS_LABELS[status]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {data.drivers.length > 0 && (
            <section aria-labelledby="drivers-heading" className="panel">
              <h2 id="drivers-heading">Driver workload</h2>
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Driver</th>
                    <th scope="col" className="num">
                      Open orders
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.drivers.map((driver) => (
                    <tr key={driver.id}>
                      <td>
                        <Link to={`/orders?driverId=${driver.id}`}>{driver.name}</Link>
                      </td>
                      <td className="num">{driver.openOrders}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : null}
    </>
  );
}
