import { createHash, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { AuthUser, Role } from '../domain/roles.js';
import { ROLES } from '../domain/roles.js';

const ISSUER = 'dispatch-hub';
const AUDIENCE = 'dispatch-hub-api';

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signAccessToken(user: AuthUser, secret: string, ttlSeconds: number) {
  return new SignJWT({ email: user.email, name: user.name, role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(key(secret));
}

/** Returns the user encoded in a valid access token, or null for any invalid/expired token. */
export async function verifyAccessToken(token: string, secret: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
    });
    const role = payload.role as Role;
    if (!payload.sub || !ROLES.includes(role)) return null;
    return {
      id: payload.sub,
      email: String(payload.email),
      name: String(payload.name),
      role,
    };
  } catch {
    return null;
  }
}

/** Opaque, high-entropy refresh token. Only its hash is ever stored. */
export const generateRefreshToken = () => randomBytes(32).toString('base64url');

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
