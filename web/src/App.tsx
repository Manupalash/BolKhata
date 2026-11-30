import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { CommitResponse, Draft, DraftInput, Health, ParseResponse, Shop, Staff } from '../../shared/types';
import { UndoBar } from './components/UndoBar';
import { Loading, Notice, Sheet } from './components/ui';
import { AppContext, type AppState, type Flow, type FlowMeta } from './context';
import { api, ApiError, hasToken, setToken, setUnauthorizedHandler } from './lib/api';
import { uuid } from './lib/format';
import { safeStorage } from './lib/storage';
import { stopSpeaking, type RecognitionLang } from './lib/speech';
import Home from './screens/Home';
import Login from './screens/Login';

// Everything except Home is loaded on demand to keep the first load small on slow phones.
const Customers = lazy(() => import('./screens/Customers'));
const CustomerLedger = lazy(() => import('./screens/CustomerLedger'));
const Stock = lazy(() => import('./screens/Stock'));
const History = lazy(() => import('./screens/History'));
const Summary = lazy(() => import('./screens/Summary'));
const Settings = lazy(() => import('./screens/Settings'));
const ConfirmSheet = lazy(() => import('./components/ConfirmSheet'));
const ManualEntry = lazy(() => import('./components/ManualEntry'));
const sheets = () => import('./components/FlowSheets');
const TypeSheet = lazy(() => sheets().then((m) => ({ default: m.TypeSheet })));
const ErrorSheet = lazy(() => sheets().then((m) => ({ default: m.ErrorSheet })));
const QuerySheet = lazy(() => sheets().then((m) => ({ default: m.QuerySheet })));
const DoneSheet = lazy(() => sheets().then((m) => ({ default: m.DoneSheet })));

const TABS = [
  ['#/', 'Home', '⌂'], ['#/customers', 'Customers', '☺'], ['#/stock', 'Stock', '▦'], ['#/history', 'History', '↺'], ['#/summary', 'Summary', '∑'],
] as const;

