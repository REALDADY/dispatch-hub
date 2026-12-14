import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OrderActions } from './OrderActions';
import { StatusBadge } from './StatusBadge';

describe('OrderActions', () => {
  it('shows only the transitions the API allows', () => {
    render(<OrderActions allowed={['out_for_delivery']} onTransition={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Start delivery' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('explains when nothing can be done', () => {
    render(<OrderActions allowed={[]} onTransition={vi.fn()} />);
    expect(screen.getByText('No further actions for this order.')).toBeInTheDocument();
  });

  it('progresses an order with one click', async () => {
    const onTransition = vi.fn();
    render(<OrderActions allowed={['delivered', 'cancelled']} onTransition={onTransition} />);
    await userEvent.click(screen.getByRole('button', { name: 'Mark delivered' }));
    expect(onTransition).toHaveBeenCalledWith('delivered');
  });

  it('requires a reason before cancelling', async () => {
    const onTransition = vi.fn();
    render(<OrderActions allowed={['cancelled']} onTransition={onTransition} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));

    const confirm = screen.getByRole('button', { name: 'Confirm cancellation' });
    expect(confirm).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Reason for cancelling'), '  Customer away  ');
    await userEvent.click(confirm);
    expect(onTransition).toHaveBeenCalledWith('cancelled', 'Customer away');
  });

  it('disables buttons while a request is in flight', () => {
    render(<OrderActions allowed={['out_for_delivery']} busy onTransition={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Start delivery' })).toBeDisabled();
  });
});

describe('StatusBadge', () => {
  it('renders a readable label', () => {
    render(<StatusBadge status="out_for_delivery" />);
    expect(screen.getByText('Out for delivery')).toHaveClass('badge--out_for_delivery');
  });
});
