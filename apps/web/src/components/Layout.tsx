import { NavLink, Outlet } from 'react-router-dom';
import { useAuth, useUser } from '../auth/AuthContext';
import { ROLE_LABELS } from '../format';

export function Layout() {
  const user = useUser();
  const { logout } = useAuth();
  const staff = user.role !== 'driver';
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar__inner">
          <span className="brand">
            <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
              <rect width="32" height="32" rx="7" fill="currentColor" />
              <path
                d="M16 6c-4 5.5-7 9.3-7 12.6a7 7 0 0 0 14 0C23 15.3 20 11.5 16 6z"
                fill="#fff"
              />
            </svg>
            Dispatch Hub
          </span>
          <nav aria-label="Main" className="nav">
            <NavLink to="/" end>
              Dashboard
            </NavLink>
            <NavLink to="/orders">{staff ? 'Orders' : 'My deliveries'}</NavLink>
            {staff && <NavLink to="/customers">Customers</NavLink>}
          </nav>
          <div className="topbar__user">
            <span>
              {user.name} <span className="muted">· {ROLE_LABELS[user.role]}</span>
            </span>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => logout()}>
              Log out
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="content">
        <Outlet />
      </main>
    </div>
  );
}
