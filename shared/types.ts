/** Types shared by the server and the web app (the API contract). */

export type Lang = 'te' | 'hi' | 'en';
export type SpokenLang = Lang | 'mixed';
export type EntryType = 'sale' | 'purchase' | 'payment' | 'return';
export type PaymentHint = 'half_credit' | 'full_credit' | 'full_paid' | 'amount' | 'none';
export type Role = 'owner' | 'staff';
export type EntityType = 'customer' | 'product';
export type QueryType =
  | 'credit_given_today'
  | 'customer_balance'
  | 'stock_level'
  | 'sales_today'
  | 'payments_today';

export const UNITS = ['piece', 'saree', 'meter', 'kg', 'gram', 'litre', 'dozen', 'box', 'bundle'] as const;
export type Unit = (typeof UNITS)[number];

export interface Health {
  ok: boolean;
  llm: boolean;
  stt: boolean;
  tts: string;
  sttProvider: string;
  llmModel: string | null;
}

export interface Staff {
  id: number;
  name: string;
  role: Role;
  active: boolean;
}

export interface Shop {
  name: string;
  owner_name: string;
  default_lang: Lang;
}

export interface Customer {
  id: number;
  name: string;
  phone: string | null;
  lang: Lang;
  aliases: string[];
  balance_paise: number;
}

export interface Product {
  id: number;
  name: string;
  unit: string;
  default_rate_paise: number;
  stock_qty: number;
  low_stock_at: number;
  aliases: string[];
  low: boolean;
}

export interface NewCustomerInput {
  name: string;
  phone?: string | null;
  lang: Lang;
}

export interface NewProductInput {
  name: string;
  unit: string;
  default_rate_paise: number;
  stock_qty: number;
  low_stock_at: number;
}

export interface MatchCandidate {
  id: number;
  name: string;
  score: number;
}

export type RefStatus = 'matched' | 'ambiguous' | 'unknown' | 'new';

/** A spoken name and what it resolved to. `new` carries a user-confirmed new record. */
export interface EntityRef<N = NewCustomerInput | NewProductInput> {
  status: RefStatus;
  id?: number;
  name: string;
  spoken: string;
  candidates: MatchCandidate[];
  suggestions: MatchCandidate[];
  alias_offer?: string;
  new?: N;
}

export interface Correction {
  field: string;
  from: string | number | null;
  to: string | number | null;
  cue: string;
}

/** What the client (voice parser or manual form) asks the server to price. */
export interface DraftInput {
  type: EntryType;
  language: SpokenLang;
  customer: EntityRef<NewCustomerInput> | null;
  items: DraftItemInput[];
  payment_hint: PaymentHint;
  /** Used for payment_hint "amount" and for payment entries. */
  paid_paise: number | null;
  /** A total the speaker actually said, only used to warn about mismatches. */
  spoken_total_paise: number | null;
  corrections: Correction[];
}

export interface DraftItemInput {
  product: EntityRef<NewProductInput>;
  qty: number;
  unit: string | null;
  rate_paise: number | null;
}

export interface DraftItem extends DraftItemInput {
  rate_paise: number;
  rate_source: 'spoken' | 'default' | 'missing';
  unit: string;
  line_total_paise: number;
}

export interface Warning {
  code:
    | 'total_mismatch'
    | 'low_stock'
    | 'stock_short'
    | 'assumed_paid'
    | 'assumed_no_refund'
    | 'default_rate'
    | 'missing_rate'
    | 'unit_mismatch'
    | 'overpaid';
  message: string;
}

export interface Speakable {
  /** Romanized text: always shown on screen, spoken by fallback voices. */
  text: string;
  /** Native-script text for a voice that exactly matches `lang`. */
  native: string;
  lang: Lang;
}

export interface Draft extends Omit<DraftInput, 'items'> {
  items: DraftItem[];
  total_paise: number;
  paid_paise: number;
  pending_paise: number;
  warnings: Warning[];
  readback: Speakable;
  /** The first unresolved name, as a question to ask before confirming. */
  followup: { target: 'customer' | number; question: Speakable } | null;
  /** Why the entry cannot be confirmed yet (empty when it is ready). */
  problems: string[];
}

export interface QueryResult {
  query_type: QueryType;
  language: SpokenLang;
  answer: Speakable | null;
  value_paise?: number;
  qty?: number;
  unit?: string;
  low?: boolean;
  /** Set when the customer or product name must be picked first. */
  needs?: { entity: EntityType; ref: EntityRef; question: Speakable };
}

export type ParseResponse =
  /** `input` is what the client edits and re-prices; `draft` is the server's pricing of it. */
  | { kind: 'draft'; draft: Draft; input: DraftInput }
  | { kind: 'query'; result: QueryResult }
  | { kind: 'repeat'; message: string }
  | { kind: 'manual'; message: string; prefill: DraftInput | null };

export interface CommitRequest {
  idempotency_key: string;
  type: EntryType;
  customer: { id: number } | { new: NewCustomerInput } | null;
  items: Array<{
    product: { id: number } | { new: NewProductInput };
    qty: number;
    rate_paise: number;
  }>;
  /** Money handed over now: paid by a customer, or refunded to them on a return. */
  paid_paise: number;
  source: 'voice' | 'manual';
  raw_transcript?: string | null;
  parsed?: unknown;
  corrections?: Correction[];
  allow_negative?: boolean;
  /** Edit = reverse this entry and record the new one, atomically. */
  replaces_entry_id?: number | null;
  /** Stock adjustment (recorded as a purchase entry; qty may be negative). */
  adjustment?: boolean;
}

export interface EntryItem {
  product_id: number;
  name: string;
  unit: string;
  qty: number;
  rate_paise: number;
  line_total_paise: number;
}

export interface Entry {
  id: number;
  type: EntryType;
  customer_id: number | null;
  customer_name: string | null;
  staff_id: number;
  staff_name: string;
  total_paise: number;
  paid_paise: number;
  pending_paise: number;
  status: 'active' | 'reversed';
  reverses_entry_id: number | null;
  redo_of_entry_id: number | null;
  edit_of_entry_id: number | null;
  reversed_by_id: number | null;
  redone_by_id: number | null;
  adjustment: boolean;
  raw_transcript: string | null;
  corrections: Correction[];
  source: 'voice' | 'manual';
  created_at: number;
  items: EntryItem[];
  /** Signed effect of this row on the customer's balance. */
  balance_effect_paise: number;
  can_undo: boolean;
  can_redo: boolean;
}

export interface WhatsAppMessage {
  phone: string | null;
  message: string;
  url: string | null;
}

export interface CommitResponse {
  entry: Entry;
  duplicate: boolean;
  whatsapp: WhatsAppMessage | null;
}

export interface Ledger {
  customer: Customer;
  entries: Array<Entry & { running_balance_paise: number }>;
  statement: WhatsAppMessage;
}

export interface Summary {
  date: string;
  sales_paise: number;
  credit_paise: number;
  payments_paise: number;
  cash_sales_paise: number;
  returns_paise: number;
  purchases_paise: number;
  entry_count: number;
  top_customers: Array<{ id: number; name: string; sales_paise: number }>;
  low_stock: Product[];
}
