/** HTTP behaviour with no keys configured: the app must work and degrade gracefully. */
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app';
import { loadConfig } from '../server/src/config';
import { createAuth } from '../server/src/services/auth';
import { createLlmClient } from '../server/src/services/llm';
import { createSttProvider } from '../server/src/services/stt';
import { createTtsProvider } from '../server/src/services/tts';
import { freshDb } from './helpers';

const t = freshDb();
const config = loadConfig({ LLM_API_KEY: '', STT_PROVIDER: '' });
const app = createApp({ db: t.db, config, auth: createAuth(t.db), llm: createLlmClient(config), stt: createSttProvider(config), tts: createTtsProvider(config) });

const call = async (path: string, body?: unknown, token?: string, method = body === undefined ? 'GET' : 'POST') => {
  const response = await app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
};
const login = async (staff_id: number, pin: string) => (await call('/auth/login', { staff_id, pin })).body.token as string;

describe('without any keys', () => {
  it('reports what is available', async () => {
    expect((await call('/health')).body).toMatchObject({ ok: true, llm: false, stt: false, tts: 'browser' });
  });

  it('requires a PIN session for data', async () => {
    expect((await call('/customers')).status).toBe(401);
    expect((await call('/auth/login', { staff_id: 1, pin: '0000' })).status).toBe(401);
    expect(JSON.stringify((await call('/auth/staff')).body)).not.toContain('pin');
  });

  it('returns a clear "key not set" error for AI endpoints', async () => {
    const token = await login(1, '1234');
    const parse = await call('/parse', { transcript: 'RK ko 5 kilo toor dal' }, token);
    expect(parse).toMatchObject({ status: 503, body: { code: 'LLM_KEY_NOT_SET' } });
    expect((await call('/stt', {}, token)).body.code).toBe('STT_KEY_NOT_SET');
    expect((await call('/tts', { text: 'hi', lang: 'hi' }, token)).body.code).toBe('TTS_KEY_NOT_SET');
  });

  it('manual entry goes draft -> commit, creating a confirmed new customer', async () => {
    const token = await login(2, '1111');
    const product = t.product('Bedsheet');
    const draft = await call('/draft', {
      type: 'sale', language: 'hi', payment_hint: 'half_credit', paid_paise: null, spoken_total_paise: null, corrections: [],
      customer: { status: 'new', name: 'Suresh', spoken: 'Suresh', new: { name: 'Suresh', phone: '9000000099', lang: 'hi' } },
      items: [{ product: { status: 'matched', id: product.id, name: product.name, spoken: '' }, qty: 3, unit: null, rate_paise: null }],
    }, token);
    expect(draft.body).toMatchObject({ total_paise: 135_000, paid_paise: 67_500, problems: [] });
    const saved = await call('/entries', {
      idempotency_key: 'api-test-0001', type: 'sale', source: 'manual', paid_paise: 67_500,
      customer: { new: { name: 'Suresh', phone: '9000000099', lang: 'hi' } },
      items: [{ product: { id: product.id }, qty: 3, rate_paise: 45_000 }],
    }, token);
    expect(saved.status).toBe(201);
    expect(saved.body.whatsapp.url).toMatch(/^https:\/\/wa\.me\/919000000099\?text=Namaste%20Suresh/);
  });

  it('enforces owner-only actions and scopes staff history', async () => {
    const token = await login(2, '1111');
    expect((await call('/staff', { name: 'X', pin: '2222', role: 'owner' }, token)).status).toBe(403);
    expect((await call('/shop', { name: 'Hacked' }, token, 'PATCH')).status).toBe(403);
    const history = await call('/entries?staff_id=1', undefined, token);
    expect(new Set(history.body.map((e: any) => e.staff_id))).toEqual(new Set([2]));
  });

  it('validates request bodies', async () => {
    const token = await login(1, '1234');
    expect((await call('/entries', { type: 'sale' }, token)).status).toBe(400);
  });

  it('locks a PIN after repeated wrong guesses', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await call('/auth/login', { staff_id: 2, pin: '9999' })).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
