import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUser, Role } from '../domain/roles.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { verifyAccessToken } from './tokens.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export type Guards = ReturnType<typeof createGuards>;

export function createGuards(jwtSecret: string) {
  async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const user = token ? await verifyAccessToken(token, jwtSecret) : null;
    if (!user) throw unauthorized();
    request.user = user;
  }

  /** preHandler hooks: authenticate, then allow only the listed roles. */
  function requireRole(...roles: Role[]) {
    return [
      authenticate,
      async (request: FastifyRequest) => {
        if (!request.user || !roles.includes(request.user.role)) throw forbidden();
      },
    ];
  }

  return { authenticate, requireRole };
}

/** The authenticated user; only call from routes protected by a guard. */
export function currentUser(request: FastifyRequest): AuthUser {
  if (!request.user) throw unauthorized();
  return request.user;
}
