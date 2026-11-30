/** Validated LLM output -> DraftInput, with names resolved against the database. */
import { rupeesToPaise } from '../../../shared/money';
import { UNITS, type DraftInput, type EntityRef, type NewCustomerInput, type NewProductInput } from '../../../shared/types';
import type { Db } from '../db/client';
import { listCustomers, listProducts } from './catalog';
import { resolveName, type MatchRecord } from './match';
import type { ParsedTransaction } from './parseSchema';

const UNIT_WORDS: Record<string, string> = {
  kilo: 'kg', kilos: 'kg', kgs: 'kg', grams: 'gram', gm: 'gram', pieces: 'piece', pcs: 'piece', sarees: 'saree',
  meters: 'meter', metre: 'meter', litres: 'litre', liter: 'litre', liters: 'litre', boxes: 'box', bundles: 'bundle', dozens: 'dozen',
};

function cleanUnit(unit: string | null): string | null {
  if (!unit) return null;
  const u = UNIT_WORDS[unit.toLowerCase()] ?? unit.toLowerCase();
  return (UNITS as readonly string[]).includes(u) ? u : null;
}

export function resolveRef<N = NewCustomerInput | NewProductInput>(
  name: { spoken: string; normalized: string },
  records: MatchRecord[],
  threshold: number,
): EntityRef<N> {
  return resolveName(name.spoken, name.normalized, records, threshold) as unknown as EntityRef<N>;
}

export function toDraftInput(db: Db, parsed: ParsedTransaction, threshold: number): DraftInput {
  const customers = listCustomers(db);
  const products = listProducts(db);
  const paise = (n: number | null) => (n === null ? null : rupeesToPaise(n));
  return {
    type: parsed.type,
    language: parsed.language,
    customer: parsed.type !== 'purchase' && parsed.customer
      ? resolveRef<NewCustomerInput>(parsed.customer, customers, threshold)
      : null,
    items: parsed.type === 'payment' ? [] : parsed.items.map((i) => ({
      product: resolveRef<NewProductInput>(i, products, threshold),
      qty: i.qty,
      unit: cleanUnit(i.unit),
      rate_paise: paise(i.rate),
    })),
    payment_hint: parsed.payment_hint,
    paid_paise: paise(parsed.type === 'payment' ? (parsed.paid ?? parsed.total) : parsed.paid),
    spoken_total_paise: paise(parsed.spoken_total),
    corrections: parsed.corrections_applied,
  };
}
