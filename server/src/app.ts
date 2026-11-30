import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ZodError } from 'zod';
import type { Health } from '../../shared/types';
import { accountRoutes } from './routes/accounts';
import { aiRoutes } from './routes/ai';
import { catalogRoutes } from './routes/catalog';
import type { AppEnv, Deps } from './routes/common';
import { entryRoutes } from './routes/entries';
import { LedgerError } from './services/ledger';
import { ProviderError } from './services/providerError';

const PUBLIC_API = new Set(['/api/health', '/api/auth/staff', '/api/auth/login']);

export function createApp(deps: Deps, webDir?: string) {
  const { config, auth } = deps;
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Frame-Options', 'DENY');
  });

  const small = bodyLimit({ maxSize: 256 * 1024 });
  app.use('/api/*', async (c, next) => (c.req.path === '/api/stt' ? next() : small(c, next)));

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (PUBLIC_API.has(c.req.path)) return next();
    const token = c.req.header('authorization')?.replace(/^Bearer /, '') ?? '';
    const staff = token ? auth.verify(token) : null;
    if (!staff) return c.json({ error: 'Please sign in again', code: 'UNAUTHORIZED' }, 401);
    c.set('staff', staff);
    c.set('token', token);
    return next();
  });

  // Tells the UI which AI features are available. Never includes any key.
  app.get('/api/health', (c) => {
    const health: Health = {
      ok: true,
      llm: deps.llm !== null,
      stt: deps.stt !== null,
      tts: deps.tts ? 'sarvam' : 'browser',
      sttProvider: deps.stt?.name ?? 'browser',
      llmModel: deps.llm ? config.llm.model : null,
    };
    return c.json(health);
  });

  app.route('/api', accountRoutes(deps));
  app.route('/api', catalogRoutes(deps));
  app.route('/api', aiRoutes(deps));
  app.route('/api', entryRoutes(deps));
  app.all('/api/*', (c) => c.json({ error: 'Not found', code: 'NOT_FOUND' }, 404));

  if (webDir && existsSync(join(webDir, 'index.html'))) {
    const root = relative(process.cwd(), webDir) || '.';
    app.use('*', serveStatic({
      root,
      onFound: (path, c) => {
        // Hashed assets can be cached forever; the shell and service worker must revalidate.
        c.header('Cache-Control', path.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }));
    const index = readFileSync(join(webDir, 'index.html'), 'utf8');
    app.get('*', (c) => c.html(index));
  }

  app.onError((error, c) => {
    if (error instanceof LedgerError) {
      return c.json({ error: error.message, code: error.code, details: error.details }, error.status);
    }
    if (error instanceof ProviderError) return c.json({ error: error.message, code: 'PROVIDER_ERROR' }, 502);
    if (error instanceof ZodError) {
      const first = error.issues[0];
      return c.json({ error: `${first.path.join('.') || 'request'}: ${first.message}`, code: 'BAD_REQUEST' }, 400);
    }
    console.error(`[error] ${c.req.method} ${c.req.path}:`, error.message);
    return c.json({ error: 'Something went wrong. Please try again.', code: 'INTERNAL' }, 500);
  });

  return app;
}
