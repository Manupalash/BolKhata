/** Voice pipeline: speech-to-text, parsing, pricing, name matching, queries and TTS. */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { EntityRef, ParseResponse } from '../../../shared/types';
import { buildDraft } from '../services/draft';
import { listCustomers, listProducts } from '../services/catalog';
import { toDraftInput, resolveRef } from '../services/interpret';
import { rank, resolveName, type MatchRecord } from '../services/match';
import { parseTranscript } from '../services/llm';
import { correctionSchema } from '../services/parseSchema';
import { answerQuery } from '../services/reports';
import {
  body, langSchema, newCustomerSchema, newProductSchema, paiseSchema, text, type AppEnv, type Deps,
} from './common';

const candidate = z.object({ id: z.number().int(), name: z.string(), score: z.number() });
const refBase = {
  status: z.enum(['matched', 'ambiguous', 'unknown', 'new']),
  id: z.number().int().optional(),
  name: z.string().max(120),
  spoken: z.string().max(200),
  candidates: z.array(candidate).max(10).default([]),
  suggestions: z.array(candidate).max(10).default([]),
  alias_offer: z.string().optional(),
};

export const draftInputSchema = z.object({
  type: z.enum(['sale', 'purchase', 'payment', 'return']),
  language: z.enum(['te', 'hi', 'en', 'mixed']),
  customer: z.object({ ...refBase, new: newCustomerSchema.optional() }).nullable(),
  items: z.array(z.object({
    product: z.object({ ...refBase, new: newProductSchema.optional() }),
    qty: z.number().min(0).max(1e9),
    unit: z.string().max(20).nullable(),
    rate_paise: paiseSchema.nullable(),
  })).max(30),
  payment_hint: z.enum(['half_credit', 'full_credit', 'full_paid', 'amount', 'none']),
  paid_paise: paiseSchema.nullable(),
  spoken_total_paise: paiseSchema.nullable(),
  corrections: z.array(correctionSchema).max(30),
});

const entityType = z.enum(['customer', 'product']);

export function aiRoutes({ db, config, llm, stt, tts }: Deps) {
  const r = new Hono<AppEnv>();
  const records = (type: 'customer' | 'product') => (type === 'customer' ? listCustomers(db) : listProducts(db));

  r.post('/stt', bodyLimit({ maxSize: 10 * 1024 * 1024 }), async (c) => {
    if (!stt) {
      return c.json({ error: 'Speech-to-text key not set. Use browser voice or type the sentence.', code: 'STT_KEY_NOT_SET' }, 503);
    }
    const form = await c.req.parseBody();
    const audio = form['audio'];
    if (!(audio instanceof File) || audio.size === 0) {
      return c.json({ error: 'No audio received', code: 'BAD_REQUEST' }, 400);
    }
    const hints = [...listCustomers(db), ...listProducts(db)].map((x) => x.name);
    return c.json({ transcript: await stt.transcribe(audio, audio.name || 'speech.webm', hints) });
  });

  r.post('/parse', async (c) => {
    const { transcript } = await body(c, z.object({ transcript: text(1000) }));
    if (!llm) {
      return c.json({ error: 'AI key not set: voice parsing disabled. Use manual entry.', code: 'LLM_KEY_NOT_SET' }, 503);
    }
    const customers = listCustomers(db);
    const products = listProducts(db);
    const outcome = await parseTranscript(llm, transcript, customers, products);
    let response: ParseResponse;
    if (!outcome.ok) {
      response = {
        kind: 'manual',
        message: 'I could not understand that fully. Please check and complete the form.',
        prefill: outcome.partial ? toDraftInput(db, outcome.partial, config.fuzzyThreshold) : null,
      };
    } else if (outcome.data.intent === 'unknown') {
      response = { kind: 'repeat', message: 'I did not catch an entry or a question. Please say it again.' };
    } else if (outcome.data.intent === 'query') {
      const q = outcome.data;
      const name = q.query_type === 'customer_balance' ? q.customer : q.query_type === 'stock_level' ? q.product : null;
      const ref = name
        ? resolveRef(name, q.query_type === 'stock_level' ? products : customers, config.fuzzyThreshold)
        : null;
      response = { kind: 'query', result: answerQuery(db, q.query_type, q.language, ref) };
    } else {
      const input = toDraftInput(db, outcome.data, config.fuzzyThreshold);
      response = { kind: 'draft', input, draft: buildDraft(db, input) };
    }
    return c.json(response);
  });

  // Re-prices a draft after a name pick or a manual edit. Needs no AI key.
  r.post('/draft', async (c) => c.json(buildDraft(db, await body(c, draftInputSchema))));

  // Matches a spoken reply ("Ramesh Reddy") against all records, or just the offered ones.
  r.post('/match', async (c) => {
    const input = await body(
      c,
      z.object({ entity_type: entityType, text: text(200), candidate_ids: z.array(z.number().int()).optional() }),
    );
    let list: MatchRecord[] = records(input.entity_type);
    if (input.candidate_ids) list = list.filter((x) => input.candidate_ids!.includes(x.id));
    const match = resolveName(input.text, input.text, list, config.fuzzyThreshold);
    return c.json({ match, ranked: rank([input.text], list).slice(0, 5) });
  });

  // Answers a query once the customer or product has been tapped.
  r.post('/query', async (c) => {
    const input = await body(c, z.object({
      query_type: z.enum(['credit_given_today', 'customer_balance', 'stock_level', 'sales_today', 'payments_today']),
      language: z.enum(['te', 'hi', 'en', 'mixed']),
      entity_id: z.number().int().optional(),
    }));
    const ref: EntityRef | null = input.entity_id
      ? { status: 'matched', id: input.entity_id, name: '', spoken: '', candidates: [], suggestions: [] }
      : null;
    return c.json(answerQuery(db, input.query_type, input.language, ref));
  });

  r.post('/tts', async (c) => {
    const input = await body(c, z.object({ text: text(2000), lang: langSchema }));
    if (!tts) return c.json({ error: 'Server voice not configured', code: 'TTS_KEY_NOT_SET' }, 503);
    return c.json(await tts.synthesize(input.text, input.lang));
  });

  return r;
}
