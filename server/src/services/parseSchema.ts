/** The strict JSON contract the LLM must satisfy. */
import { z } from 'zod';

const language = z.enum(['te', 'hi', 'en', 'mixed']).catch('mixed');
const nameSchema = z.object({ spoken: z.string().min(1), normalized: z.string().min(1) });
const amount = z.number().finite().nonnegative().nullable().default(null);

export const itemSchema = nameSchema.extend({
  qty: z.number().finite().positive(),
  unit: z.string().nullable().default(null),
  rate: amount,
});

export const correctionSchema = z.object({
  field: z.string(),
  from: z.union([z.string(), z.number()]).nullable(),
  to: z.union([z.string(), z.number()]).nullable(),
  cue: z.string().default(''),
});

const paymentHint = z.enum(['half_credit', 'full_credit', 'full_paid', 'amount', 'none']);

export const transactionSchema = z.object({
  intent: z.literal('transaction'),
  type: z.enum(['sale', 'purchase', 'payment', 'return']),
  language,
  customer: nameSchema.nullable().default(null),
  items: z.array(itemSchema).max(30).default([]),
  total: amount,
  spoken_total: amount,
  paid: amount,
  pending: z.number().nullable().default(null),
  payment_hint: paymentHint,
  corrections_applied: z.array(correctionSchema).default([]),
  confidence: z.number().min(0).max(1).default(0.5),
});

export const querySchema = z.object({
  intent: z.literal('query'),
  query_type: z.enum(['credit_given_today', 'customer_balance', 'stock_level', 'sales_today', 'payments_today']),
  customer: nameSchema.nullable().default(null),
  product: nameSchema.nullable().default(null),
  language,
});

export const unknownSchema = z.object({ intent: z.literal('unknown'), language: language.default('mixed') });

export const parseSchema = z
  .discriminatedUnion('intent', [transactionSchema, querySchema, unknownSchema])
  .superRefine((p, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (p.intent === 'transaction') {
      if (p.type === 'payment') {
        if (p.items.length) fail('a payment must have no items');
        if (!(p.paid ?? p.total)) fail('a payment needs the paid amount');
      } else if (!p.items.length) fail(`a ${p.type} needs at least one item`);
      if (p.payment_hint === 'amount' && p.paid === null && p.type !== 'payment') {
        fail('payment_hint "amount" needs paid');
      }
    }
    if (p.intent === 'query') {
      if (p.query_type === 'customer_balance' && !p.customer) fail('customer_balance needs a customer');
      if (p.query_type === 'stock_level' && !p.product) fail('stock_level needs a product');
    }
  });

export type Parsed = z.infer<typeof parseSchema>;
export type ParsedTransaction = z.infer<typeof transactionSchema>;

/** Best-effort recovery of the valid fields, used to pre-fill the manual form. */
export function salvage(raw: unknown): ParsedTransaction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const pick = <T>(schema: z.ZodType<T>, value: unknown, fallback: T): T => {
    const result = schema.safeParse(value);
    return result.success ? result.data : fallback;
  };
  const items = (Array.isArray(o.items) ? o.items : []).flatMap((i) => {
    const full = itemSchema.safeParse(i);
    if (full.success) return [full.data];
    const name = nameSchema.safeParse(i);
    return name.success ? [{ ...name.data, qty: 1, unit: null, rate: null }] : [];
  });
  const result: ParsedTransaction = {
    intent: 'transaction',
    type: pick(transactionSchema.shape.type, o.type, 'sale'),
    language: pick(language, o.language, 'mixed'),
    customer: pick(nameSchema.nullable(), o.customer, null),
    items,
    total: null,
    spoken_total: null,
    paid: pick(z.number().nonnegative().nullable(), o.paid, null),
    pending: null,
    payment_hint: pick(paymentHint, o.payment_hint, 'none'),
    corrections_applied: pick(z.array(correctionSchema), o.corrections_applied, []),
    confidence: 0,
  };
  return result.customer || result.items.length ? result : null;
}
