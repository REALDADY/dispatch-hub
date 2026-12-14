import { randomUUID } from 'node:crypto';
import type { Db, DbClient } from '../db/pool.js';
import { withTransaction } from '../db/pool.js';
import type { AuthUser } from '../domain/roles.js';
import { generateRefreshToken, hashToken } from './tokens.js';

type Queryable = Db | DbClient;

export type RotationResult =
  | { kind: 'rotated'; user: AuthUser; refreshToken: string }
  | { kind: 'invalid' }
  | { kind: 'reused' };

export async function issueRefreshToken(
  db: Queryable,
  userId: string,
  ttlDays: number,
  familyId: string = randomUUID(),
): Promise<{ id: string; token: string }> {
  const token = generateRefreshToken();
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))
     RETURNING id`,
    [userId, familyId, hashToken(token), ttlDays],
  );
  return { id: rows[0]!.id, token };
}

/**
 * Exchange a refresh token for a new one (rotation). Presenting a token that was
 * already rotated means it leaked: the whole token family is revoked.
 */
export async function rotateRefreshToken(
  db: Db,
  presented: string,
  ttlDays: number,
): Promise<RotationResult> {
  const result = await withTransaction(db, async (client): Promise<RotationResult> => {
    const { rows } = await client.query<{
      id: string;
      family_id: string;
      revoked_at: Date | null;
      expired: boolean;
      user_id: string;
      email: string;
      name: string;
      role: AuthUser['role'];
      active: boolean;
    }>(
      `SELECT t.id, t.family_id, t.revoked_at, t.expires_at <= now() AS expired,
              u.id AS user_id, u.email, u.name, u.role, u.active
         FROM refresh_tokens t
         JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = $1
          FOR UPDATE OF t`,
      [hashToken(presented)],
    );
    const row = rows[0];
    if (!row) return { kind: 'invalid' };
    if (row.revoked_at) {
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL',
        [row.family_id],
      );
      return { kind: 'reused' };
    }
    if (row.expired || !row.active) return { kind: 'invalid' };

    const next = await issueRefreshToken(client, row.user_id, ttlDays, row.family_id);
    await client.query(
      'UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1',
      [row.id, next.id],
    );
    return {
      kind: 'rotated',
      user: { id: row.user_id, email: row.email, name: row.name, role: row.role },
      refreshToken: next.token,
    };
  });
  return result;
}

/** Revoke every token in the presented token's family (logout). */
export async function revokeRefreshFamily(db: Db, presented: string): Promise<void> {
  await db.query(
    `UPDATE refresh_tokens SET revoked_at = now()
      WHERE revoked_at IS NULL
        AND family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)`,
    [hashToken(presented)],
  );
}
