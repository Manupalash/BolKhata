/** Turns a parsed or hand-typed DraftInput into a priced Draft. All arithmetic happens here. */
import { lineTotal, roundQty } from '../../../shared/money';
import type { Draft, DraftInput, DraftItem, DraftItemInput, Product, Warning } from '../../../shared/types';
import type { Db } from '../db/client';
import { listCustomers, listProducts } from './catalog';
import { aliasOffer } from './match';
import { draftReadback, newRecordQuestion, rupees, whichQuestion } from './readback';

const PIECE_LIKE = new Set(['piece', 'saree']);

function priceItem(item: DraftItemInput, product: Product | undefined, warnings: Warning[]): DraftItem {
  const record = product ?? (item.product.status === 'new' ? item.product.new : undefined);
  const name = record?.name ?? item.product.name;
  let qty = item.qty;
  const unit = record?.unit ?? item.unit ?? '';

  if (item.unit && record && item.unit !== record.unit) {
    if (item.unit === 'gram' && record.unit === 'kg') qty = roundQty(qty / 1000);
    else if (item.unit === 'kg' && record.unit === 'gram') qty = roundQty(qty * 1000);
    else if (!(PIECE_LIKE.has(item.unit) && PIECE_LIKE.has(record.unit))) {
      warnings.push({ code: 'unit_mismatch', message: `${name} is sold per ${record.unit}, but you said ${item.unit}. Check the quantity.` });
    }
  }

  let rate = item.rate_paise;
  let rate_source: DraftItem['rate_source'] = 'spoken';
  if (rate === null) {
    if (record && record.default_rate_paise > 0) {
      rate = record.default_rate_paise;
      rate_source = 'default';
      warnings.push({ code: 'default_rate', message: `No rate given for ${name}: using the saved rate ${rupees(rate)}.` });
    } else {
      rate = 0;
      rate_source = 'missing';
      warnings.push({ code: 'missing_rate', message: `No rate for ${name}. Tap Edit to enter it.` });
    }
  }
  return { ...item, qty, unit, rate_paise: rate, rate_source, line_total_paise: lineTotal(qty, rate) };
}

export function buildDraft(db: Db, input: DraftInput): Draft {
  const customers = listCustomers(db);
  const products = listProducts(db);
  const warnings: Warning[] = [];
  const problems: string[] = [];

  let customer = input.type === 'purchase' ? null : input.customer;
  if (customer?.status === 'matched') {
    const found = customers.find((c) => c.id === customer!.id);
    customer = found
      ? { ...customer, name: found.name, alias_offer: aliasOffer(customer.spoken, found.id, customers) }
      : { ...customer, status: 'unknown', id: undefined };
  }

  const items = (input.type === 'payment' ? [] : input.items).map((raw) => {
    let ref = raw.product;
    let product: Product | undefined;
    if (ref.status === 'matched') {
      product = products.find((p) => p.id === ref.id);
      ref = product
        ? { ...ref, name: product.name, alias_offer: aliasOffer(ref.spoken, product.id, products) }
        : { ...ref, status: 'unknown', id: undefined };
    }
    return priceItem({ ...raw, product: ref }, product, warnings);
  });

  const itemTotal = items.reduce((sum, i) => sum + i.line_total_paise, 0);
  const total = input.type === 'payment' ? Math.max(0, input.paid_paise ?? 0) : itemTotal;

  let paid: number;
  let hint = input.payment_hint;
  if (input.type === 'payment' || input.type === 'purchase') paid = total;
  else if (hint === 'full_paid') paid = total;
  else if (hint === 'full_credit') paid = 0;
  else if (hint === 'half_credit') paid = Math.round(total / 2);
  else if (hint === 'amount' && input.paid_paise !== null) {
    paid = Math.max(0, Math.min(input.paid_paise, total));
    if (input.paid_paise > total) {
      warnings.push({ code: 'overpaid', message: `${rupees(input.paid_paise)} is more than the total. Recorded ${rupees(total)}; add the rest as a separate payment.` });
    }
  } else if (input.type === 'return') {
    hint = 'none';
    paid = 0;
    warnings.push({ code: 'assumed_no_refund', message: 'No cash refund: the whole amount reduces what the customer owes.' });
  } else {
    hint = 'none';
    paid = total;
    warnings.push({ code: 'assumed_paid', message: 'No payment mentioned: assumed FULLY PAID.' });
  }
  const pending = total - paid;

  // The computed total always wins over whatever total was spoken.
  if (input.type !== 'payment' && input.spoken_total_paise !== null && input.spoken_total_paise !== total) {
    warnings.unshift({ code: 'total_mismatch', message: `You said ${rupees(input.spoken_total_paise)}, but the items add up to ${rupees(total)}. Using ${rupees(total)}.` });
  }

  if (input.type === 'sale') {
    for (const p of products) {
      const sold = items.filter((i) => i.product.id === p.id && i.product.status === 'matched').reduce((s, i) => s + i.qty, 0);
      if (!sold) continue;
      const left = roundQty(p.stock_qty - sold);
      if (left < 0) warnings.push({ code: 'stock_short', message: `Only ${p.stock_qty} ${p.unit} of ${p.name} in stock.` });
      else if (left <= p.low_stock_at) warnings.push({ code: 'low_stock', message: `Low stock: ${left} ${p.unit} of ${p.name} will be left.` });
    }
  }

  const unresolved = (status: string) => status === 'ambiguous' || status === 'unknown';
  if (customer && unresolved(customer.status)) problems.push(`Pick the customer for "${customer.spoken}"`);
  if (!customer && (input.type === 'payment' || input.type === 'return' ? input.type === 'payment' || pending > 0 : pending > 0)) {
    problems.push('Choose a customer');
  }
  if (input.type !== 'payment' && !items.length) problems.push('Add at least one item');
  for (const i of items) {
    if (unresolved(i.product.status)) problems.push(`Pick the product for "${i.product.spoken}"`);
    if (!(i.qty > 0)) problems.push(`Enter a quantity for ${i.product.name}`);
    if (i.rate_source === 'missing') problems.push(`Enter a rate for ${i.product.name}`);
  }
  if (input.type === 'payment' && total <= 0) problems.push('Enter the payment amount');

  const view = { type: input.type, language: input.language, customer, items, total_paise: total, paid_paise: paid, pending_paise: pending };
  let followup: Draft['followup'] = null;
  const pendingRef = [
    ...(customer ? [{ target: 'customer' as const, ref: customer, kind: 'customer' as const }] : []),
    ...items.map((i, index) => ({ target: index, ref: i.product, kind: 'product' as const })),
  ].find((r) => unresolved(r.ref.status));
  if (pendingRef) {
    const { ref, kind, target } = pendingRef;
    followup = {
      target,
      question: ref.status === 'ambiguous'
        ? whichQuestion(ref.candidates.map((c) => c.name), input.language)
        : newRecordQuestion(ref.name, kind, input.language),
    };
  }

  return {
    ...input,
    ...view,
    payment_hint: hint,
    warnings,
    problems,
    followup,
    readback: draftReadback(view),
  };
}
