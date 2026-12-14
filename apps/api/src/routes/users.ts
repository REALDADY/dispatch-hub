import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RouteDeps } from '../app.js';
import { hashPassword } from '../auth/passwords.js';
import { ROLES } from '../domain/roles.js';
import { conflict } from '../lib/errors.js';
import { errorSchema } from './schemas.js';

const staffUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  active: z.boolean(),
});

type UserRow = z.infer<typeof staffUserSchema>;

export const userRoutes: FastifyPluginAsyncZod<RouteDeps> = async (app, { db, guards }) => {
  app.get(
    '/',
    {
      preHandler: guards.requireRole('admin', 'dispatcher'),
      schema: {
        tags: ['users'],
        summary: 'List users (e.g. ?role=driver to pick a driver)',
        querystring: z.object({ role: z.enum(ROLES).optional() }),
        response: { 200: z.object({ data: z.array(staffUserSchema) }), 403: errorSchema },
      },
    },
    async (request) => {
      const { rows } = await db.query<UserRow>(
        `SELECT id, email, name, role, active FROM users
          WHERE $1::text IS NULL OR role = $1
          ORDER BY name`,
        [request.query.role ?? null],
      );
      return { data: rows };
    },
  );

  app.post(
    '/',
    {
      preHandler: guards.requireRole('admin'),
      schema: {
        tags: ['users'],
        summary: 'Create a user (admin only)',
        body: z.object({
          email: z.string().trim().email().max(254),
          name: z.string().trim().min(2).max(120),
          role: z.enum(ROLES),
          password: z.string().min(10, 'Password must be at least 10 characters').max(200),
        }),
        response: { 201: staffUserSchema, 400: errorSchema, 403: errorSchema, 409: errorSchema },
      },
    },
    async (request, reply) => {
      const { email, name, role, password } = request.body;
      try {
        const { rows } = await db.query<UserRow>(
          `INSERT INTO users (email, name, role, password_hash)
           VALUES ($1, $2, $3, $4)
           RETURNING id, email, name, role, active`,
          [email, name, role, await hashPassword(password)],
        );
        return reply.status(201).send(rows[0]!);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw conflict('A user with this email already exists');
        }
        throw error;
      }
    },
  );
};
