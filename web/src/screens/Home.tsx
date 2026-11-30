import { useState } from 'react';
import type { Entry, Summary } from '../../../shared/types';
import { useApp } from '../context';
import { EntryRow } from '../components/EntryRow';
import { MicButton } from '../components/MicButton';
import { Loading, Notice, Stat } from '../components/ui';
import { useData } from '../hooks/useData';
import { useVoice, voiceMode } from '../hooks/useVoice';
import type { RecognitionLang } from '../lib/speech';

const LANGS: Array<[RecognitionLang, string]> = [['hi-IN', 'हिन्दी'], ['te-IN', 'తెలుగు'], ['en-IN', 'English']];

export default function Home() {
  const { health, version, voiceLang, setVoiceLang, setFlow, submitSentence, manual } = useApp();
  const summary = useData<Summary>('/summary', version);
  const recent = useData<Entry[]>('/entries?limit=5', version);
  const [hint, setHint] = useState('');
  const mode = voiceMode(health);
  const aiOff = health !== null && !health.llm;
  const voice = useVoice({
    mode,
    lang: voiceLang,
    onText: (text) => void submitSentence(text, true),
    onError: (message) => setFlow({ kind: 'error', message, transcript: null }),
  });

  const typeInstead = () => (aiOff ? manual() : setFlow({ kind: 'type', initial: '' }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2"><Stat label="Sales today" paise={summary.data?.sales_paise} /></div>
        <Stat label="Credit given" paise={summary.data?.credit_paise} tone="text-red-800" />
        <Stat label="Payments received" paise={summary.data?.payments_paise} tone="text-green-800" />
      </div>

      <section>
        <h2 className="mb-2 font-bold">Recent entries</h2>
        {recent.data ? (
          <ul className="space-y-2">
            {recent.data.map((e) => <EntryRow key={e.id} entry={e} />)}
            {!recent.data.length && <li className="card text-stone-600">No entries yet.</li>}
          </ul>
        ) : <Loading error={recent.error} />}
      </section>

      <button className="btn-secondary w-full" onClick={() => manual()}>✎ Manual entry</button>

      {/* Pinned above the tab bar so the mic stays within thumb reach. */}
      <div className="sticky bottom-16 z-10 -mx-4 flex flex-col items-center gap-1 bg-gradient-to-t from-paper from-75% to-transparent px-4 pt-8 pb-2">
        {mode === 'browser' && !aiOff && (
          <div className="flex gap-1" role="radiogroup" aria-label="Voice language">
            {LANGS.map(([code, label]) => (
              <button key={code} role="radio" aria-checked={voiceLang === code} className={`btn rounded-full px-3 text-sm ${voiceLang === code ? 'bg-ink text-white' : 'border-2 border-stone-300 bg-white'}`} onClick={() => setVoiceLang(code)}>{label}</button>
            ))}
          </div>
        )}
        {hint && <Notice>{hint}</Notice>}
        {mode === 'none' ? (
          <>
            <p className="text-sm font-semibold">Voice is not supported in this browser.</p>
            <button className="btn-primary min-h-16 w-full text-lg" onClick={typeInstead}>⌨ Type the sentence</button>
          </>
        ) : (
          <MicButton voice={voice} disabled={aiOff} onDisabledTap={() => setHint('AI key not set: voice parsing disabled. Use Manual entry.')} />
        )}
        <button className="btn text-brand underline" onClick={typeInstead}>Type instead</button>
      </div>
    </div>
  );
}
