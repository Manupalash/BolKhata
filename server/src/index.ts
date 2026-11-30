import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { loadConfig } from './config';
import { openDb } from './db/client';
import { seedIfEmpty } from './db/seed';
import { createAuth } from './services/auth';
import { createLlmClient } from './services/llm';
import { createSttProvider } from './services/stt';
import { createTtsProvider } from './services/tts';

const config = loadConfig();
const { db, sqlite } = openDb(config.dbPath); // runs migrations
if (seedIfEmpty(db, sqlite)) console.log('Seeded demo data into an empty database.');

const deps = {
  db,
  config,
  auth: createAuth(db),
  llm: createLlmClient(config),
  stt: createSttProvider(config),
  tts: createTtsProvider(config),
};

const app = createApp(deps, resolve('dist/web'));
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
  console.log(`BolKhaata is running on http://localhost:${config.port}`);
  console.log(`AI parser: ${deps.llm ? 'on' : 'off (key not set)'} · speech-to-text: ${deps.stt?.name ?? 'browser'}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    sqlite.close();
    process.exit(0);
  });
}
