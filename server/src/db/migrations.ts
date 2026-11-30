import type Database from 'better-sqlite3';

/**
 * Ordered SQL migrations, tracked with SQLite's `user_version`. They are embedded in
 * code so the production bundle needs no extra files. Append only; never edit a shipped one.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE shop (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL, owner_name TEXT NOT NULL, default_lang TEXT NOT NULL
  );
  CREATE TABLE staff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, pin_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner','staff')),
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    staff_id INTEGER NOT NULL REFERENCES staff(id),
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, phone TEXT, lang TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, unit TEXT NOT NULL,
    default_rate_paise INTEGER NOT NULL,
    stock_qty REAL NOT NULL DEFAULT 0,
    low_stock_at REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('customer','product')),
    entity_id INTEGER NOT NULL,
    alias TEXT NOT NULL COLLATE NOCASE
  );
  CREATE UNIQUE INDEX aliases_type_alias ON aliases(entity_type, alias);
  CREATE TABLE entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('sale','purchase','payment','return')),
    customer_id INTEGER REFERENCES customers(id),
    staff_id INTEGER NOT NULL REFERENCES staff(id),
    total_paise INTEGER NOT NULL, paid_paise INTEGER NOT NULL, pending_paise INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','reversed')),
    reverses_entry_id INTEGER REFERENCES entries(id),
    redo_of_entry_id INTEGER REFERENCES entries(id),
    edit_of_entry_id INTEGER REFERENCES entries(id),
    adjustment INTEGER NOT NULL DEFAULT 0,
    raw_transcript TEXT, parsed_json TEXT, corrections_json TEXT,
    source TEXT NOT NULL CHECK (source IN ('voice','manual')),
    idempotency_key TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX entries_created ON entries(created_at);
  CREATE INDEX entries_customer ON entries(customer_id);
  CREATE UNIQUE INDEX entries_one_reversal ON entries(reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;
  CREATE UNIQUE INDEX entries_one_redo ON entries(redo_of_entry_id) WHERE redo_of_entry_id IS NOT NULL;
  CREATE TABLE entry_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id INTEGER NOT NULL REFERENCES entries(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty REAL NOT NULL, rate_paise INTEGER NOT NULL, line_total_paise INTEGER NOT NULL
  );
  CREATE INDEX entry_items_entry ON entry_items(entry_id);
  CREATE TABLE customer_balances (
    customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
    balance_paise INTEGER NOT NULL DEFAULT 0
  );

  -- Enforce "history is append-only" in the database itself, not just in code.
  CREATE TRIGGER entries_append_only
  BEFORE UPDATE OF type, customer_id, staff_id, total_paise, paid_paise, pending_paise, created_at ON entries
  BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
  CREATE TRIGGER entries_no_delete BEFORE DELETE ON entries
  BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
  CREATE TRIGGER entry_items_no_update BEFORE UPDATE ON entry_items
  BEGIN SELECT RAISE(ABORT, 'entry items are append-only'); END;
  CREATE TRIGGER entry_items_no_delete BEFORE DELETE ON entry_items
  BEGIN SELECT RAISE(ABORT, 'entry items are append-only'); END;
  `,
  // Sign-in no longer uses a PIN.
  'ALTER TABLE staff DROP COLUMN pin_hash;',
];

export function migrate(sqlite: Database.Database): void {
  const current = sqlite.pragma('user_version', { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version++) {
    sqlite.transaction(() => {
      sqlite.exec(MIGRATIONS[version]);
      sqlite.pragma(`user_version = ${version + 1}`);
    })();
  }
}
