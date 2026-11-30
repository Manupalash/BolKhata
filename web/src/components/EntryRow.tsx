import { useState } from 'react';
import type { Correction, Entry } from '../../../shared/types';
import { formatPaise, formatTime } from '../lib/format';

const TYPE_STYLE: Record<Entry['type'], string> = {
  sale: 'bg-brand text-white',
  payment: 'bg-green-800 text-white',
  return: 'bg-amber-800 text-white',
  purchase: 'bg-slate-700 text-white',
};

const fieldName = (field: string) => field.replace(/items\[(\d+)\]\./, (_, i: string) => `item ${Number(i) + 1} `).replace('_', ' ');

export function CorrectionList({ corrections }: { corrections: Correction[] }) {
  return (
    <ul className="text-sm">
      {corrections.map((c, i) => (
        <li key={i}>
          <span className="text-stone-600">{fieldName(c.field)}: </span>
          <s className="text-red-800">{String(c.from)}</s> → <strong>{String(c.to)}</strong>
          {c.cue && <span className="text-stone-600"> (“{c.cue}”)</span>}
        </li>
      ))}
    </ul>
  );
}

export function describeItems(entry: Entry): string {
  if (entry.type === 'payment') return 'Payment received';
  return entry.items
    .map((i) => `${entry.adjustment && i.qty > 0 ? '+' : ''}${i.qty} ${i.unit} ${i.name}`)
    .join(', ');
}

/** One ledger row. Expanding shows the transcript, corrections and any actions. */
export function EntryRow({ entry, running, actions }: { entry: Entry; running?: number; actions?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const isReversal = entry.reverses_entry_id !== null;
  const dead = entry.status === 'reversed';
  const title = entry.customer_name ?? (entry.adjustment ? 'Stock adjustment' : entry.type === 'purchase' ? 'Supplier' : 'Walk-in');
  return (
    <li id={`entry-${entry.id}`} className={`card p-0 ${isReversal ? 'bg-stone-100' : ''}`}>
      <button className="flex min-h-16 w-full items-start gap-3 p-3 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`mt-0.5 rounded-md px-1.5 py-0.5 text-xs font-bold uppercase ${TYPE_STYLE[entry.type]}`}>
          {isReversal ? 'undo' : entry.adjustment ? 'stock' : entry.type}
        </span>
        <span className={`min-w-0 flex-1 ${dead ? 'text-stone-500 line-through' : ''}`}>
          <span className="block truncate font-bold">{title}</span>
          <span className="block text-sm text-stone-700">{describeItems(entry)}</span>
          <span className="block text-xs text-stone-600">#{entry.id} · {formatTime(entry.created_at)} · {entry.staff_name}</span>
        </span>
        <span className={`text-right tabular-nums ${dead ? 'text-stone-500 line-through' : ''}`}>
          {!entry.adjustment && <span className="block text-lg font-extrabold">{isReversal ? '−' : ''}{formatPaise(entry.total_paise)}</span>}
          {entry.type === 'sale' && entry.pending_paise > 0 && (
            <span className="block text-xs font-semibold">
              <span className="block text-green-800">Paid {formatPaise(entry.paid_paise)}</span>
              <span className="block text-red-800">Due {formatPaise(entry.pending_paise)}</span>
            </span>
          )}
          {running !== undefined && <span className="block text-xs text-stone-600">Bal {formatPaise(running)}</span>}
        </span>
      </button>
      {(isReversal || entry.reversed_by_id || entry.redo_of_entry_id || entry.redone_by_id || entry.edit_of_entry_id) && (
        <p className="px-3 pb-2 text-xs font-semibold text-stone-700">
          {isReversal && <a className="underline" href={`#entry-${entry.reverses_entry_id}`} onClick={scrollTo}>Reverses #{entry.reverses_entry_id}</a>}
          {entry.reversed_by_id && <a className="underline" href={`#entry-${entry.reversed_by_id}`} onClick={scrollTo}>Undone by #{entry.reversed_by_id}</a>}
          {entry.redo_of_entry_id && <span> Redo of #{entry.redo_of_entry_id}</span>}
          {entry.redone_by_id && <span> · Redone as #{entry.redone_by_id}</span>}
          {entry.edit_of_entry_id && <span> Corrected version of #{entry.edit_of_entry_id}</span>}
        </p>
      )}
      {open && (
        <div className="space-y-2 border-t border-stone-200 p-3 text-sm">
          {entry.items.map((i, index) => (
            <div key={index} className="flex justify-between gap-2">
              <span>{i.qty} {i.unit} {i.name} × {formatPaise(i.rate_paise)}</span>
              <span className="tabular-nums">{formatPaise(i.line_total_paise)}</span>
            </div>
          ))}
          <div>Paid {formatPaise(entry.paid_paise)} · Pending {formatPaise(entry.pending_paise)} · {entry.source} entry</div>
          {entry.raw_transcript && <p className="rounded-lg bg-stone-100 p-2">“{entry.raw_transcript}”</p>}
          {entry.corrections.length > 0 && <CorrectionList corrections={entry.corrections} />}
        </div>
      )}
      {actions}
    </li>
  );
}

/** Hash links would clash with the hash router, so scroll in place instead. */
function scrollTo(e: React.MouseEvent<HTMLAnchorElement>) {
  e.preventDefault();
  const target = document.getElementById(e.currentTarget.getAttribute('href')!.slice(1));
  target?.scrollIntoView({ block: 'center' });
}
