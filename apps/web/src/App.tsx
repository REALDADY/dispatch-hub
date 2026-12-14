import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import type { Role } from './api/types';
import { useAuth } from './auth/AuthContext';
import { Layout } from './components/Layout';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { NewOrderPage } from './pages/NewOrderPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { OrdersPage } from './pages/OrdersPage';

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const auth = useAuth();
  if (auth.status !== 'authenticated' || !roles.includes(auth.user.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

export function App() {
  const auth = useAuth();
  if (auth.status === 'loading') {
    return (
      <p className="boot" role="status">
        Loading…
      </p>
    );
  }
  if (auth.status === 'anonymous') return <LoginPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route
          path="orders/new"
          element={
            <RequireRole roles={['admin', 'dispatcher']}>
              <NewOrderPage />
            </RequireRole>
          }
        />
        <Route path="orders/:id" element={<OrderDetailPage />} />
        <Route
          path="customers"
          element={
            <RequireRole roles={['admin', 'dispatcher']}>
              <CustomersPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
