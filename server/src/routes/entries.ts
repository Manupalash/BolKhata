/** The ledger API: commit, history, undo, redo and summaries. */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { CommitResponse, Entry, EntryType, WhatsAppMessage } from '../../../shared/types';
import { getShop, listCustomers } from '../services/catalog';
import { createEntry, getEntry, listEntries, redoEntry, undoEntry } from '../services/ledger';
import { correctionSchema } from '../services/parseSchema';
import { daySummary } from '../services/reports';
import { istDate, istDayRange } from '../services/time';
import { entryMessage } from '../services/whatsapp';
import {
  body, idParam, newCustomerSchema, newProductSchema, paiseSchema, type AppEnv, type Deps,
} from './common';

const byId = z.object({ id: z.number().int().positive() });

export const commitSchema = z.object({
  idempotency_key: z.string().min(8).max(80).regex(/^[\w-]+$/),
  type: z.enum(['sale', 'purchase', 'payment', 'return']),
  customer: z.union([byId, z.object({ new: newCustomerSchema })]).nullable(),
  items: z.array(z.object({
    product: z.union([byId, z.object({ new: newProductSchema })]),
    qty: z.number().min(-1e9).max(1e9),
    rate_paise: paiseSchema,
  })).max(30),
  paid_paise: paiseSchema,
  source: z.enum(['voice', 'manual']),
  raw_transcript: z.string().max(2000).nullish(),
  parsed: z.unknown().optional(),
  corrections: z.array(correctionSchema).max(30).optional(),
  allow_negative: z.boolean().optional(),
  replaces_entry_id: z.number().int().positive().nullish(),
  adjustment: z.boolean().optional(),
});

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)), 'Invalid date');
const optionalId = z.coerce.number().int().positive().optional();

export function entryRoutes({ db }: Deps) {
  const r = new Hono<AppEnv>();

  const whatsappFor = (entry: Entry): WhatsAppMessage | null => {
    const customer = listCustomers(db).find((x) => x.id === entry.customer_id);
    return customer ? entryMessage(entry, customer, getShop(db)) : null;
  };
  const respond = (c: Context<AppEnv>, result: { id: number; duplicate: boolean }) => {
    const entry = getEntry(db, result.id, c.get('staff'));
    const response: CommitResponse = { entry, duplicate: result.duplicate, whatsapp: whatsappFor(entry) };
    return c.json(response, result.duplicate ? 200 : 201);
  };

  r.post('/entries', async (c) => respond(c, createEntry(db, await body(c, commitSchema), c.get('staff'))));
  r.post('/entries/:id/undo', (c) => respond(c, undoEntry(db, idParam(c), c.get('staff'))));
  r.post('/entries/:id/redo', async (c) => {
    const input = (await c.req.json().catch(() => ({}))) as { allow_negative?: unknown };
    return respond(c, redoEntry(db, idParam(c), c.get('staff'), { allowNegative: input.allow_negative === true }));
  });

  r.get('/entries', (c) => {
    const q = z.object({
      date: dateSchema.optional(),
      customer_id: optionalId,
      staff_id: optionalId,
      type: z.enum(['sale', 'purchase', 'payment', 'return']).optional(),
      limit: z.coerce.number().int().min(1).max(1000).default(300),
    }).parse(c.req.query());
    const me = c.get('staff');
    const [from, to] = q.date ? istDayRange(q.date) : [undefined, undefined];
    return c.json(listEntries(db, {
      from,
      to,
      customerId: q.customer_id,
      staffId: me.role === 'owner' ? q.staff_id : me.id, // staff see their own entries
      type: q.type as EntryType | undefined,
      limit: q.limit,
    }, me));
  });

  r.get('/entries/:id/whatsapp', (c) => c.json(whatsappFor(getEntry(db, idParam(c), c.get('staff')))));

  r.get('/summary', (c) => {
    const q = z.object({ date: dateSchema.optional(), staff_id: optionalId }).parse(c.req.query());
    const me = c.get('staff');
    const staffId = q.staff_id && me.role !== 'owner' ? me.id : q.staff_id;
    return c.json(daySummary(db, q.date ?? istDate(), staffId));
  });

  return r;
}
