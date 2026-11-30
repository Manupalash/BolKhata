import { integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Money is stored as integer paise. Quantities are REAL (meters and kg can be fractional).

export const shop = sqliteTable('shop', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  owner_name: text('owner_name').notNull(),
  default_lang: text('default_lang', { enum: ['te', 'hi', 'en'] }).notNull(),
});

/** Staff identity is just an id on each entry, so a voice-ID provider could set it later. */
export const staff = sqliteTable('staff', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  pin_hash: text('pin_hash').notNull(),
  role: text('role', { enum: ['owner', 'staff'] }).notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

export const sessions = sqliteTable('sessions', {
  token_hash: text('token_hash').primaryKey(),
  staff_id: integer('staff_id').notNull(),
  expires_at: integer('expires_at').notNull(),
});

export const customers = sqliteTable('customers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  phone: text('phone'),
  lang: text('lang', { enum: ['te', 'hi', 'en'] }).notNull(),
  created_at: integer('created_at').notNull(),
});

export const products = sqliteTable('products', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  default_rate_paise: integer('default_rate_paise').notNull(),
  stock_qty: real('stock_qty').notNull().default(0),
  low_stock_at: real('low_stock_at').notNull().default(0),
  created_at: integer('created_at').notNull(),
});

export const aliases = sqliteTable(
  'aliases',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    entity_type: text('entity_type', { enum: ['customer', 'product'] }).notNull(),
    entity_id: integer('entity_id').notNull(),
    alias: text('alias').notNull(),
  },
  (t) => [uniqueIndex('aliases_type_alias').on(t.entity_type, t.alias)],
);

/** Append-only: amounts are never updated or deleted. Only `status` flips on undo. */
export const entries = sqliteTable('entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  type: text('type', { enum: ['sale', 'purchase', 'payment', 'return'] }).notNull(),
  customer_id: integer('customer_id'),
  staff_id: integer('staff_id').notNull(),
  total_paise: integer('total_paise').notNull(),
  paid_paise: integer('paid_paise').notNull(),
  pending_paise: integer('pending_paise').notNull(),
  status: text('status', { enum: ['active', 'reversed'] }).notNull().default('active'),
  reverses_entry_id: integer('reverses_entry_id'),
  redo_of_entry_id: integer('redo_of_entry_id'),
  edit_of_entry_id: integer('edit_of_entry_id'),
  adjustment: integer('adjustment', { mode: 'boolean' }).notNull().default(false),
  raw_transcript: text('raw_transcript'),
  parsed_json: text('parsed_json'),
  corrections_json: text('corrections_json'),
  source: text('source', { enum: ['voice', 'manual'] }).notNull(),
  idempotency_key: text('idempotency_key').notNull().unique(),
  created_at: integer('created_at').notNull(),
});

export const entryItems = sqliteTable('entry_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  entry_id: integer('entry_id').notNull(),
  product_id: integer('product_id').notNull(),
  qty: real('qty').notNull(),
  rate_paise: integer('rate_paise').notNull(),
  line_total_paise: integer('line_total_paise').notNull(),
});

export const customerBalances = sqliteTable(
  'customer_balances',
  {
    customer_id: integer('customer_id').notNull(),
    balance_paise: integer('balance_paise').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.customer_id] })],
);
