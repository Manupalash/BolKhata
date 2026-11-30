/** Staff pick their name to sign in; the server-side session records who made each entry. */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { Staff } from '../../../shared/types';
import type { Db } from '../db/client';
import { sessions, staff } from '../db/schema';

const SESSION_MS = 30 * 24 * 3600_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function toStaff(row: typeof staff.$inferSelect): Staff {
  return { id: row.id, name: row.name, role: row.role, active: row.active };
}

export function createAuth(db: Db) {
  return {
    login(staffId: number): { token: string; staff: Staff } | null {
      const now = Date.now();
      const row = db.select().from(staff).where(and(eq(staff.id, staffId), eq(staff.active, true))).get();
      if (!row) return null;
      const token = randomBytes(32).toString('base64url');
      db.delete(sessions).where(lt(sessions.expires_at, now)).run();
      db.insert(sessions).values({ token_hash: hashToken(token), staff_id: row.id, expires_at: now + SESSION_MS }).run();
      return { token, staff: toStaff(row) };
    },
    verify(token: string): Staff | null {
      const found = db.select({ staff }).from(sessions)
        .innerJoin(staff, eq(sessions.staff_id, staff.id))
        .where(and(eq(sessions.token_hash, hashToken(token)), gt(sessions.expires_at, Date.now()), eq(staff.active, true)))
        .get();
      return found ? toStaff(found.staff) : null;
    },
    logout(token: string): void {
      db.delete(sessions).where(eq(sessions.token_hash, hashToken(token))).run();
    },
    revokeAll(staffId: number): void {
      db.delete(sessions).where(eq(sessions.staff_id, staffId)).run();
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
