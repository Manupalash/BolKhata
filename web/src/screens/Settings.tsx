/** Owner only: staff, shop details and a read-only view of the AI providers. */
import { useState } from 'react';
import type { Lang, Role, Shop, Staff } from '../../../shared/types';
import { useApp } from '../context';
import { Loading, Notice, PageTitle } from '../components/ui';
import { useData } from '../hooks/useData';
import { api } from '../lib/api';

export default function Settings() {
  const { staff: me, shop, setShop, health, version, refresh } = useApp();
  const staff = useData<Staff[]>('/staff', version);
  const [details, setDetails] = useState(shop);
  const [adding, setAdding] = useState<{ name: string; pin: string; role: Role }>({ name: '', pin: '', role: 'staff' });
  const [note, setNote] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  if (me.role !== 'owner') return <Notice>Only the owner can open settings.</Notice>;

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      setNote({ tone: 'info', text: done });
      refresh();
    } catch (e) {
      setNote({ tone: 'error', text: (e as Error).message });
    }
  };

  const status = (label: string, on: boolean, text: string) => (
    <p className="flex min-h-10 items-center justify-between gap-2 border-t border-stone-100">
      <span>{label}</span>
      <span className={`text-right font-bold ${on ? 'text-green-800' : 'text-amber-800'}`}>{on ? '● ' : '○ '}{text}</span>
    </p>
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
      <div className="lg:col-span-2 lg:space-y-4">
      <PageTitle>Staff &amp; settings</PageTitle>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      </div>

      <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => setShop(await api<Shop>('/shop', { method: 'PATCH', json: details })), 'Shop saved.'); }}>
        <h2 className="font-bold">Shop</h2>
        <label className="block"><span className="label">Shop name</span><input className="field" required value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} /></label>
        <label className="block"><span className="label">Owner name</span><input className="field" required value={details.owner_name} onChange={(e) => setDetails({ ...details, owner_name: e.target.value })} /></label>
        <label className="block"><span className="label">Default language</span>
          <select className="field" value={details.default_lang} onChange={(e) => setDetails({ ...details, default_lang: e.target.value as Lang })}>
            <option value="te">Telugu</option><option value="hi">Hindi</option><option value="en">English</option>
          </select>
        </label>
        <button className="btn-primary w-full">Save shop</button>
      </form>

      <section className="card space-y-2">
        <h2 className="font-bold">Staff</h2>
        {!staff.data && <Loading error={staff.error} />}
        {staff.data?.filter((s) => s.active).map((s) => (
          <div key={s.id} className="flex min-h-14 items-center justify-between gap-2 border-t border-stone-100">
            <span><strong>{s.name}</strong> <span className="text-sm text-stone-600">{s.role}</span></span>
            <span className="flex gap-2">
              <button className="btn-secondary px-3 text-sm" onClick={() => {
                const pin = window.prompt(`New 4-digit PIN for ${s.name}`);
                if (pin) void run(() => api(`/staff/${s.id}`, { method: 'PATCH', json: { pin } }), 'PIN changed. They must sign in again.');
              }}>PIN</button>
              {s.id !== me.id && <button className="btn-danger px-3 text-sm" onClick={() => {
                if (window.confirm(`Remove ${s.name}? Their past entries stay in history.`)) void run(() => api(`/staff/${s.id}`, { method: 'PATCH', json: { active: false } }), `${s.name} removed.`);
              }}>Remove</button>}
            </span>
          </div>
        ))}
        <form className="space-y-2 border-t-2 border-stone-200 pt-3" onSubmit={(e) => {
          e.preventDefault();
          void run(async () => { await api('/staff', { json: adding }); setAdding({ name: '', pin: '', role: 'staff' }); }, 'Staff added.');
        }}>
          <input className="field" required placeholder="Name" aria-label="New staff name" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <input className="field" required inputMode="numeric" pattern="\d{4}" maxLength={4} type="password" autoComplete="off" placeholder="4-digit PIN" aria-label="New staff PIN" value={adding.pin} onChange={(e) => setAdding({ ...adding, pin: e.target.value })} />
            <select className="field" aria-label="New staff role" value={adding.role} onChange={(e) => setAdding({ ...adding, role: e.target.value as Role })}><option value="staff">Staff</option><option value="owner">Owner</option></select>
          </div>
          <button className="btn-secondary w-full">+ Add staff</button>
        </form>
      </section>

      <section className="card">
        <h2 className="mb-2 font-bold">AI providers (read only)</h2>
        {health ? (
          <>
            {status('Voice parsing', health.llm, health.llm ? health.llmModel! : 'Key not set')}
            {status('Speech-to-text', health.stt, health.stt ? health.sttProvider : 'Browser (no server key)')}
            {status('Read-back voice', true, health.tts)}
          </>
        ) : <Loading />}
        <p className="mt-2 text-sm text-stone-600">Change providers with environment variables, then restart. Keys stay on the server.</p>
      </section>
    </div>
  );
}
