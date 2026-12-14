import { useState } from 'react';
import type { OrderStatus } from '../api/types';
import { ACTION_LABELS } from '../format';

type Props = {
  allowed: OrderStatus[];
  busy?: boolean;
  onTransition: (status: OrderStatus, note?: string) => void;
};

/** Status buttons for exactly the transitions the API says this user may perform. */
export function OrderActions({ allowed, busy = false, onTransition }: Props) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const progress = allowed.filter((s) => s !== 'cancelled');
  const canCancel = allowed.includes('cancelled');

  if (!allowed.length) return <p className="muted">No further actions for this order.</p>;

  return (
    <div className="actions">
      <div className="actions__row">
        {progress.map((status) => (
          <button
            key={status}
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => onTransition(status)}
          >
            {ACTION_LABELS[status]}
          </button>
        ))}
        {canCancel && !cancelling && (
          <button
            type="button"
            className="btn btn--danger-ghost"
            disabled={busy}
            onClick={() => setCancelling(true)}
          >
            {ACTION_LABELS.cancelled}
          </button>
        )}
      </div>
      {cancelling && (
        <form
          className="cancel-form"
          onSubmit={(e) => {
            e.preventDefault();
            onTransition('cancelled', reason.trim());
          }}
        >
          <label htmlFor="cancel-reason">Reason for cancelling</label>
          <textarea
            id="cancel-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
            required
          />
          <div className="actions__row">
            <button type="submit" className="btn btn--danger" disabled={busy || !reason.trim()}>
              Confirm cancellation
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setCancelling(false)}>
              Keep order
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
