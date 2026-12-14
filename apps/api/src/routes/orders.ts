import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RouteDeps } from '../app.js';
import { currentUser } from '../auth/guards.js';
import type { Db, DbClient } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import type { OrderStatus } from '../domain/order-status.js';
import {
  allowedTransitions,
  canAssign,
  checkTransition,
  ORDER_STATUSES,
} from '../domain/order-status.js';
import type { AuthUser } from '../domain/roles.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import {
  errorSchema,
  idParams,
  isoDate,
  paginate,
  paginationQuery,
  paginationSchema,
} from './schemas.js';

const orderSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  status: z.enum(ORDER_STATUSES),
  product: z.string(),
  quantity: z.number().int(),
  deliveryDate: z.string(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  customer: z.object({
    id: z.string().uuid(),
    name: z.string(),
    phone: z.string(),
    area: z.string(),
    address: z.string(),
  }),
  driver: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
});

const orderEventSchema = z.object({
  id: z.number().int(),
  type: z.enum(['created', 'assigned', 'status_changed']),
  fromStatus: z.enum(ORDER_STATUSES).nullable(),
  toStatus: z.enum(ORDER_STATUSES).nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  actor: z.object({ id: z.string().uuid(), name: z.string() }),
});

const orderDetailSchema = orderSchema.extend({
  events: z.array(orderEventSchema),
  allowedTransitions: z.array(z.enum(ORDER_STATUSES)),
  canAssign: z.boolean(),
});

type OrderRow = {
  id: string;
  reference: string;
  status: OrderStatus;
  product: string;
  quantity: number;
  delivery_date: string;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_area: string;
  customer_address: string;
  driver_id: string | null;
  driver_name: string | null;
};

const ORDER_SELECT = `
  SELECT o.id, o.reference, o.status, o.product, o.quantity, o.delivery_date, o.notes,
         o.created_at, o.updated_at,
         c.id AS customer_id, c.name AS customer_name, c.phone AS customer_phone,
         c.area AS customer_area, c.address AS customer_address,
         d.id AS driver_id, d.name AS driver_name
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    LEFT JOIN users d ON d.id = o.driver_id`;

const toOrder = (row: OrderRow) => ({
  id: row.id,
  reference: row.reference,
  status: row.status,
  product: row.product,
  quantity: row.quantity,
  deliveryDate: row.delivery_date,
  notes: row.notes,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  customer: {
    id: row.customer_id,
    name: row.customer_name,
    phone: row.customer_phone,
    area: row.customer_area,
    address: row.customer_address,
  },
  driver: row.driver_id ? { id: row.driver_id, name: row.driver_name ?? '' } : null,
});

