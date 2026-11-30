import { beforeEach, describe, expect, it } from 'vitest';
import type { CommitRequest } from '../shared/types';
import { createEntry, getEntry, listEntries, redoEntry, undoEntry } from '../server/src/services/ledger';
import { daySummary } from '../server/src/services/reports';
import { DAY_MS } from '../server/src/services/time';
import { freshDb, owner, ravi } from './helpers';

let t: ReturnType<typeof freshDb>;
beforeEach(() => { t = freshDb(); });

let n = 0;
function request(over: Partial<CommitRequest> = {}): CommitRequest {
  return {
    idempotency_key: `test-key-${++n}`,
    type: 'sale',
    customer: { id: t.customer('Ramesh Kumar').id },
    items: [{ product: { id: t.product('Kanchi Silk Saree').id }, qty: 15, rate_paise: 120_000 }],
    paid_paise: 900_000,
    source: 'voice',
    ...over,
  };
}
const stock = (name = 'Kanchi Silk Saree') => t.product(name).stock_qty;
const balance = (name = 'Ramesh Kumar') => t.customer(name).balance_paise;
const count = (table: string) => (t.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const snapshot = () => ({
  entries: count('entries'), items: count('entry_items'), customers: count('customers'), products: count('products'),
  stock: t.sqlite.prepare('SELECT stock_qty FROM products ORDER BY id').all(),
  balances: t.sqlite.prepare('SELECT * FROM customer_balances ORDER BY customer_id').all(),
});

describe('stock and balance math per entry type', () => {
  it('sale: stock down, balance up by the pending part', () => {
    const [s, b] = [stock(), balance()];
    const { id } = createEntry(t.db, request(), owner);
    const entry = getEntry(t.db, id, owner);
    expect(entry).toMatchObject({ total_paise: 1_800_000, paid_paise: 900_000, pending_paise: 900_000 });
    expect(stock()).toBe(s - 15);
    expect(balance()).toBe(b + 900_000);
  });

  it('the seed gives the spec example: total due 24,500 after that sale', () => {
    createEntry(t.db, request(), owner);
    expect(balance()).toBe(2_450_000);
  });

  it('purchase: stock up, no customer credit, always fully paid', () => {
    const s = stock('Sugar');
    const balances = snapshot().balances;
    const { id } = createEntry(t.db, request({
      type: 'purchase', customer: null, paid_paise: 0,
      items: [{ product: { id: t.product('Sugar').id }, qty: 50, rate_paise: 4_200 }],
    }), owner);
    expect(getEntry(t.db, id, owner)).toMatchObject({ total_paise: 210_000, paid_paise: 210_000, pending_paise: 0 });
    expect(stock('Sugar')).toBe(s + 50);
    expect(snapshot().balances).toEqual(balances);
  });

  it('payment: balance down, stock untouched', () => {
    const before = snapshot();
    const b = balance();
    createEntry(t.db, request({ type: 'payment', items: [], paid_paise: 500_000 }), owner);
    expect(balance()).toBe(b - 500_000);
    expect(snapshot().stock).toEqual(before.stock);
  });

  it('return: stock up, owed amount down by the total minus any cash refund', () => {
    const [s, b] = [stock(), balance()];
    createEntry(t.db, request({
      type: 'return', paid_paise: 20_000,
      items: [{ product: { id: t.product('Kanchi Silk Saree').id }, qty: 2, rate_paise: 120_000 }],
    }), owner);
    expect(stock()).toBe(s + 2);
    expect(balance()).toBe(b - (240_000 - 20_000));
  });

  it('a stock count correction is a recorded entry with no money, never below zero', () => {
    const count = (qty: number, rate_paise = 0) => request({
      type: 'purchase', adjustment: true, customer: null, paid_paise: 0,
      items: [{ product: { id: t.product('Sugar').id }, qty, rate_paise }],
    });
    const s = stock('Sugar');
    const { id } = createEntry(t.db, count(-2.5), owner);
    expect(stock('Sugar')).toBe(s - 2.5);
    expect(getEntry(t.db, id, owner)).toMatchObject({ adjustment: true, total_paise: 0 });
    expect(() => createEntry(t.db, count(-9999), owner)).toThrow(/Not enough stock/);
    expect(() => createEntry(t.db, count(-1, 100), owner)).toThrow(/no money/);
  });

  it('keeps fractional quantities exact', () => {
    const s = stock('Blouse Piece');
    const line = { product: { id: t.product('Blouse Piece').id }, qty: 0.1, rate_paise: 12_000 };
    const ids = [0, 1, 2].map(() => createEntry(t.db, request({ items: [line], paid_paise: 0 }), owner).id);
    ids.forEach((id) => undoEntry(t.db, id, owner));
    expect(stock('Blouse Piece')).toBe(s);
  });

  it('keeps the cached balance equal to the sum of ledger effects', () => {
    const { id } = createEntry(t.db, request(), owner);
    undoEntry(t.db, id, owner);
    redoEntry(t.db, id, owner);
    for (const c of ['Ramesh Kumar', 'Priya Textiles', 'Lakshmi Devi']) {
      const rows = listEntries(t.db, { customerId: t.customer(c).id }, owner);
      expect(rows.reduce((sum, e) => sum + e.balance_effect_paise, 0)).toBe(balance(c));
    }
  });
});

describe('idempotency', () => {
  it('records once for a repeated key', () => {
    const req = request();
    const s = stock();
    const first = createEntry(t.db, req, owner);
    const second = createEntry(t.db, req, owner);
    expect(second).toEqual({ id: first.id, duplicate: true });
    expect(stock()).toBe(s - 15);
  });

  it('does not create a new customer twice', () => {
    const req = request({ customer: { new: { name: 'Suresh', lang: 'hi' } } });
    const before = count('customers');
    createEntry(t.db, req, owner);
    createEntry(t.db, req, owner);
    expect(count('customers')).toBe(before + 1);
  });
});

describe('rollback', () => {
  it('rolls back new records, items, stock and balance when stock runs short', () => {
    const before = snapshot();
    expect(() => createEntry(t.db, request({
      customer: { new: { name: 'Suresh', lang: 'hi' } },
      items: [
        { product: { new: { name: 'Silk Stole', unit: 'piece', default_rate_paise: 100, stock_qty: 5, low_stock_at: 1 } }, qty: 1, rate_paise: 100 },
        { product: { id: t.product('Tea Powder').id }, qty: 999, rate_paise: 100 },
      ],
      paid_paise: 0,
    }), owner)).toThrowError(expect.objectContaining({ code: 'STOCK_INSUFFICIENT' }));
    expect(snapshot()).toEqual(before);
  });

  it('rolls back when a later step throws inside the database', () => {
    t.sqlite.exec("CREATE TRIGGER boom BEFORE UPDATE ON customer_balances BEGIN SELECT RAISE(ABORT, 'boom'); END");
    const before = snapshot();
    expect(() => createEntry(t.db, request(), owner)).toThrow(/boom/);
    expect(snapshot()).toEqual(before);
  });

  it('checks the combined quantity across lines', () => {
    const line = { product: { id: t.product('Tea Powder').id }, qty: 2, rate_paise: 100 };
    expect(() => createEntry(t.db, request({ items: [line, line], paid_paise: 0 }), owner)).toThrow(/Not enough stock/);
  });

  it('allows negative stock only with the explicit override', () => {
    const req = request({ items: [{ product: { id: t.product('Tea Powder').id }, qty: 10, rate_paise: 100 }], paid_paise: 0 });
    expect(() => createEntry(t.db, req, owner)).toThrow();
    createEntry(t.db, { ...req, allow_negative: true }, owner);
    expect(stock('Tea Powder')).toBe(-7);
  });

  it.each([
    ['paid above total', { paid_paise: 99_999_999 }],
    ['credit without a customer', { customer: null }],
    ['a sale with no items', { items: [] }],
    ['an unknown product', { items: [{ product: { id: 999 }, qty: 1, rate_paise: 1 }] }],
  ] as Array<[string, Partial<CommitRequest>]>)('rejects %s without writing anything', (_, over) => {
    const before = snapshot();
    expect(() => createEntry(t.db, request(over), owner)).toThrow();
    expect(snapshot()).toEqual(before);
  });
});

describe('undo, redo and edit', () => {
  it('undo restores the exact stock and balance by appending a reversal', () => {
    const before = snapshot();
    const { id } = createEntry(t.db, request(), owner);
    const undo = undoEntry(t.db, id, owner);
    const after = snapshot();
    expect(after.stock).toEqual(before.stock);
    expect(after.balances).toEqual(before.balances);
    expect(after.entries).toBe(before.entries + 2); // nothing is deleted
    expect(getEntry(t.db, id, owner)).toMatchObject({ status: 'reversed', reversed_by_id: undo.id, total_paise: 1_800_000 });
    expect(getEntry(t.db, undo.id, owner)).toMatchObject({ reverses_entry_id: id, balance_effect_paise: -900_000 });
  });

  it.each(['purchase', 'payment', 'return'] as const)('undo of a %s is its exact mirror', (type) => {
    const before = snapshot();
    const { id } = createEntry(t.db, request(
      type === 'payment' ? { type, items: [], paid_paise: 100_000 }
        : type === 'purchase' ? { type, customer: null, paid_paise: 0 }
        : { type, paid_paise: 0 }), owner);
    undoEntry(t.db, id, owner);
    expect(snapshot().stock).toEqual(before.stock);
    expect(snapshot().balances).toEqual(before.balances);
  });

  it('undo is safe to repeat, and a reversal cannot be undone', () => {
    const { id } = createEntry(t.db, request(), owner);
    const first = undoEntry(t.db, id, owner);
    expect(undoEntry(t.db, id, owner)).toEqual({ id: first.id, duplicate: true });
    expect(() => undoEntry(t.db, first.id, owner)).toThrow(/cannot be undone/);
  });

  it('redo re-applies as a new entry, exactly once', () => {
    const { id } = createEntry(t.db, request(), owner);
    const [s, b] = [stock(), balance()];
    undoEntry(t.db, id, owner);
    const redo = redoEntry(t.db, id, owner);
    expect(redoEntry(t.db, id, owner)).toEqual({ id: redo.id, duplicate: true });
    expect([stock(), balance()]).toEqual([s, b]);
    expect(getEntry(t.db, redo.id, owner)).toMatchObject({ redo_of_entry_id: id, status: 'active' });
  });

  it('edit reverses the old entry and records the new one atomically', () => {
    const [s, b] = [stock(), balance()];
    const { id } = createEntry(t.db, request(), owner);
    const edit = createEntry(t.db, request({
      replaces_entry_id: id, paid_paise: 0,
      items: [{ product: { id: t.product('Kanchi Silk Saree').id }, qty: 10, rate_paise: 120_000 }],
    }), owner);
    expect([stock(), balance()]).toEqual([s - 10, b + 1_200_000]);
    expect(getEntry(t.db, edit.id, owner).edit_of_entry_id).toBe(id);
    // The replaced original must not come back beside its correction.
    expect(() => redoEntry(t.db, id, owner)).toThrow(/replaced/);
  });

  it('a failed edit leaves the original active', () => {
    const { id } = createEntry(t.db, request(), owner);
    const before = snapshot();
    expect(() => createEntry(t.db, request({ replaces_entry_id: id, paid_paise: -1 }), owner)).toThrow();
    expect(snapshot()).toEqual(before);
    expect(getEntry(t.db, id, owner).status).toBe('active');
  });

  it('staff can undo only their own entries from today', () => {
    const small = () => request({ items: [{ product: { id: t.product('Kanchi Silk Saree').id }, qty: 1, rate_paise: 120_000 }], paid_paise: 0 });
    const mine = createEntry(t.db, small(), ravi).id;
    const theirs = createEntry(t.db, small(), owner).id;
    const old = createEntry(t.db, small(), ravi, Date.now() - 2 * DAY_MS).id;
    expect(() => undoEntry(t.db, theirs, ravi)).toThrow(/their own/);
    expect(() => undoEntry(t.db, old, ravi)).toThrow(/their own/);
    expect(() => undoEntry(t.db, mine, ravi)).not.toThrow();
  });

  it('the database refuses to change or delete history', () => {
    expect(() => t.sqlite.exec('UPDATE entries SET total_paise = 1')).toThrow(/append-only/);
    expect(() => t.sqlite.exec('DELETE FROM entries')).toThrow(/append-only/);
    expect(() => t.sqlite.exec('UPDATE entry_items SET qty = 1')).toThrow(/append-only/);
  });

  it('summaries ignore undone entries', () => {
    const before = daySummary(t.db);
    const { id } = createEntry(t.db, request(), owner);
    expect(daySummary(t.db).credit_paise).toBe(before.credit_paise + 900_000);
    undoEntry(t.db, id, owner);
    expect(daySummary(t.db)).toMatchObject({ sales_paise: before.sales_paise, credit_paise: before.credit_paise });
  });
});
