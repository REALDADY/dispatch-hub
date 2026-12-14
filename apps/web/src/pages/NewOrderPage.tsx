import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { Customer, OrderDetail, Page, StaffUser } from '../api/types';
import { ErrorMessage } from '../components/ErrorMessage';
import { todayIso } from '../format';

const PRODUCTS = ['5 gal water bottle', '1.5L water (case of 12)', '500ml water (case of 24)'];

export function NewOrderPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    customerId: '',
    product: PRODUCTS[0]!,
    quantity: 1,
    deliveryDate: todayIso(),
    driverId: '',
    notes: '',
  });

  const customers = useQuery({
    queryKey: ['customers', 'all'],
    queryFn: () => api<Page<Customer>>('/api/customers?pageSize=100'),
  });
  const drivers = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api<{ data: StaffUser[] }>('/api/users?role=driver'),
  });

  const create = useMutation({
    mutationFn: () =>
      api<OrderDetail>('/api/orders', {
        method: 'POST',
        body: {
          customerId: form.customerId,
          product: form.product,
          quantity: form.quantity,
          deliveryDate: form.deliveryDate,
          driverId: form.driverId || undefined,
          notes: form.notes.trim() || undefined,
        },
      }),
    onSuccess: (order) => navigate(`/orders/${order.id}`),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.mutate();
  }

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  return (
    <>
      <p>
        <Link to="/orders">← All orders</Link>
      </p>
      <h1>New order</h1>
      <form className="panel form form--wide" onSubmit={onSubmit}>
        <label htmlFor="customer">Customer</label>
        <select
          id="customer"
          value={form.customerId}
          onChange={(e) => set('customerId', e.target.value)}
          required
        >
          <option value="">Choose a customer…</option>
          {customers.data?.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} — {c.area}
            </option>
          ))}
        </select>

        <div className="form__row">
          <div>
            <label htmlFor="product">Product</label>
            <select
              id="product"
              value={form.product}
              onChange={(e) => set('product', e.target.value)}
            >
              {PRODUCTS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="quantity">Quantity</label>
            <input
              id="quantity"
              type="number"
              min={1}
              max={500}
              value={form.quantity}
              onChange={(e) => set('quantity', Number(e.target.value))}
              required
            />
          </div>
          <div>
            <label htmlFor="deliveryDate">Delivery date</label>
            <input
              id="deliveryDate"
              type="date"
              value={form.deliveryDate}
              onChange={(e) => set('deliveryDate', e.target.value)}
              required
            />
          </div>
        </div>

        <label htmlFor="driver">Driver (optional)</label>
        <select id="driver" value={form.driverId} onChange={(e) => set('driverId', e.target.value)}>
          <option value="">Assign later</option>
          {drivers.data?.data
            .filter((d) => d.active)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>

        <label htmlFor="notes">Notes (optional)</label>
        <textarea
          id="notes"
          rows={3}
          maxLength={500}
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
        />

        <ErrorMessage error={create.error ?? customers.error} />
        <div className="actions__row">
          <button type="submit" className="btn btn--primary" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create order'}
          </button>
          <Link to="/orders" className="btn btn--ghost">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
