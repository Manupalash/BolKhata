/**
 * The one short question for a name we are not sure of. Unknown names are never created
 * silently: the user must say or tap "yes", then check the pre-filled form.
 */
import { useEffect, useState } from 'react';
import type { Draft, DraftInput, EntityRef, MatchCandidate, NewCustomerInput, NewProductInput, Speakable } from '../../../shared/types';
import { classifyReply } from '../../../shared/replies';
import { useApp } from '../context';
import { useVoice, voiceMode } from '../hooks/useVoice';
import { api } from '../lib/api';
import { speak, stopSpeaking } from '../lib/speech';
import { NewCustomerForm, NewProductForm } from './NewRecordForm';
import { ReplyButton } from './ReplyButton';

interface Props {
  draft: Draft;
  input: DraftInput;
  autoVoice: boolean;
  onResolve: (next: DraftInput) => void;
}

export function Followup({ draft, input, autoVoice, onResolve }: Props) {
  const { health, shop, voiceLang } = useApp();
  const { target, question } = draft.followup!;
  const isCustomer = target === 'customer';
  const ref: EntityRef = isCustomer ? draft.customer! : draft.items[target].product;
  const [step, setStep] = useState<'ask' | 'form' | 'closest'>('ask');
  const [error, setError] = useState('');

  const replace = (next: EntityRef) => {
    onResolve(isCustomer
      ? { ...input, customer: next as EntityRef<NewCustomerInput> }
      : { ...input, items: input.items.map((it, i) => (i === target ? { ...it, product: next as EntityRef<NewProductInput> } : it)) });
  };
  const pick = (c: MatchCandidate) => replace({ ...ref, status: 'matched', id: c.id, name: c.name, new: undefined });

  const onReply = async (text: string) => {
    setError('');
    const reply = classifyReply(text);
    if (ref.status === 'unknown' && step === 'ask') {
      if (reply === 'yes') return setStep('form');
      if (reply === 'no') return setStep('closest');
    }
    const offered = ref.status === 'ambiguous' ? ref.candidates : ref.suggestions;
    try {
      const { match } = await api<{ match: EntityRef }>('/match', {
        json: { entity_type: isCustomer ? 'customer' : 'product', text, candidate_ids: offered.map((c) => c.id) },
      });
      if (match.status === 'matched') return pick({ id: match.id!, name: match.name, score: 1 });
      setError(`Heard “${text}”. Tap a choice below.`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const voice = useVoice({ mode: voiceMode(health), lang: voiceLang, onText: onReply, onError: setError });

  const ask = async (q: Speakable) => {
    await speak(q, health?.tts ?? 'browser');
  };
  useEffect(() => {
    let live = true;
    void ask(question).then(() => { if (live && autoVoice) void voice.start(true); });
    return () => { live = false; stopSpeaking(); voice.cancel(); };
    // Re-ask only when the question itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.text]);

  const firstItem = isCustomer ? undefined : input.items[target];
  const choices = ref.status === 'ambiguous' ? ref.candidates : step === 'closest' ? ref.suggestions : [];

  return (
    <div className="card space-y-3 border-2 border-brand">
      <p className="text-lg font-bold" aria-live="polite">{question.text}</p>
      {step === 'form' ? (
        isCustomer ? (
          <NewCustomerForm
            initial={{ name: ref.name, phone: '', lang: draft.language === 'mixed' ? shop.default_lang : draft.language }}
            onSave={(value) => replace({ ...ref, status: 'new', name: value.name, new: value })}
          />
        ) : (
          <NewProductForm
            initial={{
              name: ref.name,
              unit: firstItem?.unit ?? 'piece',
              default_rate_paise: firstItem?.rate_paise ?? 0,
              stock_qty: input.type === 'sale' ? (firstItem?.qty ?? 0) : 0,
              low_stock_at: 5,
            }}
            onSave={(value) => replace({ ...ref, status: 'new', name: value.name, new: value })}
          />
        )
      ) : (
        <>
          {ref.status === 'unknown' && step === 'ask' && (
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-primary" onClick={() => { voice.cancel(); setStep('form'); }}>Haan, add</button>
              <button className="btn-secondary" onClick={() => { voice.cancel(); setStep('closest'); }}>Nahi</button>
            </div>
          )}
          {step === 'closest' && <p className="text-sm font-semibold">Closest matches:</p>}
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => <button key={c.id} className="chip" onClick={() => { voice.cancel(); pick(c); }}>{c.name}</button>)}
            {(ref.status === 'ambiguous' || step === 'closest') && (
              <button className="chip border-dashed" onClick={() => { voice.cancel(); setStep('form'); }}>+ New {isCustomer ? 'customer' : 'product'}</button>
            )}
          </div>
          <ReplyButton voice={voice} />
        </>
      )}
      {error && <p className="text-sm font-semibold text-red-800" role="alert">{error}</p>}
    </div>
  );
}