function useHashRoute(): string {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const onChange = () => {
      // In-page anchors such as "#entry-3" are not routes.
      if (location.hash && !location.hash.startsWith('#/')) return;
      setHash(location.hash || '#/');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export default function App() {
  const [session, setSession] = useState<{ staff: Staff; shop: Shop } | null>(null);
  const [checking, setChecking] = useState(hasToken());
  const [health, setHealth] = useState<Health | null>(null);
  const [version, setVersion] = useState(0);
  const [flow, setFlowState] = useState<Flow>({ kind: 'idle' });
  const [undo, setUndo] = useState<CommitResponse | null>(null);
  const [voiceLang, setVoiceLangState] = useState<RecognitionLang>((safeStorage.get('bk-lang') as RecognitionLang) || 'hi-IN');
  const route = useHashRoute();
  // Lets late network replies be ignored once the user has closed or replaced the sheet.
  const generation = useRef(0);

  const setFlow = useCallback((next: Flow) => {
    generation.current++;
    if (next.kind === 'idle') stopSpeaking();
    setFlowState(next);
  }, []);

  const loadSession = useCallback(async () => {
    try {
      setSession(await api<{ staff: Staff; shop: Shop }>('/auth/me'));
    } catch (e) {
      if ((e as ApiError).status === 401) setToken(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { setToken(null); setSession(null); setFlowState({ kind: 'idle' }); });
    if (hasToken()) void loadSession();
  }, [loadSession]);

  useEffect(() => {
    api<Health>('/health').then(setHealth).catch(() => setHealth(null));
  }, [session?.staff.id]);

  const hideUndo = useCallback(() => setUndo(null), []);

  if (checking) return <Loading />;
  if (!session) return <Login onLogin={() => { location.hash = '#/'; void loadSession(); }} />;

  const manual: AppState['manual'] = (initial = null, replaces = null, message) =>
    setFlow({ kind: 'manual', initial, message, meta: { source: 'manual', transcript: null, replaces } });

  const review = async (input: DraftInput, meta: FlowMeta) => {
    const mine = ++generation.current;
    try {
      const draft = await api<Draft>('/draft', { json: input });
      if (mine === generation.current) setFlow({ kind: 'confirm', draft, input, meta, key: uuid() });
    } catch (e) {
      if (mine === generation.current) setFlow({ kind: 'error', message: (e as Error).message, transcript: meta.transcript });
    }
  };

  const submitSentence = async (text: string, spoken: boolean) => {
    // A correction spoken on the confirm sheet keeps the "this is an edit" link.
    const replaces = flow.kind === 'confirm' ? flow.meta.replaces : null;
    setFlow({ kind: 'busy', label: text });
    const mine = generation.current;
    const meta: FlowMeta = { source: 'voice', transcript: text, spoken, replaces };
    try {
      const result = await api<ParseResponse>('/parse', { json: { transcript: text } });
      if (mine !== generation.current) return;
      if (result.kind === 'draft') setFlow({ kind: 'confirm', draft: result.draft, input: result.input, meta, key: uuid() });
      else if (result.kind === 'query') setFlow({ kind: 'query', result: result.result });
      else if (result.kind === 'manual') setFlow({ kind: 'manual', initial: result.prefill, message: result.message, meta: { ...meta, source: 'manual' } });
      else setFlow({ kind: 'error', message: result.message, transcript: text });
    } catch (e) {
      if (mine !== generation.current) return;
      const error = e as ApiError;
      if (error.code === 'LLM_KEY_NOT_SET') setFlow({ kind: 'manual', initial: null, message: error.message, meta: { ...meta, source: 'manual' } });
      else setFlow({ kind: 'error', message: error.message, transcript: text });
    }
  };

  const app: AppState = {
    health,
    staff: session.staff,
    shop: session.shop,
    version,
    refresh: () => setVersion((v) => v + 1),
    setShop: (shop) => setSession({ ...session, shop }),
    logout: () => {
      void api('/auth/logout', { method: 'POST' }).catch(() => {}).finally(() => { setToken(null); setSession(null); });
    },
    voiceLang,
    setVoiceLang: (lang) => { safeStorage.set('bk-lang', lang); setVoiceLangState(lang); },
    flow,
    setFlow,
    submitSentence,
    review,
    manual,
    showUndo: setUndo,
  };

  const ledgerId = route.match(/^#\/customers\/(\d+)$/)?.[1];
  const screen = ledgerId ? <CustomerLedger id={Number(ledgerId)} />
    : route === '#/customers' ? <Customers />
    : route === '#/stock' ? <Stock />
    : route === '#/history' ? <History />
    : route === '#/summary' ? <Summary />
    : route === '#/settings' ? <Settings />
    : <Home />;

  return (
    <AppContext.Provider value={app}>
      <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-paper">
        <header className="flex items-center justify-between gap-2 bg-brand px-4 py-2 text-white">
          <div className="min-w-0">
            <div className="text-lg leading-tight font-black">BolKhaata</div>
            <div className="truncate text-xs">{session.shop.name}</div>
          </div>
          <div className="flex items-center gap-1">
            {session.staff.role === 'owner' && <a href="#/settings" className="btn min-w-12 px-2 text-2xl" aria-label="Staff and settings">⚙</a>}
            <button className="btn rounded-full border border-white/60 px-3 text-sm" onClick={app.logout} aria-label={`Signed in as ${session.staff.name}. Switch user`}>{session.staff.name} ⎋</button>
          </div>
        </header>
        {health && !health.llm && (
          <div className="px-4 pt-3"><Notice>AI key not set: voice parsing disabled. Manual entry works.</Notice></div>
        )}
        <main className="flex-1 px-4 pt-3 pb-24">
          <Suspense fallback={<Loading />}>{screen}</Suspense>
        </main>
        <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto grid h-16 max-w-md grid-cols-5 border-t border-stone-300 bg-white" aria-label="Main">
          {TABS.map(([href, label, icon]) => {
            const active = href === '#/' ? route === '#/' : route.startsWith(href);
            return (
              <a key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex flex-col items-center justify-center text-xs font-bold ${active ? 'border-t-4 border-brand text-brand' : 'text-stone-600'}`}>
                <span className="text-xl leading-none" aria-hidden="true">{icon}</span>{label}
              </a>
            );
          })}
        </nav>
        {undo && flow.kind === 'idle' && <UndoBar key={undo.entry.id} response={undo} onDone={hideUndo} />}
        <Suspense fallback={null}>
          {flow.kind === 'busy' && (
            <Sheet title="Understanding…" onClose={() => setFlow({ kind: 'idle' })}><p className="rounded-xl bg-stone-200 p-3">“{flow.label}”</p><Loading /></Sheet>
          )}
          {flow.kind === 'type' && <TypeSheet initial={flow.initial} />}
          {flow.kind === 'error' && <ErrorSheet message={flow.message} transcript={flow.transcript} />}
          {flow.kind === 'manual' && <ManualEntry flow={flow} />}
          {flow.kind === 'confirm' && <ConfirmSheet key={flow.key} flow={flow} />}
          {flow.kind === 'query' && <QuerySheet key={flow.result.query_type} result={flow.result} />}
          {flow.kind === 'done' && <DoneSheet flow={flow} />}
        </Suspense>
      </div>
    </AppContext.Provider>
  );
}
