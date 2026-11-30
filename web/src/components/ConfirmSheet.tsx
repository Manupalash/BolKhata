import { useEffect, useRef, useState } from 'react';
import { classifyReply } from '../../../shared/replies';
import type { CommitRequest, CommitResponse, Correction, Draft } from '../../../shared/types';
import { useApp, type AliasOffer, type Flow } from '../context';
import { useVoice, voiceMode } from '../hooks/useVoice';
import { api, ApiError } from '../lib/api';
import { formatPaise } from '../lib/format';
import { speak, stopSpeaking } from '../lib/speech';
import { CorrectionList } from './EntryRow';
import { Followup } from './Followup';
import { ReplyButton } from './ReplyButton';
import { Notice, Sheet } from './ui';

type ConfirmFlow = Extract<Flow, { kind: 'confirm' }>;

function toCommit(flow: ConfirmFlow, allowNegative: boolean): CommitRequest {
  const { draft, meta, key } = flow;
  const customer = !draft.customer ? null
    : draft.customer.status === 'new' ? { new: draft.customer.new! }
    : { id: draft.customer.id! };
  return {
    idempotency_key: key, // one per confirmation: retries and double taps record once
    type: draft.type,
    customer,
    items: draft.items.map((i) => ({
      product: i.product.status === 'new'
        ? { new: { ...i.product.new!, default_rate_paise: i.product.new!.default_rate_paise || i.rate_paise } }
        : { id: i.product.id! },
      qty: i.qty,
      rate_paise: i.rate_paise,
    })),
    paid_paise: draft.paid_paise,
    source: meta.source,
    raw_transcript: meta.transcript,
    parsed: flow.input,
    corrections: draft.corrections,
    allow_negative: allowNegative,
    replaces_entry_id: meta.replaces,
  };
}

function aliasOffers(draft: Draft, response: CommitResponse): AliasOffer[] {
  const offers: AliasOffer[] = [];
  const c = draft.customer;
  if (c?.status === 'matched' && c.alias_offer) offers.push({ entity_type: 'customer', entity_id: c.id!, alias: c.alias_offer, name: c.name });
  draft.items.forEach((item, i) => {
    const p = item.product;
    const id = response.entry.items[i]?.product_id;
    if (p.status === 'matched' && p.alias_offer && id) offers.push({ entity_type: 'product', entity_id: id, alias: p.alias_offer, name: p.name });
  });
  return offers;
}

/** Shows a value, with the replaced one struck through when the speaker corrected it. */
function Corrected({ field, value, corrections }: { field: string; value: string | number; corrections: Correction[] }) {
  const change = corrections.find((c) => c.field === field);
  return <>{change && change.from !== null && <><s className="mr-1 text-red-800">{String(change.from)}</s>→ </>}<strong>{value}</strong></>;
}

