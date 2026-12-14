export type Role = 'admin' | 'dispatcher' | 'driver';
export type OrderStatus = 'pending' | 'assigned' | 'out_for_delivery' | 'delivered' | 'cancelled';

export const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'assigned',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

export type User = { id: string; email: string; name: string; role: Role };
export type StaffUser = User & { active: boolean };

export type Session = { accessToken: string; expiresIn: number; user: User };

export type Pagination = { page: number; pageSize: number; total: number; totalPages: number };
export type Page<T> = { data: T[]; pagination: Pagination };

export type Customer = {
  id: string;
  name: string;
  phone: string;
  area: string;
  address: string;
  notes: string | null;
  createdAt: string;
};

export type Order = {
  id: string;
  reference: string;
  status: OrderStatus;
  product: string;
  quantity: number;
  deliveryDate: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  customer: Pick<Customer, 'id' | 'name' | 'phone' | 'area' | 'address'>;
  driver: { id: string; name: string } | null;
};

export type OrderEvent = {
  id: number;
  type: 'created' | 'assigned' | 'status_changed';
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus | null;
  note: string | null;
  createdAt: string;
  actor: { id: string; name: string };
};

export type OrderDetail = Order & {
  events: OrderEvent[];
  allowedTransitions: OrderStatus[];
  canAssign: boolean;
};

export type Dashboard = {
  byStatus: Record<OrderStatus, number>;
  today: { total: number; delivered: number };
  drivers: { id: string; name: string; openOrders: number }[];
};
