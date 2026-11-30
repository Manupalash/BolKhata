/** Summaries and spoken-query answers come from SQL over the ledger, never from the LLM. */
import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import type { EntityRef, QueryResult, QueryType, SpokenLang, Summary } from '../../../shared/types';
import type { Db } from '../db/client';
import { customers, entries } from '../db/schema';
import { listCustomers, listProducts } from './catalog';
import { readLang, speakable, whichQuestion } from './readback';
import { istDate, istDayRange } from './time';

/** Live entries only: undone originals and their reversal rows are both left out. */
function liveBetween(from: number, to: number, staffId?: number) {
  return and(
    eq(entries.status, 'active'),
    isNull(entries.reverses_entry_id),
    gte(entries.created_at, from),
    lt(entries.created_at, to),
    staffId ? eq(entries.staff_id, staffId) : undefined,
  );
}

export function daySummary(db: Db, date: string = istDate(), staffId?: number): Summary {
  const [from, to] = istDayRange(date);
  const sum = (type: string, column: 'total_paise' | 'paid_paise' | 'pending_paise') =>
    sql<number>`COALESCE(SUM(CASE WHEN ${entries.type} = ${type} THEN ${entries[column]} ELSE 0 END), 0)`;
  const totals = db.select({
    sales_paise: sum('sale', 'total_paise'),
    credit_paise: sum('sale', 'pending_paise'),
    cash_sales_paise: sum('sale', 'paid_paise'),
    payments_paise: sum('payment', 'paid_paise'),
    returns_paise: sum('return', 'total_paise'),
    purchases_paise: sum('purchase', 'total_paise'),
    entry_count: sql<number>`COUNT(*)`,
  }).from(entries).where(liveBetween(from, to, staffId)).get()!;

  const spent = sql<number>`SUM(${entries.total_paise})`;
  const top = db.select({ id: customers.id, name: customers.name, sales_paise: spent })
    .from(entries)
    .innerJoin(customers, eq(entries.customer_id, customers.id))
    .where(and(liveBetween(from, to, staffId), eq(entries.type, 'sale')))
    .groupBy(customers.id)
    .orderBy(desc(spent))
    .limit(5)
    .all();

  return { date, ...totals, top_customers: top, low_stock: listProducts(db).filter((p) => p.low) };
}

export function answerQuery(
  db: Db,
  queryType: QueryType,
  language: SpokenLang,
  ref: EntityRef | null,
): QueryResult {
  const lang = readLang(language);
  const base = { query_type: queryType, language };
  const say = (hi: [string, string], te: [string, string], en: string, paise = 0) =>
    speakable(lang, (money, script) => {
      const i = script === 'roman' ? 0 : 1;
      const template = lang === 'hi' ? hi[i] : lang === 'te' ? te[i] : en;
      return template.replace('{m}', money(paise));
    });

  if (queryType === 'customer_balance' || queryType === 'stock_level') {
    const entity = queryType === 'customer_balance' ? ('customer' as const) : ('product' as const);
    const list = entity === 'customer' ? listCustomers(db) : listProducts(db);
    const found = ref?.status === 'matched' ? list.find((r) => r.id === ref.id) : undefined;
    if (!found) {
      const options = ref?.status === 'ambiguous' ? ref.candidates : (ref?.suggestions ?? []);
      const known = options.length ? options : list.slice(0, 3).map((r) => ({ id: r.id, name: r.name, score: 0 }));
      return {
        ...base,
        answer: null,
        needs: {
          entity,
          ref: { ...(ref ?? { spoken: '', name: '', suggestions: [] }), status: 'ambiguous', candidates: known },
          question: whichQuestion(known.map((c) => c.name), language),
        },
      };
    }
    if ('balance_paise' in found) {
      const b = found.balance_paise;
      const n = found.name;
      const answer =
        b > 0 ? say([`${n} ka {m} baaki hai.`, `${n} का {m} बाकी है।`], [`${n} baaki {m}.`, `${n} బాకీ {m}.`], `${n} owes {m}.`, b)
        : b < 0 ? say([`${n} ka {m} jama hai.`, `${n} का {m} जमा है।`], [`${n} advance {m}.`, `${n} అడ్వాన్స్ {m}.`], `${n} has {m} in advance.`, -b)
        : say([`${n} ka kuch baaki nahi hai.`, `${n} का कुछ बाकी नहीं है।`], [`${n} ki baaki ledu.`, `${n} కి బాకీ లేదు.`], `${n} owes nothing.`);
      return { ...base, answer, value_paise: b };
    }
    const { name: n, stock_qty: q, unit: u, low } = found;
    const answer = say(
      [`${n} ${q} ${u} bacha hai.${low ? ' Stock kam hai.' : ''}`, `${n} ${q} ${u} बचा है।${low ? ' स्टॉक कम है।' : ''}`],
      [`${n} ${q} ${u} migilindi.${low ? ' Stock takkuva undi.' : ''}`, `${n} ${q} ${u} మిగిలింది.${low ? ' స్టాక్ తక్కువగా ఉంది.' : ''}`],
      `${q} ${u} of ${n} left.${low ? ' Stock is low.' : ''}`,
    );
    return { ...base, answer, qty: q, unit: u, low };
  }

  const today = daySummary(db);
  if (queryType === 'credit_given_today') {
    const v = today.credit_paise;
    return { ...base, value_paise: v, answer: say(['Aaj {m} udhaar gaya.', 'आज {m} उधार गया।'], ['Ee roju {m} appu icharu.', 'ఈ రోజు {m} అప్పు ఇచ్చారు.'], 'Credit given today is {m}.', v) };
  }
  if (queryType === 'sales_today') {
    const v = today.sales_paise;
    return { ...base, value_paise: v, answer: say(['Aaj {m} ki sale hui.', 'आज {m} की सेल हुई।'], ['Ee roju sales {m}.', 'ఈ రోజు అమ్మకాలు {m}.'], "Today's sales are {m}.", v) };
  }
  const v = today.payments_paise;
  return { ...base, value_paise: v, answer: say(['Aaj {m} payment aaya.', 'आज {m} पेमेंट आया।'], ['Ee roju {m} payment vachindi.', 'ఈ రోజు {m} పేమెంట్ వచ్చింది.'], 'Payments received today are {m}.', v) };
}
