/** Demo data, loaded once into an empty database. Entries go through the real ledger code. */
import type Database from 'better-sqlite3';
import { roundQty, rupeesToPaise } from '../../../shared/money';
import type { EntryType, Lang } from '../../../shared/types';
import { hashPin } from '../services/auth';
import { addAlias, createEntry, STOCK_SIGN } from '../services/ledger';
import { DAY_MS, istDate, istDayRange } from '../services/time';
import type { Db } from './client';
import { customerBalances, customers, products, shop, staff } from './schema';

const CUSTOMERS: Record<string, [name: string, phone: string, lang: Lang, aliases: string[]]> = {
  rk: ['Ramesh Kumar', '9000000001', 'hi', ['RK', 'Ramesh anna']],
  rr: ['Ramesh Reddy', '9000000002', 'te', ['Reddy garu']],
  ld: ['Lakshmi Devi', '9000000003', 'te', ['Lakshmi amma']],
  ar: ['Abdul Rahman', '9000000004', 'hi', ['Abdul bhai']],
  pt: ['Priya Textiles', '9000000005', 'en', ['Priya']],
  vr: ['Venkat Rao', '9000000006', 'te', ['Venkat garu']],
};

/** [name, unit, rate in rupees, stock left after the seeded week, low-stock level, aliases] */
const PRODUCTS: Record<string, [string, string, number, number, number, string[]]> = {
  kanchi: ['Kanchi Silk Saree', 'piece', 1200, 40, 10, ['Kanchi silk', 'Kanchipuram silk']],
  pocham: ['Pochampally Saree', 'saree', 2500, 18, 6, ['Pochampally', 'Pochampalli']],
  cotton: ['Cotton Saree', 'saree', 800, 35, 10, ['cotton']],
  dupatta: ['Silk Dupatta', 'piece', 600, 4, 10, ['dupatta', 'chunni']],
  toor: ['Toor Dal', 'kg', 160, 85, 20, ['kandi pappu', 'arhar dal']],
  rice: ['Basmati Rice', 'kg', 120, 140, 40, ['rice', 'basmati', 'biyyam', 'chawal']],
  oil: ['Sunflower Oil', 'litre', 180, 18, 25, ['oil', 'nune', 'tel']],
  sugar: ['Sugar', 'kg', 45, 60, 25, ['cheeni', 'chini', 'chakkera']],
  tea: ['Tea Powder', 'box', 320, 3, 5, ['chai patti', 'chaipatti', 'tea']],
  soap: ['Soap', 'dozen', 360, 45, 8, ['sabun', 'sabbu']],
  blouse: ['Blouse Piece', 'meter', 120, 75.5, 20, ['blouse']],
  bedsheet: ['Bedsheet', 'piece', 450, 22, 8, ['bed sheet', 'chaddar']],
};

type SeedEntry = [
  daysAgo: number,
  /** Position within the shop day, 0..1. */
  at: number,
  by: 'owner' | 'ravi',
  type: EntryType,
  customer: string | null,
  items: Array<[product: string, qty: number, rateRupees?: number]>,
  /** 'all' = fully paid, otherwise rupees handed over. */
  paid: 'all' | number,
];

