/** "Undo send" style bar, shown for about 10 seconds after each commit. */
import { useEffect, useState } from 'react';
import type { CommitResponse } from '../../../shared/types';
import { useApp } from '../context';
import { api } from '../lib/api';

const VISIBLE_MS = 10_000;

export function UndoBar({ response, onDone }: { response: CommitResponse; onDone: () => void }) {
  const { refresh } = useApp();
  const [current, setCurrent] = useState({ id: response.entry.id, undone: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(onDone, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [current, onDone]);

  const toggle = async () => {
    setBusy(true);
    try {
      if (current.undone) {
        const redone = await api<CommitResponse>(`/entries/${current.id}/redo`, { json: {} });
        setCurrent({ id: redone.entry.id, undone: false });
      } else {
        await api<CommitResponse>(`/entries/${current.id}/undo`, { json: {} });
        setCurrent({ id: current.id, undone: true });
      }
      setError('');
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-x-0 top-[calc(0.5rem+env(safe-area-inset-top))] z-20 mx-auto flex w-[calc(100%-1.5rem)] max-w-[26.5rem] items-center justify-between gap-2 rounded-2xl bg-ink py-2 pr-2 pl-4 text-white shadow-xl" role="status">
      <span className="text-sm font-semibold">{error || `Entry #${current.id} ${current.undone ? 'undone' : 'saved'}`}</span>
      <button className="btn bg-white text-ink" disabled={busy} onClick={toggle}>{current.undone ? '↷ Redo' : '↶ Undo'}</button>
    </div>
  );
}
