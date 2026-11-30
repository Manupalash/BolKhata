import { eq } from 'drizzle-orm';
import type { Customer, Product, Shop } from '../../../shared/types';
import type { Db } from '../db/client';
import { aliases, customerBalances, customers, products, shop } from '../db/schema';

function aliasMap(db: Db, type: 'customer' | 'product'): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const a of db.select().from(aliases).where(eq(aliases.entity_type, type)).all()) {
    map.set(a.entity_id, [...(map.get(a.entity_id) ?? []), a.alias]);
  }
  return map;
}

export function listCustomers(db: Db): Customer[] {
  const names = aliasMap(db, 'customer');
  return db.select({ c: customers, balance: customerBalances.balance_paise })
    .from(customers)
    .leftJoin(customerBalances, eq(customers.id, customerBalances.customer_id))
    .all()
    .map(({ c, balance }) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      lang: c.lang,
      aliases: names.get(c.id) ?? [],
      balance_paise: balance ?? 0,
    }))
    .sort((a, b) => b.balance_paise - a.balance_paise || a.name.localeCompare(b.name));
}

export function listProducts(db: Db): Product[] {
  const names = aliasMap(db, 'product');
  return db.select().from(products).all()
    .map((p) => ({
      id: p.id,
      name: p.name,
      unit: p.unit,
      default_rate_paise: p.default_rate_paise,
      stock_qty: p.stock_qty,
      low_stock_at: p.low_stock_at,
      aliases: names.get(p.id) ?? [],
      low: p.stock_qty <= p.low_stock_at,
    }))
    .sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name));
}

export function getShop(db: Db): Shop {
  const row = db.select().from(shop).get()!;
  return { name: row.name, owner_name: row.owner_name, default_lang: row.default_lang };
}
