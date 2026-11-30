/** Customers, products, nicknames and the customer ledger. */
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Ledger } from '../../../shared/types';
import { customers } from '../db/schema';
import { getShop, listCustomers, listProducts } from '../services/catalog';
import { addAlias, LedgerError, listEntries } from '../services/ledger';
import { statementMessage } from '../services/whatsapp';
import { body, idParam, langSchema, phoneSchema, text, type AppEnv, type Deps } from './common';

export function catalogRoutes({ db }: Deps) {
  const r = new Hono<AppEnv>();
  const findCustomer = (id: number) => {
    const found = listCustomers(db).find((x) => x.id === id);
    if (!found) throw new LedgerError('CUSTOMER_NOT_FOUND', 'Customer not found', 404);
    return found;
  };

  r.get('/customers', (c) => c.json(listCustomers(db)));
  r.get('/products', (c) => c.json(listProducts(db)));

  r.get('/customers/:id', (c) => {
    const customer = findCustomer(idParam(c));
    const entries = listEntries(db, { customerId: customer.id, oldestFirst: true, limit: 5000 }, c.get('staff'));
    let running = 0;
    const withBalance = entries.map((e) => ({ ...e, running_balance_paise: (running += e.balance_effect_paise) }));
    const response: Ledger = {
      customer,
      entries: withBalance.reverse(),
      statement: statementMessage(entries, customer, getShop(db)),
    };
    return c.json(response);
  });

  r.patch('/customers/:id', async (c) => {
    const { id } = findCustomer(idParam(c));
    const input = await body(c, z.object({ phone: phoneSchema, lang: langSchema }).partial());
    if (Object.keys(input).length) db.update(customers).set(input).where(eq(customers.id, id)).run();
    return c.json(findCustomer(id));
  });

  r.post('/aliases', async (c) => {
    const input = await body(
      c,
      z.object({ entity_type: z.enum(['customer', 'product']), entity_id: z.number().int(), alias: text(60) }),
    );
    const list = input.entity_type === 'customer' ? listCustomers(db) : listProducts(db);
    if (!list.some((x) => x.id === input.entity_id)) throw new LedgerError('NOT_FOUND', 'Record not found', 404);
    if (!addAlias(db, input.entity_type, input.entity_id, input.alias)) {
      throw new LedgerError('ALIAS_TAKEN', `"${input.alias}" is already used as a nickname`, 409);
    }
    return c.json({ ok: true }, 201);
  });

  return r;
}
