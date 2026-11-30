import { useState } from 'react';
import type { Staff } from '../../../shared/types';
import { Loading, Notice } from '../components/ui';
import { useData } from '../hooks/useData';
import { api, setToken } from '../lib/api';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const { data, error } = useData<{ shop: string; staff: Staff[] }>('/auth/staff', 0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const signIn = async (staffId: number) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ token: string }>('/auth/login', { json: { staff_id: staffId } });
      setToken(result.token);
      onLogin();
    } catch (e) {
      setMessage((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center gap-5 bg-paper px-4 py-8 sm:justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-black text-brand">BolKhaata</h1>
        <p className="font-semibold text-stone-700">{data?.shop ?? 'Voice-first ledger'}</p>
      </div>
      {!data && <Loading error={error} />}
      {message && <Notice tone="error">{message}</Notice>}
      {data && (
        <>
          <p className="font-bold">Who is using the app?</p>
          <div className="grid w-full max-w-md grid-cols-2 gap-3 md:max-w-2xl md:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
            {data.staff.map((s) => (
              <button key={s.id} disabled={busy} className="card flex min-h-32 flex-col items-center justify-center gap-1 active:bg-stone-100" onClick={() => signIn(s.id)}>
                <span className="flex size-14 items-center justify-center rounded-full bg-brand text-2xl font-bold text-white">{s.name[0]}</span>
                <span className="text-lg font-bold">{s.name}</span>
                <span className="text-xs font-semibold text-stone-600 uppercase">{s.role}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
