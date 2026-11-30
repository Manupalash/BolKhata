import { and, desc, eq, gte, inArray, isNotNull, lt, sql, type SQL } from 'drizzle-orm';
import { lineTotal, roundQty } from '../../../shared/money';
import type { CommitRequest, Entry, EntryType, Role } from '../../../shared/types';
import type { Db } from '../db/client';
import { aliases, customerBalances, customers, entries, entryItems, products, staff } from '../db/schema';
import { istDate, istDayRange } from './time';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Conn = Db | Tx;
type EntryRow = typeof entries.$inferSelect;

export interface Actor {
  id: number;
  role: Role;
}

export class LedgerError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: 400 | 403 | 404 | 409 = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}

/* ------------------------------------------------------------------------------------
 * Effects. Every entry type has exactly one effect on stock and one on the customer's
 * balance. A reversal (undo) row stores the same positive amounts as its original and
 * applies them with sign -1, so undo is the exact mirror of the original.
 * ---------------------------------------------------------------------------------- */

/** sale: stock -qty; return and purchase: stock +qty; payment: no stock. */
export const STOCK_SIGN: Record<EntryType, number> = { sale: -1, return: 1, purchase: 1, payment: 0 };

/** pending = total - paid. For a return, paid is the cash refunded to the customer. */
export function balanceEffect(row: Pick<EntryRow, 'type' | 'paid_paise' | 'pending_paise' | 'reverses_entry_id'>): number {
  const base =
    row.type === 'sale' ? row.pending_paise
    : row.type === 'return' ? -row.pending_paise
    : row.type === 'payment' ? -row.paid_paise
    : 0;
  const signed = row.reverses_entry_id ? -base : base;
  return signed === 0 ? 0 : signed; // normalise -0
}

interface Line {
  product_id: number;
  qty: number;
  rate_paise: number;
  line_total_paise: number;
}

/** Applies one entry row's stock and balance effects. Must run inside a transaction. */
function applyEffects(tx: Tx, row: EntryRow, lines: Line[]): void {
  const sign = STOCK_SIGN[row.type] * (row.reverses_entry_id ? -1 : 1);
  if (sign !== 0) {
    for (const line of lines) {
      // ROUND keeps fractional kg/meter stock from drifting, so undo restores it exactly.
      tx.update(products)
        .set({ stock_qty: sql`ROUND(${products.stock_qty} + ${sign * line.qty}, 3)` })
        .where(eq(products.id, line.product_id))
        .run();
    }
  }
  const delta = balanceEffect(row);
  if (row.customer_id && delta !== 0) {
    tx.insert(customerBalances)
      .values({ customer_id: row.customer_id, balance_paise: delta })
      .onConflictDoUpdate({
        target: customerBalances.customer_id,
        set: { balance_paise: sql`${customerBalances.balance_paise} + ${delta}` },
      })
      .run();
  }
}

/** Rejects a sale that would take any product below zero (unless explicitly overridden). */
function assertStock(tx: Tx, lines: Line[]): void {
  const wanted = new Map<number, number>();
  for (const l of lines) wanted.set(l.product_id, (wanted.get(l.product_id) ?? 0) + l.qty);
  const short: Array<{ product_id: number; name: string; unit: string; available: number; requested: number }> = [];
  for (const [productId, qty] of wanted) {
    const p = tx.select().from(products).where(eq(products.id, productId)).get()!;
    if (roundQty(p.stock_qty - qty) < 0) {
      short.push({ product_id: p.id, name: p.name, unit: p.unit, available: p.stock_qty, requested: roundQty(qty) });
    }
  }
  if (short.length) {
    const text = short.map((s) => `${s.name}: ${s.available} ${s.unit} in stock, ${s.requested} needed`).join('; ');
    throw new LedgerError('STOCK_INSUFFICIENT', `Not enough stock. ${text}`, 409, short);
  }
}

function resolveCustomer(tx: Tx, ref: CommitRequest['customer'], now: number): number | null {
  if (!ref) return null;
  if ('id' in ref) {
    const found = tx.select({ id: customers.id }).from(customers).where(eq(customers.id, ref.id)).get();
    if (!found) throw new LedgerError('CUSTOMER_NOT_FOUND', 'Customer not found', 404);
    return found.id;
  }
  const created = tx.insert(customers)
    .values({ name: ref.new.name.trim(), phone: ref.new.phone?.trim() || null, lang: ref.new.lang, created_at: now })
    .returning()
    .get();
  tx.insert(customerBalances).values({ customer_id: created.id, balance_paise: 0 }).run();
  return created.id;
}