export default function ConfirmSheet({ flow }: { flow: ConfirmFlow }) {
  const { health, voiceLang, setFlow, review, manual, refresh, submitSentence } = useApp();
  const { draft, input, meta } = flow;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; stock: boolean } | null>(null);
  const [heard, setHeard] = useState('');
  const savingRef = useRef(false);
  const ready = !draft.followup && draft.problems.length === 0;
  const spoken = meta.spoken === true;

  const commit = async (allowNegative = false) => {
    if (!ready || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    voice.cancel();
    stopSpeaking();
    try {
      const response = await api<CommitResponse>('/entries', { json: toCommit(flow, allowNegative) });
      refresh();
      setFlow({ kind: 'done', response, aliases: aliasOffers(draft, response) });
    } catch (e) {
      const err = e as ApiError;
      setError({ message: err.message, stock: err.code === 'STOCK_INSUFFICIENT' });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const cancel = () => { voice.cancel(); stopSpeaking(); setFlow({ kind: 'idle' }); };
  const edit = () => { voice.cancel(); stopSpeaking(); manual(input, meta.replaces); };

  const onReply = (text: string) => {
    setHeard(text);
    const reply = classifyReply(text);
    if (reply === 'yes') void commit();
    else if (reply === 'no') cancel();
    else if (reply === 'edit') edit();
    // "nahi, 12 piece": parse the original sentence again together with the correction.
    else if (reply === 'correction' && meta.transcript && health?.llm) void submitSentence(`${meta.transcript} … ${text}`, true);
  };
  const voice = useVoice({ mode: voiceMode(health), lang: voiceLang, onText: onReply, onError: (message) => setHeard(message) });

  // Read the entry back, then listen for "haan" or "nahi". Only once the names are settled.
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void speak(draft.readback, health?.tts ?? 'browser').then(() => { if (live && spoken) void voice.start(true); });
    return () => { live = false; stopSpeaking(); voice.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.readback.text, ready]);

  const paymentLabel = draft.payment_hint === 'none' && draft.type === 'sale' ? 'Paid (assumed)' : draft.type === 'return' ? 'Cash refunded' : 'Paid';

  return (
    <Sheet title={meta.replaces ? `Correct entry #${meta.replaces}` : `Confirm ${draft.type}`} onClose={cancel}>
      <div className="space-y-3">
        {meta.transcript && <p className="rounded-xl bg-stone-200 p-3 text-sm">“{meta.transcript}”</p>}

        <div className="card space-y-3">
          {draft.type !== 'purchase' && (
            <div className="text-xl">
              <span className="text-sm text-stone-600">Customer </span>
              <Corrected field="customer" value={draft.customer?.name ?? 'Walk-in'} corrections={draft.corrections} />
              {draft.customer?.status === 'new' && <span className="ml-2 rounded bg-green-800 px-1.5 text-xs font-bold text-white">NEW</span>}
            </div>
          )}
          {draft.items.map((item, i) => (
            <div key={i} className="border-t border-stone-200 pt-2">
              <div className="flex justify-between gap-2">
                <span className="text-lg">
                  <Corrected field={`items[${i}].product`} value={item.product.name} corrections={draft.corrections} />
                  {item.product.status === 'new' && <span className="ml-2 rounded bg-green-800 px-1.5 text-xs font-bold text-white">NEW</span>}
                </span>
                <span className="text-lg font-bold tabular-nums">{formatPaise(item.line_total_paise)}</span>
              </div>
              <div>
                <Corrected field={`items[${i}].qty`} value={item.qty} corrections={draft.corrections} /> {item.unit} × ₹
                <Corrected field={`items[${i}].rate`} value={item.rate_paise / 100} corrections={draft.corrections} />
                {item.rate_source === 'default' && <span className="text-sm text-stone-600"> (saved rate)</span>}
              </div>
            </div>
          ))}
          <div className="grid grid-cols-3 gap-2 border-t border-stone-200 pt-3 text-center">
            <div><div className="text-xs font-semibold text-stone-600">Total</div><div className="text-xl font-extrabold tabular-nums">{formatPaise(draft.total_paise)}</div></div>
            <div className={draft.payment_hint === 'none' && draft.type === 'sale' ? 'rounded-lg bg-amber-100 ring-2 ring-amber-500' : ''}>
              <div className="text-xs font-semibold text-stone-600">{paymentLabel}</div><div className="text-xl font-extrabold text-green-800 tabular-nums">{formatPaise(draft.paid_paise)}</div>
            </div>
            <div><div className="text-xs font-semibold text-stone-600">{draft.type === 'return' ? 'Off balance' : 'Pending'}</div><div className="text-xl font-extrabold text-red-800 tabular-nums">{formatPaise(draft.pending_paise)}</div></div>
          </div>
        </div>

        {draft.corrections.length > 0 && (
          <div className="card"><p className="label">Corrections heard</p><CorrectionList corrections={draft.corrections} /></div>
        )}
        {draft.warnings.map((w, i) => <Notice key={i}>{w.message}</Notice>)}

        {draft.followup ? (
          <Followup key={`${draft.followup.target}-${draft.followup.question.text}`} draft={draft} input={input} autoVoice={spoken} onResolve={(next) => review(next, meta)} />
        ) : (
          <>
            <div className="flex items-start gap-2 rounded-xl bg-white p-3">
              <p className="flex-1 text-lg">{draft.readback.text}</p>
              <button className="btn-secondary min-w-12" onClick={() => speak(draft.readback, health?.tts ?? 'browser')} aria-label="Hear it again">🔊</button>
            </div>
            {draft.problems.map((p) => <Notice key={p} tone="error">{p}</Notice>)}
          </>
        )}

        {error && (
          <Notice tone="error">
            {error.message}
            {error.stock && <button className="btn-danger mt-2 w-full" disabled={saving} onClick={() => commit(true)}>Record anyway</button>}
          </Notice>
        )}
        {heard && <p className="text-sm text-stone-700">Heard: “{heard}”</p>}

        <button className="btn-primary min-h-16 w-full text-xl" disabled={!ready || saving} onClick={() => commit()}>
          {saving ? 'Saving…' : '✓ Confirm'}
        </button>
        {ready && <ReplyButton voice={voice} />}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-secondary" onClick={edit}>✎ Edit</button>
          <button className="btn-secondary" onClick={cancel}>Cancel</button>
        </div>
      </div>
    </Sheet>
  );
}
