import { useState } from 'react';
import type { Staff } from '../../../shared/types';
import { Loading, Notice } from '../components/ui';
import { useData } from '../hooks/useData';
import { api, setToken } from '../lib/api';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const { data, error } = useData<{ shop: string; staff: Staff[] }>('/auth/staff', 0);
  const [selected, setSelected] = useState<Staff | null>(null);
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const press = async (digit: string) => {
    if (busy || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setMessage('');
    if (next.length < 4) return;
    setBusy(true);
    try {
      const result = await api<{ token: string }>('/auth/login', { json: { staff_id: selected!.id, pin: next } });
      setToken(result.token);
      onLogin();
    } catch (e) {
      setMessage((e as Error).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main
      className="flex min-h-dvh flex-col items-center gap-5 bg-paper px-4 py-8 sm:justify-center"
      onKeyDown={(e) => {
        if (!selected) return;
        if (/^\d$/.test(e.key)) void press(e.key);
        if (e.key === 'Backspace') setPin(pin.slice(0, -1));
      }}
    >
      <div className="text-center">
        <h1 className="text-4xl font-black text-brand">BolKhaata</h1>
        <p className="font-semibold text-stone-700">{data?.shop ?? 'Voice-first ledger'}</p>
      </div>
      {!data && <Loading error={error} />}
      {data && !selected && (
        <>
          <p className="font-bold">Who is using the app?</p>
          <div className="grid w-full max-w-md grid-cols-2 gap-3 md:max-w-2xl md:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
            {data.staff.map((s) => (
              <button key={s.id} className="card flex min-h-32 flex-col items-center justify-center gap-1 active:bg-stone-100" onClick={() => { setSelected(s); setPin(''); setMessage(''); }}>
                <span className="flex size-14 items-center justify-center rounded-full bg-brand text-2xl font-bold text-white">{s.name[0]}</span>
                <span className="text-lg font-bold">{s.name}</span>
                <span className="text-xs font-semibold text-stone-600 uppercase">{s.role}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {selected && (
        <div className="w-full max-w-72 space-y-4 text-center">
          <p className="text-lg font-bold">Enter PIN for {selected.name}</p>
          <div className="flex justify-center gap-3" aria-label={`${pin.length} of 4 digits entered`}>
            {[0, 1, 2, 3].map((i) => <span key={i} className={`size-5 rounded-full border-2 border-brand ${i < pin.length ? 'bg-brand' : ''}`} />)}
          </div>
          {message && <Notice tone="error">{message}</Notice>}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} className="btn-secondary min-h-16 text-2xl" onClick={() => press(d)} autoFocus={d === '1'}>{d}</button>)}
            <button className="btn text-sm" onClick={() => setSelected(null)}>Back</button>
            <button className="btn-secondary min-h-16 text-2xl" onClick={() => press('0')}>0</button>
            <button className="btn text-2xl" onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete digit">⌫</button>
          </div>
        </div>
      )}
    </main>
  );
}
