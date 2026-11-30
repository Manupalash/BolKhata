/** Staff PIN login with hashed PINs, server-side sessions and a lockout against guessing. */
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { Staff } from '../../../shared/types';
import type { Db } from '../db/client';
import { sessions, staff } from '../db/schema';

const SESSION_MS = 30 * 24 * 3600_000;
const MAX_FAILS = 5;
const LOCK_MS = 60_000;

export const hashPin = (pin: string) => bcrypt.hashSync(pin, 10);
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function toStaff(row: typeof staff.$inferSelect): Staff {
  return { id: row.id, name: row.name, role: row.role, active: row.active };
}

export function createAuth(db: Db) {
  const failures = new Map<number, { count: number; until: number }>();

  return {
    login(staffId: number, pin: string): { token: string; staff: Staff } | { error: string; locked: boolean } {
      const now = Date.now();
      const record = failures.get(staffId);
      if (record && record.until > now) {
        return { error: `Too many wrong PINs. Wait ${Math.ceil((record.until - now) / 1000)} seconds.`, locked: true };
      }
      const row = db.select().from(staff).where(and(eq(staff.id, staffId), eq(staff.active, true))).get();
      if (!row || !bcrypt.compareSync(pin, row.pin_hash)) {
        const count = (record?.count ?? 0) + 1;
        failures.set(staffId, count >= MAX_FAILS ? { count: 0, until: now + LOCK_MS } : { count, until: 0 });
        return { error: 'Wrong PIN', locked: false };
      }
      failures.delete(staffId);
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
