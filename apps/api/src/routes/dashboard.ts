import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RouteDeps } from '../app.js';
import { currentUser } from '../auth/guards.js';
import type { OrderStatus } from '../domain/order-status.js';
import { ORDER_STATUSES } from '../domain/order-status.js';

const dashboardSchema = z.object({
  byStatus: z.record(z.enum(ORDER_STATUSES), z.number().int()),
  today: z.object({ total: z.number().int(), delivered: z.number().int() }),
  drivers: z.array(
    z.object({ id: z.string().uuid(), name: z.string(), openOrders: z.number().int() }),
  ),
});

export const dashboardRoutes: FastifyPluginAsyncZod<RouteDeps> = async (app, { db, guards }) => {
  app.get(
    '/',
    {
      preHandler: guards.authenticate,
      schema: {
        tags: ['dashboard'],
        summary: 'Order counts and driver workload (drivers see their own numbers)',
        response: { 200: dashboardSchema },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const scope = user.role === 'driver' ? user.id : null;

      const [counts, today, drivers] = await Promise.all([
        db.query<{ status: OrderStatus; count: string }>(
          `SELECT status, count(*) FROM orders
            WHERE $1::uuid IS NULL OR driver_id = $1
            GROUP BY status`,
          [scope],
        ),
        db.query<{ total: string; delivered: string }>(
          `SELECT count(*) AS total, count(*) FILTER (WHERE status = 'delivered') AS delivered
             FROM orders
            WHERE delivery_date = CURRENT_DATE AND status <> 'cancelled'
              AND ($1::uuid IS NULL OR driver_id = $1)`,
          [scope],
        ),
        scope
          ? Promise.resolve({ rows: [] })
          : db.query<{ id: string; name: string; open_orders: string }>(
              `SELECT u.id, u.name,
                      count(o.id) FILTER (WHERE o.status IN ('assigned', 'out_for_delivery')) AS open_orders
                 FROM users u
                 LEFT JOIN orders o ON o.driver_id = u.id
                WHERE u.role = 'driver' AND u.active
                GROUP BY u.id
                ORDER BY u.name`,
            ),
      ]);

      const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<
        OrderStatus,
        number
      >;
      for (const row of counts.rows) byStatus[row.status] = Number(row.count);

      return {
        byStatus,
        today: {
          total: Number(today.rows[0]?.total ?? 0),
          delivered: Number(today.rows[0]?.delivered ?? 0),
        },
        drivers: (drivers.rows as { id: string; name: string; open_orders: string }[]).map((d) => ({
          id: d.id,
          name: d.name,
          openOrders: Number(d.open_orders),
        })),
      };
    },
  );
};
