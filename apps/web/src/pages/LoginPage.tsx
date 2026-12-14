import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ErrorMessage } from '../components/ErrorMessage';

const DEMO_ACCOUNTS = [
  ['Dispatcher', 'dispatcher@dispatchhub.dev'],
  ['Driver', 'driver1@dispatchhub.dev'],
  ['Admin', 'admin@dispatchhub.dev'],
] as const;

export function LoginPage({ showDemoAccounts = import.meta.env.VITE_SHOW_DEMO === 'true' }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login">
      <div className="login__card">
        <h1>Dispatch Hub</h1>
        <p className="muted">Sign in to manage today&apos;s deliveries.</p>
        <form onSubmit={onSubmit} className="form">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <ErrorMessage error={error} />
          <button type="submit" className="btn btn--primary btn--block" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        {showDemoAccounts && (
          <div className="demo">
            <p>
              Demo accounts (password <code>DispatchDemo2026</code>):
            </p>
            <div className="demo__buttons">
              {DEMO_ACCOUNTS.map(([label, demoEmail]) => (
                <button
                  key={demoEmail}
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => {
                    setEmail(demoEmail);
                    setPassword('DispatchDemo2026');
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
