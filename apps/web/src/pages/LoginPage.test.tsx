import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { LoginPage } from './LoginPage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function renderLogin(showDemoAccounts = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <LoginPage showDemoAccounts={showDemoAccounts} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('LoginPage', () => {
  it('shows the API error when credentials are wrong', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/auth/login'
          ? json(401, {
              error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' },
            })
          : json(401, { error: {} }),
      ),
    );
    renderLogin();
    await userEvent.type(screen.getByLabelText('Email'), 'someone@test.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
  });

  it('fills in a demo account', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(401, { error: {} })),
    );
    renderLogin(true);
    await userEvent.click(screen.getByRole('button', { name: 'Driver' }));
    expect(screen.getByLabelText('Email')).toHaveValue('driver1@dispatchhub.dev');
  });
});
