import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RouteDeps } from '../app.js';
import { currentUser } from '../auth/guards.js';
import { verifyPassword } from '../auth/passwords.js';
import { issueRefreshToken, revokeRefreshFamily, rotateRefreshToken } from '../auth/sessions.js';
import { signAccessToken } from '../auth/tokens.js';
import type { AuthUser } from '../domain/roles.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { errorSchema, userSchema } from './schemas.js';

export const REFRESH_COOKIE = 'dh_refresh';
const COOKIE_PATH = '/api/auth';

const sessionSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: userSchema,
});

export const authRoutes: FastifyPluginAsyncZod<RouteDeps> = async (app, { config, db, guards }) => {
  function setRefreshCookie(reply: FastifyReply, token: string) {
    reply.setCookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: config.cookieSameSite,
      path: COOKIE_PATH,
      maxAge: config.refreshTokenTtlDays * 24 * 60 * 60,
    });
  }

  function clearRefreshCookie(reply: FastifyReply) {
    reply.clearCookie(REFRESH_COOKIE, {
      path: COOKIE_PATH,
      secure: config.cookieSecure,
      sameSite: config.cookieSameSite,
    });
  }

  async function session(user: AuthUser) {
    return {
      accessToken: await signAccessToken(user, config.jwtSecret, config.accessTokenTtlSeconds),
      expiresIn: config.accessTokenTtlSeconds,
      user,
    };
  }

  app.post(
    '/login',
    {
      config: {
        rateLimit: {
          max: config.loginRateLimitMax,
          timeWindow: '1 minute',
          // Run after body parsing so the key can include the submitted email.
          hook: 'preHandler',
          // Limit per client IP *and* account, so one attacker cannot lock out everybody.
          keyGenerator: (request) => {
            const email = (request.body as { email?: unknown } | undefined)?.email;
            return `${request.ip}:${typeof email === 'string' ? email.toLowerCase() : ''}`;
          },
        },
      },
      schema: {
        tags: ['auth'],
        summary: 'Log in with email and password',
        security: [],
        body: z.object({
          email: z.string().email().max(254),
          password: z.string().min(1).max(200),
        }),
        response: { 200: sessionSchema, 401: errorSchema, 429: errorSchema },
      },
    },
    async (request, reply) => {
      const { email, password } = request.body;
      const { rows } = await db.query<AuthUser & { password_hash: string; active: boolean }>(
        'SELECT id, email, name, role, password_hash, active FROM users WHERE lower(email) = lower($1)',
        [email],
      );
      const row = rows[0];
      const valid = await verifyPassword(password, row?.password_hash);
      if (!row || !valid || !row.active) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
      }
      const user: AuthUser = { id: row.id, email: row.email, name: row.name, role: row.role };
      const refresh = await issueRefreshToken(db, user.id, config.refreshTokenTtlDays);
      setRefreshCookie(reply, refresh.token);
      return session(user);
    },
  );

  app.post(
    '/refresh',
    {
      schema: {
        tags: ['auth'],
        summary: 'Rotate the refresh-token cookie and get a new access token',
        security: [],
        response: { 200: sessionSchema, 401: errorSchema },
      },
    },
    async (request, reply) => {
      const presented = request.cookies[REFRESH_COOKIE];
      if (!presented) throw unauthorized('No refresh token');
      const result = await rotateRefreshToken(db, presented, config.refreshTokenTtlDays);
      if (result.kind !== 'rotated') {
        clearRefreshCookie(reply);
        if (result.kind === 'reused') {
          request.log.warn('refresh token reuse detected; session family revoked');
          throw new AppError(401, 'TOKEN_REUSED', 'Session expired. Please log in again.');
        }
        throw unauthorized('Session expired. Please log in again.');
      }
      setRefreshCookie(reply, result.refreshToken);
      return session(result.user);
    },
  );

  app.post(
    '/logout',
    {
      schema: {
        tags: ['auth'],
        summary: 'Revoke the current session',
        security: [],
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const presented = request.cookies[REFRESH_COOKIE];
      if (presented) await revokeRefreshFamily(db, presented);
      clearRefreshCookie(reply);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/me',
    {
      preHandler: guards.authenticate,
      schema: {
        tags: ['auth'],
        summary: 'The authenticated user',
        response: { 200: userSchema, 401: errorSchema },
      },
    },
    async (request) => currentUser(request),
  );
};
