/** wa.me button; asks for the phone inline when missing, or lets the message be copied. */
import { useState } from 'react';
import type { WhatsAppMessage } from '../../../shared/types';
import { useApp } from '../context';
import { api } from '../lib/api';

interface Props {
  initial: WhatsAppMessage;
  customerId: number;
  reload: () => Promise<WhatsAppMessage>;
  label?: string;
}

export function WhatsAppShare({ initial, customerId, reload, label = 'Send on WhatsApp' }: Props) {
  const { refresh } = useApp();
  const [updated, setUpdated] = useState<WhatsAppMessage | null>(null);
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const share = updated ?? initial;

  const savePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phone.replace(/\D/g, '').length < 10) return setNote('Enter at least 10 digits.');
    try {
      await api(`/customers/${customerId}`, { method: 'PATCH', json: { phone } });
      setUpdated(await reload());
      setNote('');
      refresh();
    } catch (err) {
      setNote((err as Error).message);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share.message);
      setNote('Message copied.');
    } catch {
      setNote('Could not copy. Select the message text above.');
    }
  };

  return (
    <div className="space-y-2">
      <p className="rounded-xl bg-green-50 p-3 text-sm whitespace-pre-line select-all">{share.message}</p>
      {share.url ? (
        <a className="btn w-full bg-green-800 text-white" href={share.url} target="_blank" rel="noopener noreferrer">{label}</a>
      ) : (
        <form className="flex gap-2" onSubmit={savePhone}>
          <input className="field" type="tel" inputMode="tel" placeholder="Customer phone" aria-label="Customer phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="btn-primary">Save</button>
        </form>
      )}
      <button className="btn-secondary w-full" onClick={copy}>Copy message</button>
      {note && <p className="text-sm font-semibold" role="status">{note}</p>}
    </div>
  );
}