const WEEK: SeedEntry[] = [
  [6, 0.05, 'owner', 'purchase', null, [['rice', 50, 95], ['sugar', 40, 40]], 'all'],
  [6, 0.2, 'owner', 'sale', 'rk', [['kanchi', 5]], 0],
  [6, 0.4, 'ravi', 'sale', null, [['sugar', 5], ['tea', 1]], 'all'],
  [6, 0.55, 'ravi', 'sale', 'ld', [['cotton', 4]], 1200],
  [6, 0.8, 'owner', 'sale', 'pt', [['blouse', 20], ['dupatta', 6]], 2000],
  [5, 0.1, 'ravi', 'sale', 'ar', [['rice', 25], ['oil', 5]], 1000],
  [5, 0.3, 'owner', 'payment', 'rk', [], 2000],
  [5, 0.45, 'ravi', 'sale', null, [['soap', 2]], 'all'],
  [5, 0.6, 'owner', 'sale', 'vr', [['toor', 10], ['oil', 8]], 0],
  [5, 0.85, 'owner', 'sale', 'rr', [['pocham', 3]], 4000],
  [4, 0.15, 'owner', 'purchase', null, [['kanchi', 20, 900], ['pocham', 8, 1900]], 'all'],
  [4, 0.35, 'ravi', 'sale', 'rk', [['pocham', 4]], 0],
  [4, 0.5, 'ravi', 'return', 'ld', [['cotton', 1]], 0],
  [4, 0.7, 'owner', 'payment', 'pt', [], 1500],
  [4, 0.9, 'ravi', 'sale', null, [['cotton', 2]], 'all'],
  [3, 0.1, 'ravi', 'sale', 'rk', [['bedsheet', 5]], 750],
  [3, 0.3, 'owner', 'sale', 'ar', [['sugar', 20], ['tea', 4]], 'all'],
  [3, 0.55, 'ravi', 'payment', 'vr', [], 1000],
  [3, 0.75, 'owner', 'sale', 'pt', [['kanchi', 10, 1150]], 5000],
  [3, 0.9, 'ravi', 'sale', null, [['rice', 10]], 'all'],
  [2, 0.15, 'owner', 'sale', 'ld', [['dupatta', 3], ['blouse', 4.5]], 0],
  [2, 0.35, 'ravi', 'sale', 'rr', [['bedsheet', 6]], 'all'],
  [2, 0.5, 'owner', 'purchase', null, [['oil', 20, 150]], 'all'],
  [2, 0.65, 'ravi', 'sale', 'vr', [['oil', 15]], 1500],
  [2, 0.85, 'owner', 'payment', 'ar', [], 1500],
  [1, 0.1, 'ravi', 'sale', null, [['toor', 3], ['sugar', 2]], 'all'],
  [1, 0.25, 'owner', 'sale', 'pt', [['dupatta', 8]], 0],
  [1, 0.4, 'ravi', 'payment', 'rr', [], 2000],
  [1, 0.55, 'ravi', 'return', 'pt', [['dupatta', 2]], 0],
  [1, 0.7, 'owner', 'sale', 'ar', [['rice', 30]], 1600],
  [1, 0.9, 'owner', 'payment', 'ld', [], 1000],
  [0, 0.08, 'owner', 'purchase', null, [['soap', 20, 300]], 'all'],
  [0, 0.18, 'ravi', 'sale', null, [['soap', 3]], 'all'],
  [0, 0.28, 'owner', 'sale', 'rr', [['kanchi', 4]], 2400],
  [0, 0.4, 'ravi', 'sale', 'ld', [['cotton', 3]], 0],
  [0, 0.52, 'owner', 'payment', 'pt', [], 3000],
  [0, 0.64, 'ravi', 'sale', 'ar', [['oil', 4], ['tea', 2]], 500],
  [0, 0.76, 'ravi', 'sale', null, [['sugar', 3], ['toor', 2]], 'all'],
  [0, 0.88, 'owner', 'payment', 'vr', [], 800],
  [0, 0.96, 'owner', 'sale', 'pt', [['blouse', 12]], 1000],
];

export function seedIfEmpty(db: Db, sqlite: Database.Database, now: number = Date.now()): boolean {
  if (db.select().from(shop).get()) return false;

  sqlite.transaction(() => {
    db.insert(shop).values({ id: 1, name: 'Lakshmi Silks & General', owner_name: 'Srinivas', default_lang: 'hi' }).run();
    const owner = db.insert(staff).values({ name: 'Srinivas', pin_hash: hashPin('1234'), role: 'owner' }).returning().get();
    const ravi = db.insert(staff).values({ name: 'Ravi', pin_hash: hashPin('1111'), role: 'staff' }).returning().get();
    const created = now - 30 * DAY_MS;

    const customerIds = new Map<string, number>();
    for (const [key, [name, phone, lang, names]] of Object.entries(CUSTOMERS)) {
      const row = db.insert(customers).values({ name, phone, lang, created_at: created }).returning().get();
      db.insert(customerBalances).values({ customer_id: row.id, balance_paise: 0 }).run();
      names.forEach((alias) => addAlias(db, 'customer', row.id, alias));
      customerIds.set(key, row.id);
    }

    const productIds = new Map<string, number>();
    const rates = new Map<string, number>();
    for (const [key, [name, unit, rate, finalStock, lowAt, names]] of Object.entries(PRODUCTS)) {
      // Opening stock is chosen so that replaying the week lands on `finalStock`.
      const net = WEEK.reduce((sum, [, , , type, , items]) =>
        sum + items.filter(([p]) => p === key).reduce((s, [, qty]) => s + STOCK_SIGN[type] * qty, 0), 0);
      const row = db.insert(products).values({
        name, unit, default_rate_paise: rupeesToPaise(rate), stock_qty: roundQty(finalStock - net),
        low_stock_at: lowAt, created_at: created,
      }).returning().get();
      names.forEach((alias) => addAlias(db, 'product', row.id, alias));
      productIds.set(key, row.id);
      rates.set(key, rate);
    }

    const [todayStart] = istDayRange(istDate(now));
    WEEK.forEach(([daysAgo, at, by, type, customer, items, paid], index) => {
      const lines = items.map(([p, qty, rate]) => ({
        product: { id: productIds.get(p)! }, qty, rate_paise: rupeesToPaise(rate ?? rates.get(p)!),
      }));
      const total = lines.reduce((s, l) => s + Math.round(l.qty * l.rate_paise), 0);
      // Past days run 10:00-20:00. Today's entries are squeezed between midnight and now.
      const time = daysAgo === 0
        ? todayStart + Math.floor(at * Math.max(0, now - todayStart - 1000))
        : todayStart - daysAgo * DAY_MS + Math.floor((10 + at * 10) * 3600_000);
      const actor = by === 'owner' ? owner : ravi;
      createEntry(db, {
        idempotency_key: `seed-${index + 1}`,
        type,
        customer: customer ? { id: customerIds.get(customer)! } : null,
        items: lines,
        paid_paise: paid === 'all' ? total : rupeesToPaise(paid),
        source: 'manual',
      }, { id: actor.id, role: actor.role }, time);
    });
  })();
  return true;
}