function resolveLines(tx: Tx, items: CommitRequest['items'], adjustment: boolean, now: number): Line[] {
  return items.map((item) => {
    const qty = roundQty(item.qty);
    if (!Number.isFinite(qty) || qty === 0 || (!adjustment && qty < 0)) {
      throw new LedgerError('INVALID_QTY', 'Quantity must be more than zero');
    }
    if (adjustment && item.rate_paise !== 0) {
      throw new LedgerError('INVALID_RATE', 'A stock count correction carries no money');
    }
    if (!Number.isInteger(item.rate_paise) || item.rate_paise < 0) {
      throw new LedgerError('INVALID_RATE', 'Rate must be zero or more');
    }
    let productId: number;
    if ('id' in item.product) {
      const found = tx.select({ id: products.id }).from(products).where(eq(products.id, item.product.id)).get();
      if (!found) throw new LedgerError('PRODUCT_NOT_FOUND', 'Product not found', 404);
      productId = found.id;
    } else {
      const p = item.product.new;
      productId = tx.insert(products)
        .values({ ...p, name: p.name.trim(), stock_qty: roundQty(p.stock_qty), created_at: now })
        .returning()
        .get().id;
    }
    return { product_id: productId, qty, rate_paise: item.rate_paise, line_total_paise: lineTotal(qty, item.rate_paise) };
  });
}

function assertCanChange(row: EntryRow, actor: Actor, now: number): void {
  if (actor.role === 'owner') return;
  const [start, end] = istDayRange(istDate(now));
  if (row.staff_id !== actor.id || row.created_at < start || row.created_at >= end) {
    throw new LedgerError('FORBIDDEN', 'Staff can undo or redo only their own entries from today', 403);
  }
}

function getRow(conn: Conn, id: number): EntryRow {
  const row = conn.select().from(entries).where(eq(entries.id, id)).get();
  if (!row) throw new LedgerError('ENTRY_NOT_FOUND', 'Entry not found', 404);
  return row;
}

function linesOf(conn: Conn, entryId: number): Line[] {
  return conn.select().from(entryItems).where(eq(entryItems.entry_id, entryId)).orderBy(entryItems.id).all();
}

function insertEntry(tx: Tx, values: typeof entries.$inferInsert, lines: Line[]): EntryRow {
  const row = tx.insert(entries).values(values).returning().get();
  for (const l of lines) {
    tx.insert(entryItems)
      .values({ entry_id: row.id, product_id: l.product_id, qty: l.qty, rate_paise: l.rate_paise, line_total_paise: l.line_total_paise })
      .run();
  }
  return row;
}

/** Inserts the mirror-image reversal row and flags the original. Runs inside a transaction. */
function reverseInTx(tx: Tx, original: EntryRow, actor: Actor, now: number): EntryRow {
  if (original.reverses_entry_id) {
    throw new LedgerError('IS_REVERSAL', 'An undo entry cannot be undone. Use redo on the original.', 409);
  }
  if (original.status === 'reversed') throw new LedgerError('ALREADY_REVERSED', 'This entry is already undone', 409);
  assertCanChange(original, actor, now);

  const lines = linesOf(tx, original.id);
  const reversal = insertEntry(tx, {
    type: original.type,
    customer_id: original.customer_id,
    staff_id: actor.id,
    total_paise: original.total_paise,
    paid_paise: original.paid_paise,
    pending_paise: original.pending_paise,
    reverses_entry_id: original.id,
    adjustment: original.adjustment,
    source: original.source,
    idempotency_key: `undo:${original.id}`,
    created_at: now,
  }, lines);
  applyEffects(tx, reversal, lines);
  // `status` is the only column that ever changes on an existing entry.
  tx.update(entries).set({ status: 'reversed' }).where(eq(entries.id, original.id)).run();
  return reversal;
}

/**
 * Records one entry atomically: new customer/products, the entry and its items, stock
 * and balance all commit together, or nothing does.
 */
