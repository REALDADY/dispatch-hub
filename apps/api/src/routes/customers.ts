import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RouteDeps } from '../app.js';
import { notFound } from '../lib/errors.js';
import { errorSchema, idParams, paginate, paginationQuery, paginationSchema } from './schemas.js';

export const customerSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  phone: z.string(),
  area: z.string(),
  address: z.string(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});

type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  area: string;
  address: string;
  notes: string | null;
  created_at: Date;
};

const toCustomer = (row: CustomerRow) => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  area: row.area,
  address: row.address,
  notes: row.notes,
  createdAt: row.created_at.toISOString(),
});

const customerInput = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/, 'Expected a phone number'),
  area: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(300),
  notes: z.string().trim().max(500).optional(),
});

export const customerRoutes: FastifyPluginAsyncZod<RouteDeps> = async (app, { db, guards }) => {
  const staffOnly = guards.requireRole('admin', 'dispatcher');

  app.get(
    '/',
    {
      preHandler: staffOnly,
      schema: {
        tags: ['customers'],
        summary: 'List customers',
        querystring: z.object({ q: z.string().trim().max(100).optional(), ...paginationQuery }),
        response: {
          200: z.object({ data: z.array(customerSchema), pagination: paginationSchema }),
          403: errorSchema,
        },
      },
    },
    async (request) => {
      const { q, page, pageSize } = request.query;
      const search = q ? `%${q}%` : null;
      const { rows } = await db.query<CustomerRow & { total: string }>(
        `SELECT *, count(*) OVER () AS total FROM customers
          WHERE $1::text IS NULL OR name ILIKE $1 OR phone ILIKE $1 OR area ILIKE $1
          ORDER BY name
          LIMIT $2 OFFSET $3`,
        [search, pageSize, (page - 1) * pageSize],
      );
      const total = rows[0] ? Number(rows[0].total) : 0;
      return { data: rows.map(toCustomer), pagination: paginate(page, pageSize, total) };
    },
  );

  app.get(
    '/:id',
    {
      preHandler: staffOnly,
      schema: {
        tags: ['customers'],
        summary: 'Get a customer',
        params: idParams,
        response: { 200: customerSchema, 404: errorSchema },
      },
    },
    async (request) => {
      const { rows } = await db.query<CustomerRow>('SELECT * FROM customers WHERE id = $1', [
        request.params.id,
      ]);
      if (!rows[0]) throw notFound('Customer');
      return toCustomer(rows[0]);
    },
  );

  app.post(
    '/',
    {
      preHandler: staffOnly,
      schema: {
        tags: ['customers'],
        summary: 'Create a customer',
        body: customerInput,
        response: { 201: customerSchema, 400: errorSchema, 403: errorSchema },
      },
    },
    async (request, reply) => {
      const { name, phone, area, address, notes } = request.body;
      const { rows } = await db.query<CustomerRow>(
        `INSERT INTO customers (name, phone, area, address, notes)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [name, phone, area, address, notes ?? null],
      );
      return reply.status(201).send(toCustomer(rows[0]!));
    },
  );
};
