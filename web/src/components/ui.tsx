import { useEffect, type ReactNode } from 'react';
import { formatPaise } from '../lib/format';

/** A bottom sheet on phones and a centred dialog on larger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/50 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-[94dvh] w-full flex-col rounded-t-3xl bg-paper sm:max-h-full sm:max-w-lg sm:rounded-3xl sm:shadow-2xl">
        <div className="flex items-center justify-between px-4 pt-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn min-w-12 text-2xl text-stone-600" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="overflow-y-auto px-4 pt-1 pb-[calc(1rem+env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

export function Stat({ label, paise, tone }: { label: string; paise: number | undefined; tone?: string }) {
  return (
    <div className="card min-w-0 p-3">
      <div className="text-sm font-semibold text-stone-600">{label}</div>
      <div className={`truncate text-2xl font-extrabold tabular-nums ${tone ?? ''}`}>
        {paise === undefined ? '…' : formatPaise(paise)}
      </div>
    </div>
  );
}

export function Notice({ tone = 'warn', children }: { tone?: 'warn' | 'error' | 'info'; children: ReactNode }) {
  const styles = {
    warn: 'border-amber-500 bg-amber-50 text-amber-950',
    error: 'border-red-600 bg-red-50 text-red-900',
    info: 'border-stone-300 bg-white text-stone-800',
  };
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border-l-4 p-3 text-sm font-medium ${styles[tone]}`}>{children}</div>;
}

export function Loading({ error }: { error?: string | null }) {
  return error ? <Notice tone="error">{error}</Notice> : <p className="py-8 text-center text-stone-600">Loading…</p>;
}

export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-2">
      <h1 className="text-xl font-extrabold">{children}</h1>
      {action}
    </div>
  );
}