export function createEntry(
  db: Db,
  req: CommitRequest,
  actor: Actor,
  now: number = Date.now(),
): { id: number; duplicate: boolean } {
  return db.transaction((tx) => {
    // 1. Idempotency first, so a double tap or network retry never records twice.
    const existing = tx.select({ id: entries.id }).from(entries)
      .where(eq(entries.idempotency_key, req.idempotency_key)).get();
    if (existing) return { id: existing.id, duplicate: true };

    const adjustment = req.adjustment === true;
    if (adjustment && req.type !== 'purchase') {
      throw new LedgerError('INVALID_ENTRY', 'Stock adjustments are recorded as purchase entries');
    }
    if (req.type === 'payment' ? req.items.length > 0 : req.items.length === 0) {
      throw new LedgerError('INVALID_ENTRY', req.type === 'payment' ? 'A payment has no items' : 'Add at least one item');
    }

    // Edit = undo the old entry first, inside this same transaction.
    if (req.replaces_entry_id) reverseInTx(tx, getRow(tx, req.replaces_entry_id), actor, now);

    // 2. Create any confirmed new customer / product.
    if (req.type === 'purchase' && req.customer) {
      throw new LedgerError('INVALID_ENTRY', 'A purchase has no customer');
    }
    const customerId = resolveCustomer(tx, req.customer, now);
    const lines = resolveLines(tx, req.items, adjustment, now);

    // The server owns the arithmetic: totals are never taken from the client or the LLM.
    const total = req.type === 'payment' ? req.paid_paise : lines.reduce((s, l) => s + l.line_total_paise, 0);
    const paid = req.type === 'purchase' ? total : req.paid_paise;
    const pending = total - paid;
    if (!Number.isInteger(paid) || (!adjustment && (paid < 0 || paid > total))) {
      throw new LedgerError('INVALID_AMOUNT', 'Paid amount must be between zero and the total');
    }
    if (req.type === 'payment' && paid <= 0) throw new LedgerError('INVALID_AMOUNT', 'Enter the payment amount');
    if (!customerId && (req.type === 'payment' || (req.type !== 'purchase' && pending !== 0))) {
      throw new LedgerError('CUSTOMER_REQUIRED', 'Choose a customer for credit, payments and returns');
    }

    if (req.type === 'sale' && !req.allow_negative) assertStock(tx, lines);
    // A count correction may remove stock, but a real count can never be below zero.
    if (adjustment) assertStock(tx, lines.map((l) => ({ ...l, qty: Math.max(0, -l.qty) })));

    // 3. Insert the entry and items.  4. Stock.  5. Customer balance.
    const row = insertEntry(tx, {
      type: req.type,
      customer_id: customerId,
      staff_id: actor.id,
      total_paise: total,
      paid_paise: paid,
      pending_paise: pending,
      edit_of_entry_id: req.replaces_entry_id ?? null,
      adjustment,
      raw_transcript: req.raw_transcript ?? null,
      parsed_json: req.parsed ? JSON.stringify(req.parsed) : null,
      corrections_json: req.corrections?.length ? JSON.stringify(req.corrections) : null,
      source: req.source,
      idempotency_key: req.idempotency_key,
      created_at: now,
    }, lines);
    applyEffects(tx, row, lines);
    return { id: row.id, duplicate: false };
  }, { behavior: 'immediate' });
}

/** Undo: appends a reversal entry. Repeating the call returns the same reversal. */
export function undoEntry(db: Db, id: number, actor: Actor, now: number = Date.now()): { id: number; duplicate: boolean } {
  return db.transaction((tx) => {
    const original = getRow(tx, id);
    const reversal = tx.select({ id: entries.id }).from(entries).where(eq(entries.reverses_entry_id, id)).get();
    if (reversal) {
      assertCanChange(original, actor, now);
      return { id: reversal.id, duplicate: true };
    }
    return { id: reverseInTx(tx, original, actor, now).id, duplicate: false };
  }, { behavior: 'immediate' });
}

/** Redo: re-applies an undone entry as a brand-new entry. */
export function redoEntry(
  db: Db,
  id: number,
  actor: Actor,
  opts: { allowNegative?: boolean; now?: number } = {},
): { id: number; duplicate: boolean } {
  const now = opts.now ?? Date.now();
  return db.transaction((tx) => {
    const original = getRow(tx, id);
    if (original.status !== 'reversed' || original.reverses_entry_id) {
      throw new LedgerError('NOT_REVERSED', 'Only an undone entry can be redone', 409);
    }
    assertCanChange(original, actor, now);
    const done = tx.select({ id: entries.id }).from(entries).where(eq(entries.redo_of_entry_id, id)).get();
    if (done) return { id: done.id, duplicate: true };
    // An entry that was replaced by an edit must not come back next to its replacement.
    const replaced = tx.select({ id: entries.id }).from(entries)
      .where(and(eq(entries.edit_of_entry_id, id), eq(entries.status, 'active'))).get();
    if (replaced) throw new LedgerError('WAS_EDITED', `This entry was replaced by edit #${replaced.id}`, 409);

    const lines = linesOf(tx, id);
    if (original.type === 'sale' && !opts.allowNegative) assertStock(tx, lines);
    const row = insertEntry(tx, {
      type: original.type,
      customer_id: original.customer_id,
      staff_id: actor.id,
      total_paise: original.total_paise,
      paid_paise: original.paid_paise,
      pending_paise: original.pending_paise,
      redo_of_entry_id: original.id,
      edit_of_entry_id: original.edit_of_entry_id,
      adjustment: original.adjustment,
      raw_transcript: original.raw_transcript,
      parsed_json: original.parsed_json,
      corrections_json: original.corrections_json,
      source: original.source,
      idempotency_key: `redo:${original.id}`,
      created_at: now,
    }, lines);
    applyEffects(tx, row, lines);
    return { id: row.id, duplicate: false };
  }, { behavior: 'immediate' });
}