/** Drivers only ever see their own orders; an order of someone else is reported as missing. */
async function loadOrderDetail(db: Db, id: string, user: AuthUser) {
  const { rows } = await db.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = $1`, [id]);
  const row = rows[0];
  if (!row || (user.role === 'driver' && row.driver_id !== user.id)) throw notFound('Order');

  const events = await db.query<{
    id: string;
    type: 'created' | 'assigned' | 'status_changed';
    from_status: OrderStatus | null;
    to_status: OrderStatus | null;
    note: string | null;
    created_at: Date;
    actor_id: string;
    actor_name: string;
  }>(
    `SELECT e.id, e.type, e.from_status, e.to_status, e.note, e.created_at,
            u.id AS actor_id, u.name AS actor_name
       FROM order_events e JOIN users u ON u.id = e.actor_id
      WHERE e.order_id = $1
      ORDER BY e.created_at, e.id`,
    [id],
  );
  const state = { status: row.status, driverId: row.driver_id };
  return {
    ...toOrder(row),
    events: events.rows.map((e) => ({
      id: Number(e.id),
      type: e.type,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      note: e.note,
      createdAt: e.created_at.toISOString(),
      actor: { id: e.actor_id, name: e.actor_name },
    })),
    allowedTransitions: allowedTransitions(state, user),
    canAssign: canAssign(state, user),
  };
}

async function lockOrder(client: DbClient, id: string, user: AuthUser) {
  const { rows } = await client.query<{ status: OrderStatus; driver_id: string | null }>(
    'SELECT status, driver_id FROM orders WHERE id = $1 FOR UPDATE',
    [id],
  );
  const row = rows[0];
  if (!row || (user.role === 'driver' && row.driver_id !== user.id)) throw notFound('Order');
  return { status: row.status, driverId: row.driver_id };
}

async function requireActiveDriver(client: DbClient, driverId: string) {
  const { rows } = await client.query<{ name: string }>(
    `SELECT name FROM users WHERE id = $1 AND role = 'driver' AND active`,
    [driverId],
  );
  if (!rows[0]) throw badRequest('driverId must reference an active driver');
  return rows[0].name;
}

function recordEvent(
  client: DbClient,
  event: {
    orderId: string;
    actorId: string;
    type: 'created' | 'assigned' | 'status_changed';
    from?: OrderStatus | null;
    to?: OrderStatus | null;
    note?: string | null;
  },
) {
  return client.query(
    `INSERT INTO order_events (order_id, actor_id, type, from_status, to_status, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      event.orderId,
      event.actorId,
      event.type,
      event.from ?? null,
      event.to ?? null,
      event.note ?? null,
    ],
  );
}

const listQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  driverId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  ...paginationQuery,
});

const createBody = z.object({
  customerId: z.string().uuid(),
  product: z.string().trim().min(2).max(80),
  quantity: z.number().int().min(1).max(500),
  deliveryDate: isoDate,
  notes: z.string().trim().max(500).optional(),
  driverId: z.string().uuid().optional(),
});

