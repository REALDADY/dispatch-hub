import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, toQuery } from '../api/client';
import type { Customer, Page } from '../api/types';
import { ErrorMessage } from '../components/ErrorMessage';
import { Pagination } from '../components/Pagination';

const EMPTY = { name: '', phone: '', area: '', address: '' };

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(EMPTY);
  const [adding, setAdding] = useState(false);

  const query = toQuery({ q: q || undefined, page });
  const { data, error, isPending } = useQuery({
    queryKey: ['customers', query],
    queryFn: () => api<Page<Customer>>(`/api/customers${query}`),
    placeholderData: keepPreviousData,
  });

  const create = useMutation({
    mutationFn: () => api<Customer>('/api/customers', { method: 'POST', body: form }),
    onSuccess: () => {
      setForm(EMPTY);
      setAdding(false);
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  return (
    <>
      <div className="page-header">
        <h1>Customers</h1>
        {!adding && (
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            Add customer
          </button>
        )}
      </div>

      {adding && (
        <form className="panel form form--wide" onSubmit={onSubmit} aria-label="New customer">
          <div className="form__row">
            {(
              [
                ['name', 'Name'],
                ['phone', 'Phone'],
                ['area', 'Area'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label htmlFor={`customer-${key}`}>{label}</label>
                <input
                  id={`customer-${key}`}
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  required
                />
              </div>
            ))}
          </div>
          <label htmlFor="customer-address">Address</label>
          <input
            id="customer-address"
            value={form.address}
            onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
            required
          />
          <ErrorMessage error={create.error} />
          <div className="actions__row">
            <button type="submit" className="btn btn--primary" disabled={create.isPending}>
              Save customer
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="filters" role="search">
        <div className="field">
          <label htmlFor="customer-search">Search</label>
          <input
            id="customer-search"
            type="search"
            placeholder="Name, phone or area"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      <ErrorMessage error={error} />
      {isPending ? (
        <p className="muted">Loading customers…</p>
      ) : data ? (
        <div className="panel panel--flush">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Phone</th>
                <th scope="col">Area</th>
                <th scope="col">Address</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.phone}</td>
                  <td>{c.area}</td>
                  <td>{c.address}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination pagination={data.pagination} onPageChange={setPage} />
        </div>
      ) : null}
    </>
  );
}
