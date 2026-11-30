/** The smaller steps of the voice flow: typing, errors, spoken answers and the success sheet. */
import { useEffect, useState } from 'react';
import type { QueryResult, WhatsAppMessage } from '../../../shared/types';
import { useApp, type AliasOffer, type Flow } from '../context';
import { api } from '../lib/api';
import { formatPaise } from '../lib/format';
import { speak, stopSpeaking } from '../lib/speech';
import { describeItems } from './EntryRow';
import { Notice, Sheet } from './ui';
import { WhatsAppShare } from './WhatsAppShare';

export function TypeSheet({ initial }: { initial: string }) {
  const { setFlow, submitSentence, health, manual } = useApp();
  const [text, setText] = useState(initial);
  return (
    <Sheet title="Type the sentence" onClose={() => setFlow({ kind: 'idle' })}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void submitSentence(text.trim(), false); }}>
        {health && !health.llm && <Notice>AI key not set: voice parsing disabled.</Notice>}
        <textarea className="field min-h-28 py-2" autoFocus value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Ramesh ko 15 piece Kanchi silk, 1200 rate, aadha udhaar" aria-label="Sentence" />
        <button className="btn-primary w-full" disabled={!text.trim() || !health?.llm}>Understand</button>
        <button type="button" className="btn-secondary w-full" onClick={() => manual()}>Enter manually</button>
      </form>
    </Sheet>
  );
}

export function ErrorSheet({ message, transcript }: { message: string; transcript: string | null }) {
  const { setFlow, submitSentence, manual, health } = useApp();
  return (
    <Sheet title="Something went wrong" onClose={() => setFlow({ kind: 'idle' })}>
      <div className="space-y-3">
        <Notice tone="error">{message}</Notice>
        {transcript && <p className="rounded-xl bg-stone-200 p-3">“{transcript}”</p>}
        {transcript && health?.llm && <button className="btn-primary w-full" onClick={() => submitSentence(transcript, false)}>Try again</button>}
        {!transcript && <button className="btn-primary w-full" onClick={() => setFlow({ kind: 'idle' })}>Try again</button>}
        <button className="btn-secondary w-full" onClick={() => manual()}>Enter manually</button>
      </div>
    </Sheet>
  );
}

export function QuerySheet({ result }: { result: QueryResult }) {
  const { setFlow, health } = useApp();
  const [error, setError] = useState('');
  const speech = result.answer ?? result.needs!.question;
  useEffect(() => {
    void speak(speech, health?.tts ?? 'browser');
    return stopSpeaking;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech.text]);

  const pick = async (id: number) => {
    try {
      const next = await api<QueryResult>('/query', { json: { query_type: result.query_type, language: result.language, entity_id: id } });
      setFlow({ kind: 'query', result: next });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Sheet title="Answer" onClose={() => setFlow({ kind: 'idle' })}>
      <div className="space-y-4">
        {result.value_paise !== undefined && <p className="text-center text-5xl font-extrabold tabular-nums">{formatPaise(result.value_paise)}</p>}
        {result.qty !== undefined && <p className={`text-center text-5xl font-extrabold ${result.low ? 'text-red-800' : ''}`}>{result.qty} {result.unit}</p>}
        {result.low && <Notice tone="error">Low stock</Notice>}
        <p className="text-center text-xl">{speech.text}</p>
        {result.needs && (
          <div className="flex flex-wrap justify-center gap-2">
            {result.needs.ref.candidates.map((c) => <button key={c.id} className="chip" onClick={() => pick(c.id)}>{c.name}</button>)}
          </div>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-secondary" onClick={() => speak(speech, health?.tts ?? 'browser')}>🔊 Repeat</button>
          <button className="btn-primary" onClick={() => setFlow({ kind: 'idle' })}>Done</button>
        </div>
      </div>
    </Sheet>
  );
}

function AliasPrompt({ offer }: { offer: AliasOffer }) {
  const { refresh } = useApp();
  const [state, setState] = useState<'ask' | 'saved' | 'skipped' | string>('ask');
  if (state === 'skipped') return null;
  if (state === 'saved') return <Notice tone="info">Saved “{offer.alias}” for {offer.name}.</Notice>;
  const save = async () => {
    try {
      await api('/aliases', { json: { entity_type: offer.entity_type, entity_id: offer.entity_id, alias: offer.alias } });
      setState('saved');
      refresh();
    } catch (e) {
      setState((e as Error).message);
    }
  };
  return (
    <div className="card space-y-2">
      <p className="font-semibold">Save “{offer.alias}” as nickname for {offer.name}?</p>
      {state !== 'ask' && <p className="text-sm text-red-800">{state}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-primary" onClick={save}>Save</button>
        <button className="btn-secondary" onClick={() => setState('skipped')}>No</button>
      </div>
    </div>
  );
}

export function DoneSheet({ flow }: { flow: Extract<Flow, { kind: 'done' }> }) {
  const { setFlow, showUndo } = useApp();
  const { entry, whatsapp, duplicate } = flow.response;
  const close = () => { showUndo(flow.response); setFlow({ kind: 'idle' }); };
  const share: WhatsAppMessage | null = whatsapp;
  return (
    <Sheet title={duplicate ? 'Already saved' : 'Saved ✓'} onClose={close}>
      <div className="space-y-3">
        <div className="card border-green-700 text-center">
          <p className="font-bold">{entry.customer_name ?? entry.type}</p>
          <p className="text-sm text-stone-700">{describeItems(entry)}</p>
          <p className="text-3xl font-extrabold tabular-nums">{formatPaise(entry.total_paise)}</p>
          {entry.pending_paise > 0 && entry.type === 'sale' && <p className="font-semibold text-red-800">Pending {formatPaise(entry.pending_paise)}</p>}
        </div>
        {share && entry.customer_id && <WhatsAppShare initial={share} customerId={entry.customer_id} reload={() => api<WhatsAppMessage>(`/entries/${entry.id}/whatsapp`)} />}
        {flow.aliases.map((offer) => <AliasPrompt key={`${offer.entity_type}-${offer.entity_id}-${offer.alias}`} offer={offer} />)}
        <button className="btn-secondary w-full" onClick={close}>Done</button>
      </div>
    </Sheet>
  );
}
