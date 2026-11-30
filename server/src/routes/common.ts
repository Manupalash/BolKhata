import type { Context } from 'hono';
import { z } from 'zod';
import type { Staff } from '../../../shared/types';
import type { Config } from '../config';
import type { Db } from '../db/client';
import type { Auth } from '../services/auth';
import { LedgerError } from '../services/ledger';
import type { LlmClient } from '../services/llm';
import type { SttProvider } from '../services/stt';
import type { TtsProvider } from '../services/tts';

export interface Deps {
  db: Db;
  config: Config;
  auth: Auth;
  llm: LlmClient | null;
  stt: SttProvider | null;
  tts: TtsProvider | null;
}

export type AppEnv = { Variables: { staff: Staff; token: string } };

/** Parses and validates a JSON body; a ZodError becomes a 400 in the error handler. */
export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  const raw = await c.req.json().catch(() => {
    throw new LedgerError('BAD_REQUEST', 'Send a JSON body');
  });
  return schema.parse(raw);
}

export function requireOwner(c: Context<AppEnv>): void {
  if (c.get('staff').role !== 'owner') throw new LedgerError('FORBIDDEN', 'Only the owner can do this', 403);
}

export function idParam(c: Context): number {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) throw new LedgerError('BAD_REQUEST', 'Invalid id');
  return id;
}

export const text = (max = 120) => z.string().trim().min(1).max(max);
export const langSchema = z.enum(['te', 'hi', 'en']);
export const phoneSchema = z.string().trim().max(20).regex(/^[+\d\s-]*$/, 'Phone can contain only digits');
export const paiseSchema = z.number().int().min(0).max(1e12);

export const newCustomerSchema = z.object({
  name: text(),
  phone: phoneSchema.nullish(),
  lang: langSchema,
});

export const newProductSchema = z.object({
  name: text(),
  unit: text(20),
  default_rate_paise: paiseSchema,
  stock_qty: z.number().min(0).max(1e9),
  low_stock_at: z.number().min(0).max(1e9),
});