export const orderRoutes: FastifyPluginAsyncZod<RouteDeps> = async (app, { db, guards }) => {
  const staffOnly = guards.requireRole('admin', 'dispatcher');

  app.get(
    '/',
    {
      preHandler: guards.authenticate,
      schema: {
        tags: ['orders'],
        summary: 'List orders with filters and pagination (drivers see only their own)',
        querystring: listQuery,
        response: {
          200: z.object({ data: z.array(orderSchema), pagination: paginationSchema }),
          400: errorSchema,
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { status, customerId, q, from, to, page, pageSize } = request.query;
      const driverId = user.role === 'driver' ? user.id : request.query.driverId;

      const where: string[] = [];
      const params: unknown[] = [];
      const add = (clause: (placeholder: string) => string, value: unknown) => {
        params.push(value);
        where.push(clause(`$${params.length}`));
      };
      if (status) add((p) => `o.status = ${p}`, status);
      if (driverId) add((p) => `o.driver_id = ${p}`, driverId);
      if (customerId) add((p) => `o.customer_id = ${p}`, customerId);
      if (from) add((p) => `o.delivery_date >= ${p}`, from);
      if (to) add((p) => `o.delivery_date <= ${p}`, to);
      if (q)
        add((p) => `(o.reference ILIKE ${p} OR c.name ILIKE ${p} OR c.area ILIKE ${p})`, `%${q}%`);

      params.push(pageSize, (page - 1) * pageSize);
      const { rows } = await db.query<OrderRow & { total: string }>(
        `${ORDER_SELECT.replace('SELECT', 'SELECT count(*) OVER () AS total,')}
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY o.delivery_date DESC, o.created_at DESC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      const total = rows[0] ? Number(rows[0].total) : 0;
      return { data: rows.map(toOrder), pagination: paginate(page, pageSize, total) };
    },
  );

  app.get(
    '/:id',
    {
      preHandler: guards.authenticate,
      schema: {
        tags: ['orders'],
        summary: 'Order detail with its event history and the actions available to you',
        params: idParams,
        response: { 200: orderDetailSchema, 404: errorSchema },
      },
    },
    async (request) => loadOrderDetail(db, request.params.id, currentUser(request)),
  );

  app.post(
    '/',
    {
      preHandler: staffOnly,
      schema: {
        tags: ['orders'],
        summary: 'Create an order, optionally assigning a driver straight away',
        body: createBody,
        response: { 201: orderDetailSchema, 400: errorSchema, 403: errorSchema },
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      const body = request.body;
      const id = await withTransaction(db, async (client) => {
        const customer = await client.query('SELECT 1 FROM customers WHERE id = $1', [
          body.customerId,
        ]);
        if (!customer.rowCount) throw badRequest('customerId must reference an existing customer');
        const driverName = body.driverId ? await requireActiveDriver(client, body.driverId) : null;
        const status: OrderStatus = body.driverId ? 'assigned' : 'pending';
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO orders (customer_id, driver_id, status, product, quantity, delivery_date, notes, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [
            body.customerId,
            body.driverId ?? null,
            status,
            body.product,
            body.quantity,
            body.deliveryDate,
            body.notes ?? null,
            user.id,
          ],
        );
        const orderId = rows[0]!.id;
        await recordEvent(client, { orderId, actorId: user.id, type: 'created', to: 'pending' });
        if (driverName) {
          await recordEvent(client, {
            orderId,
            actorId: user.id,
            type: 'assigned',
            from: 'pending',
            to: 'assigned',
            note: `Assigned to ${driverName}`,
          });
        }
        return orderId;
      });
      return reply.status(201).send(await loadOrderDetail(db, id, user));
    },
  );

  app.post(
    '/:id/assign',
    {
      preHandler: staffOnly,
      schema: {
        tags: ['orders'],
        summary: 'Assign or reassign a driver (pending or assigned orders only)',
        params: idParams,
        body: z.object({ driverId: z.string().uuid() }),
        response: {
          200: orderDetailSchema,
          400: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { id } = request.params;
      const { driverId } = request.body;
      await withTransaction(db, async (client) => {
        const order = await lockOrder(client, id, user);
        if (!canAssign(order, user)) {
          throw new AppError(
            409,
            'INVALID_TRANSITION',
            `A driver cannot be assigned to an order that is ${order.status}`,
          );
        }
        if (order.driverId === driverId) {
          throw new AppError(409, 'CONFLICT', 'The order is already assigned to this driver');
        }
        const driverName = await requireActiveDriver(client, driverId);
        await client.query(
          `UPDATE orders SET driver_id = $2, status = 'assigned', updated_at = now() WHERE id = $1`,
          [id, driverId],
        );
        await recordEvent(client, {
          orderId: id,
          actorId: user.id,
          type: 'assigned',
          from: order.status,
          to: 'assigned',
          note: `${order.driverId ? 'Reassigned' : 'Assigned'} to ${driverName}`,
        });
      });
      return loadOrderDetail(db, id, user);
    },
  );

  app.post(
    '/:id/status',
    {
      preHandler: guards.authenticate,
      schema: {
        tags: ['orders'],
        summary: 'Move an order to its next status (rules depend on role)',
        params: idParams,
        body: z.object({
          status: z.enum(ORDER_STATUSES),
          note: z.string().trim().max(500).optional(),
        }),
        response: {
          200: orderDetailSchema,
          400: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { id } = request.params;
      const { status, note } = request.body;
      await withTransaction(db, async (client) => {
        const order = await lockOrder(client, id, user);
        const check = checkTransition(order, status, user, note);
        if (!check.ok) {
          if (check.reason === 'forbidden') throw forbidden();
          if (check.reason === 'note_required') {
            throw badRequest(`A note is required when moving an order to ${status}`);
          }
          throw new AppError(
            409,
            'INVALID_TRANSITION',
            `An order cannot move from ${order.status} to ${status}`,
          );
        }
        await client.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [
          id,
          status,
        ]);
        await recordEvent(client, {
          orderId: id,
          actorId: user.id,
          type: 'status_changed',
          from: order.status,
          to: status,
          note: note || null,
        });
      });
      return loadOrderDetail(db, id, user);
    },
  );
};
