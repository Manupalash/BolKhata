/** Customer confirmations from fixed templates in the customer's language (never from the LLM). */
import { formatPaise as rs } from '../../../shared/money';
import type { Customer, Entry, Lang, Shop, WhatsAppMessage } from '../../../shared/types';
import { istDate } from './time';

/** Indian 10-digit mobile numbers get the 91 country code that wa.me requires. */
export function waPhone(phone: string | null): string | null {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) return `91${digits}`;
  return digits.length > 10 && digits.length <= 15 ? digits : null;
}

function link(phone: string | null, message: string): WhatsAppMessage {
  const number = waPhone(phone);
  return { phone, message, url: number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : null };
}

const L: Record<Lang, {
  hello: (n: string) => string; today: string; paid: string; pending: string; total: string;
  payment: (a: string) => string; returned: string; refunded: string; statement: string; advance: string;
}> = {
  hi: {
    hello: (n) => `Namaste ${n} ji,`, today: 'aaj', paid: 'Diya', pending: 'Baaki', total: 'Kul baaki',
    payment: (a) => `${a} mila. Dhanyavaad.`, returned: 'wapas mila', refunded: 'Paise wapas',
    statement: 'aapka hisaab:', advance: 'Aapka jama',
  },
  te: {
    hello: (n) => `Namaskaram ${n} garu,`, today: 'ee roju', paid: 'Ichindi', pending: 'Baaki', total: 'Motham baaki',
    payment: (a) => `${a} andindi. Dhanyavadalu.`, returned: 'return andindi', refunded: 'Tirigi ichina dabbu',
    statement: 'mee khata:', advance: 'Mee advance',
  },
  en: {
    hello: (n) => `Hello ${n},`, today: 'today', paid: 'Paid', pending: 'Pending', total: 'Total due',
    payment: (a) => `we received ${a}. Thank you.`, returned: 'returned', refunded: 'Refunded',
    statement: 'your account:', advance: 'Your advance',
  },
};

function totalLine(t: (typeof L)['en'], balance: number): string {
  return balance < 0 ? `${t.advance}: ${rs(-balance)}.` : `${t.total}: ${rs(balance)}.`;
}

export function entryMessage(entry: Entry, customer: Customer, shop: Shop): WhatsAppMessage {
  const t = L[customer.lang];
  const items = entry.items.map((i) => `${i.qty} ${i.unit} ${i.name} ${rs(i.line_total_paise)}`).join(', ');
  const parts = [t.hello(customer.name)];
  if (entry.type === 'payment') parts.push(t.payment(rs(entry.paid_paise)));
  else if (entry.type === 'return') {
    parts.push(`${t.today} ${items} ${t.returned}.`);
    if (entry.paid_paise > 0) parts.push(`${t.refunded}: ${rs(entry.paid_paise)}.`);
  } else {
    parts.push(`${t.today} ${items}.`, `${t.paid}: ${rs(entry.paid_paise)}.`, `${t.pending}: ${rs(entry.pending_paise)}.`);
  }
  parts.push(totalLine(t, customer.balance_paise), `— ${shop.name}`);
  return link(customer.phone, parts.join(' '));
}

/** `entries` oldest first; only live rows are listed (undone pairs cancel out). */
export function statementMessage(entries: Entry[], customer: Customer, shop: Shop): WhatsAppMessage {
  const t = L[customer.lang];
  const recent = entries.filter((e) => e.status === 'active' && !e.reverses_entry_id).slice(-8);
  const rows = recent.map((e) => {
    const sign = e.balance_effect_paise < 0 ? '-' : '+';
    return `${istDate(e.created_at)} · ${e.type} ${rs(e.total_paise)} (${t.pending} ${sign}${rs(Math.abs(e.balance_effect_paise))})`;
  });
  const message = [`${t.hello(customer.name)} ${t.statement}`, ...rows, totalLine(t, customer.balance_paise), `— ${shop.name}`].join('\n');
  return link(customer.phone, message);
}
