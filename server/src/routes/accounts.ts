/** Login, staff management and shop settings. */
import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { shop, staff } from '../db/schema';
import { hashPin, toStaff } from '../services/auth';
import { getShop } from '../services/catalog';
import { LedgerError } from '../services/ledger';
import { body, idParam, langSchema, requireOwner, text, type AppEnv, type Deps } from './common';

const pin = z.string().regex(/^\d{4}$/, 'PIN must be 4 digits');

export function accountRoutes({ db, auth }: Deps) {
  const r = new Hono<AppEnv>();

  // Public: only what the login tiles need.
  r.get('/auth/staff', (c) =>
    c.json({
      shop: getShop(db).name,
      staff: db.select().from(staff).where(eq(staff.active, true)).all().map(toStaff),
    }),
  );

  r.post('/auth/login', async (c) => {
    const input = await body(c, z.object({ staff_id: z.number().int(), pin }));
    const result = auth.login(input.staff_id, input.pin);
    if ('error' in result) return c.json({ error: result.error, code: 'LOGIN_FAILED' }, result.locked ? 429 : 401);
    return c.json(result);
  });

  r.post('/auth/logout', (c) => {
    auth.logout(c.get('token'));
    return c.json({ ok: true });
  });

  r.get('/auth/me', (c) => c.json({ staff: c.get('staff'), shop: getShop(db) }));

  r.get('/shop', (c) => c.json(getShop(db)));

  r.patch('/shop', async (c) => {
    requireOwner(c);
    const input = await body(c, z.object({ name: text(), owner_name: text(), default_lang: langSchema }).partial());
    if (Object.keys(input).length) db.update(shop).set(input).where(eq(shop.id, 1)).run();
    return c.json(getShop(db));
  });

  r.get('/staff', (c) => {
    // Staff need the list for filters, but only of themselves.
    const me = c.get('staff');
    return c.json(me.role === 'owner' ? db.select().from(staff).all().map(toStaff) : [me]);
  });

  r.post('/staff', async (c) => {
    requireOwner(c);
    const input = await body(c, z.object({ name: text(40), pin, role: z.enum(['owner', 'staff']) }));
    const row = db.insert(staff).values({ name: input.name, role: input.role, pin_hash: hashPin(input.pin) }).returning().get();
    return c.json(toStaff(row), 201);
  });

  // "Remove" deactivates: past entries must keep pointing at the person who made them.
  r.patch('/staff/:id', async (c) => {
    requireOwner(c);
    const id = idParam(c);
    const input = await body(c, z.object({ name: text(40), pin, active: z.boolean() }).partial());
    const target = db.select().from(staff).where(eq(staff.id, id)).get();
    if (!target) throw new LedgerError('NOT_FOUND', 'Staff member not found', 404);
    if (input.active === false) {
      if (id === c.get('staff').id) throw new LedgerError('BAD_REQUEST', 'You cannot remove yourself');
      const otherOwner = db.select().from(staff)
        .where(and(eq(staff.role, 'owner'), eq(staff.active, true), ne(staff.id, id))).get();
      if (target.role === 'owner' && !otherOwner) throw new LedgerError('BAD_REQUEST', 'The shop needs an owner');
    }
    const row = db.update(staff)
      .set({
        name: input.name ?? target.name,
        active: input.active ?? target.active,
        pin_hash: input.pin ? hashPin(input.pin) : target.pin_hash,
      })
      .where(eq(staff.id, id))
      .returning()
      .get();
    if (input.pin || input.active === false) auth.revokeAll(id);
    return c.json(toStaff(row));
  });

  return r;
}