export interface EntryFilters {
  ids?: number[];
  from?: number;
  to?: number;
  customerId?: number;
  staffId?: number;
  type?: EntryType;
  limit?: number;
  oldestFirst?: boolean;
}

/** Reads entries with names, items, history links and what `viewer` may do with each. */
export function listEntries(db: Db, filters: EntryFilters, viewer: Actor, now: number = Date.now()): Entry[] {
  const where: SQL[] = [];
  if (filters.ids) where.push(inArray(entries.id, filters.ids));
  if (filters.from !== undefined) where.push(gte(entries.created_at, filters.from));
  if (filters.to !== undefined) where.push(lt(entries.created_at, filters.to));
  if (filters.customerId) where.push(eq(entries.customer_id, filters.customerId));
  if (filters.staffId) where.push(eq(entries.staff_id, filters.staffId));
  if (filters.type) where.push(eq(entries.type, filters.type));

  const order = filters.oldestFirst ? [entries.created_at, entries.id] : [desc(entries.created_at), desc(entries.id)];
  const rows = db.select({ e: entries, customer_name: customers.name, staff_name: staff.name })
    .from(entries)
    .leftJoin(customers, eq(entries.customer_id, customers.id))
    .innerJoin(staff, eq(entries.staff_id, staff.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(...order)
    .limit(filters.limit ?? 1000)
    .all();
  if (!rows.length) return [];

  const ids = rows.map((r) => r.e.id);
  const itemRows = db.select({ item: entryItems, name: products.name, unit: products.unit })
    .from(entryItems)
    .innerJoin(products, eq(entryItems.product_id, products.id))
    .where(inArray(entryItems.entry_id, ids))
    .orderBy(entryItems.id)
    .all();
  const linked = db.select({
    id: entries.id,
    reverses: entries.reverses_entry_id,
    redoOf: entries.redo_of_entry_id,
  }).from(entries).where(sql`${isNotNull(entries.reverses_entry_id)} OR ${isNotNull(entries.redo_of_entry_id)}`).all();
  const reversedBy = new Map(linked.filter((l) => l.reverses).map((l) => [l.reverses!, l.id]));
  const redoneBy = new Map(linked.filter((l) => l.redoOf).map((l) => [l.redoOf!, l.id]));
  const replaced = new Set(
    db.select({ id: entries.edit_of_entry_id }).from(entries)
      .where(and(isNotNull(entries.edit_of_entry_id), eq(entries.status, 'active'))).all().map((r) => r.id),
  );

  return rows.map(({ e, customer_name, staff_name }) => {
    let allowed = true;
    try { assertCanChange(e, viewer, now); } catch { allowed = false; }
    return {
      id: e.id,
      type: e.type,
      customer_id: e.customer_id,
      customer_name,
      staff_id: e.staff_id,
      staff_name,
      total_paise: e.total_paise,
      paid_paise: e.paid_paise,
      pending_paise: e.pending_paise,
      status: e.status,
      reverses_entry_id: e.reverses_entry_id,
      redo_of_entry_id: e.redo_of_entry_id,
      edit_of_entry_id: e.edit_of_entry_id,
      reversed_by_id: reversedBy.get(e.id) ?? null,
      redone_by_id: redoneBy.get(e.id) ?? null,
      adjustment: e.adjustment,
      raw_transcript: e.raw_transcript,
      corrections: e.corrections_json ? JSON.parse(e.corrections_json) : [],
      source: e.source,
      created_at: e.created_at,
      items: itemRows.filter((r) => r.item.entry_id === e.id).map((r) => ({
        product_id: r.item.product_id,
        name: r.name,
        unit: r.unit,
        qty: r.item.qty,
        rate_paise: r.item.rate_paise,
        line_total_paise: r.item.line_total_paise,
      })),
      balance_effect_paise: balanceEffect(e),
      can_undo: allowed && e.status === 'active' && !e.reverses_entry_id,
      can_redo: allowed && e.status === 'reversed' && !e.reverses_entry_id && !redoneBy.has(e.id) && !replaced.has(e.id),
    };
  });
}

export function getEntry(db: Db, id: number, viewer: Actor): Entry {
  const [entry] = listEntries(db, { ids: [id] }, viewer);
  if (!entry) throw new LedgerError('ENTRY_NOT_FOUND', 'Entry not found', 404);
  return entry;
}

/** Adds a nickname; returns false when that alias already points somewhere. */
export function addAlias(db: Db, entityType: 'customer' | 'product', entityId: number, alias: string): boolean {
  const result = db.insert(aliases)
    .values({ entity_type: entityType, entity_id: entityId, alias: alias.trim() })
    .onConflictDoNothing()
    .run();
  return result.changes > 0;
}
