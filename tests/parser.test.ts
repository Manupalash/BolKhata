/**
 * Parser fixtures. The offline part runs always: each expected JSON is replayed through
 * the Zod contract, name matching and server arithmetic. The live part calls your real
 * LLM and runs only when LLM_API_KEY is set:  LLM_API_KEY=... npm run test:parser
 */
import { describe, expect, it } from 'vitest';
import type { Draft, QueryResult } from '../shared/types';
import { loadConfig } from '../server/src/config';
import { EXAMPLE_COUNT, PROMPT_EXAMPLES } from '../server/src/prompts/parse';
import { buildDraft } from '../server/src/services/draft';
import { listCustomers, listProducts } from '../server/src/services/catalog';
import { toDraftInput, resolveRef } from '../server/src/services/interpret';
import { createLlmClient, parseTranscript, type LlmClient } from '../server/src/services/llm';
import { parseSchema, type Parsed } from '../server/src/services/parseSchema';
import { answerQuery } from '../server/src/services/reports';
import { freshDb } from './helpers';
import utterances from './utterances.json';

interface Fixture {
  id: string;
  text: string;
  expected: Record<string, any>;
  resolved?: {
    customer?: string | null; candidates?: string[]; products?: string[];
    total?: number; paid?: number; pending?: number; stock_change?: Record<string, number>;
  };
}
const fixtures = utterances as Fixture[];
const t = freshDb();

describe('prompt', () => {
  it('has at least 10 few-shot examples, all valid, none copied from the fixtures', () => {
    expect(EXAMPLE_COUNT).toBeGreaterThanOrEqual(10);
    for (const [input, output] of PROMPT_EXAMPLES) {
      expect(parseSchema.safeParse(output).error, input).toBeUndefined();
      expect(fixtures.map((f) => f.text)).not.toContain(input);
    }
  });
});

describe('fixtures: contract, matching and server arithmetic', () => {
  it('has at least 15 sentences', () => expect(fixtures.length).toBeGreaterThanOrEqual(15));

  it.each(fixtures)('$id', ({ expected, resolved }) => {
    const parsed = parseSchema.parse(expected);
    if (parsed.intent === 'query') {
      const isStock = parsed.query_type === 'stock_level';
      const name = isStock ? parsed.product : parsed.customer;
      const ref = name ? resolveRef(name, isStock ? listProducts(t.db) : listCustomers(t.db), 0.75) : null;
      const result: QueryResult = answerQuery(t.db, parsed.query_type, parsed.language, ref);
      expect(result.needs).toBeUndefined();
      expect(result.answer?.text).toBeTruthy();
      if (resolved?.customer) expect(result.answer!.text).toContain(resolved.customer);
      if (resolved?.products) expect(result.answer!.text).toContain(resolved.products[0]);
      return;
    }
    if (parsed.intent !== 'transaction') return;
    const draft: Draft = buildDraft(t.db, toDraftInput(t.db, parsed, 0.75));
    const r = resolved!;
    if (r.customer === null) expect(draft.customer).toBeNull();
    else if (r.customer === 'ambiguous' || r.customer === 'unknown') {
      expect(draft.customer?.status).toBe(r.customer);
      expect(draft.followup?.target).toBe('customer');
      if (r.candidates) expect(draft.customer!.candidates.map((c) => c.name).sort()).toEqual(r.candidates);
    } else expect(draft.customer).toMatchObject({ status: 'matched', name: r.customer });
    expect(draft.items.map((i) => i.product.name)).toEqual(r.products);
    expect([draft.total_paise, draft.paid_paise, draft.pending_paise]).toEqual([r.total! * 100, r.paid! * 100, r.pending! * 100]);
    expect(draft.corrections).toEqual(parsed.corrections_applied);
    expect(draft.readback.text.length).toBeGreaterThan(10);
  });

  it('warns and uses the computed total when the spoken total disagrees', () => {
    const draft = buildDraft(t.db, toDraftInput(t.db, parseSchema.parse({
      intent: 'transaction', type: 'sale', language: 'hi', customer: { spoken: 'RK', normalized: 'RK' },
      items: [{ spoken: 'soap', normalized: 'Soap', qty: 2, rate: 360 }], spoken_total: 800, payment_hint: 'none',
    }) as Extract<Parsed, { intent: 'transaction' }>, 0.75));
    expect(draft.total_paise).toBe(72_000);
    expect(draft.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['total_mismatch', 'assumed_paid']));
  });
});

describe('validation retry', () => {
  const good = JSON.stringify(fixtures[0].expected);
  const scripted = (...replies: string[]) => {
    const seen: string[] = [];
    const llm: LlmClient = {
      async complete(messages) {
        seen.push(messages.at(-1)!.content);
        return replies[seen.length - 1];
      },
    };
    return { llm, seen };
  };

  it('retries once and tells the model what was wrong', async () => {
    const { llm, seen } = scripted('{"intent":"transaction"}', good);
    await expect(parseTranscript(llm, 'x', [], [])).resolves.toMatchObject({ ok: true });
    expect(seen[1]).toContain('failed validation');
  });

  it('after two failures, keeps the valid fields for the manual form', async () => {
    const bad = JSON.stringify({ intent: 'transaction', type: 'sale', customer: { spoken: 'RK', normalized: 'RK' }, items: [{ spoken: 'soap', normalized: 'Soap', qty: -1 }] });
    const { llm, seen } = scripted(bad, 'not json');
    const outcome = await parseTranscript(llm, 'x', [], []);
    expect(seen).toHaveLength(2);
    expect(outcome).toMatchObject({ ok: false, partial: { customer: { normalized: 'RK' }, items: [{ normalized: 'Soap', qty: 1 }] } });
  });
});

const config = loadConfig();
const live = createLlmClient(config);

describe.skipIf(!live)(`live LLM (${config.llm.model})`, () => {
  const normal = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  it.each(fixtures)('$id: $text', async ({ text, expected }) => {
    const outcome = await parseTranscript(live!, text, listCustomers(t.db), listProducts(t.db));
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const actual = outcome.data as Record<string, any>;
    expect(actual.intent).toBe(expected.intent);
    if (expected.intent === 'query') {
      expect(actual.query_type).toBe(expected.query_type);
      return;
    }
    if (expected.intent !== 'transaction') return;
    // Compare what ends up in the ledger, after server matching and arithmetic.
    const price = (p: unknown) => buildDraft(t.db, toDraftInput(t.db, p as never, config.fuzzyThreshold));
    const [got, want] = [price(actual), price(parseSchema.parse(expected))];
    const view = (d: Draft) => ({
      type: d.type,
      customer: d.customer ? [d.customer.status, d.customer.id ?? normal(d.customer.name).slice(0, 4)] : null,
      items: d.items.map((i) => [i.product.id ?? normal(i.product.name), i.qty, i.rate_paise]),
      money: [d.total_paise, d.paid_paise, d.pending_paise],
      corrections: d.corrections.map((c) => [Number(c.from) || 0, Number(c.to) || 0]),
    });
    expect(view(got)).toEqual(view(want));
  }, 30_000);
});
