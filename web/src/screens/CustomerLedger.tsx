import type { DraftInput, Ledger, WhatsAppMessage } from '../../../shared/types';
import { useApp } from '../context';
import { EntryRow } from '../components/EntryRow';
import { Loading, PageTitle } from '../components/ui';
import { WhatsAppShare } from '../components/WhatsAppShare';
import { useData } from '../hooks/useData';
import { api } from '../lib/api';
import { balanceColor, formatPaise } from '../lib/format';

export default function CustomerLedger({ id }: { id: number }) {
  const { version, manual, shop } = useApp();
  const { data, error } = useData<Ledger>(`/customers/${id}`, version);
  if (!data) return <Loading error={error} />;
  const { customer, entries, statement } = data;

  const recordPayment = () => {
    const input: DraftInput = {
      type: 'payment',
      language: shop.default_lang,
      customer: { status: 'matched', id: customer.id, name: customer.name, spoken: '', candidates: [], suggestions: [] },
      items: [],
      payment_hint: 'amount',
      paid_paise: null,
      spoken_total_paise: null,
      corrections: [],
    };
    manual(input);
  };

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="space-y-3 lg:sticky lg:top-6">
      <a className="btn -ml-4 text-brand" href="#/customers">← Customers</a>
      <PageTitle>{customer.name}</PageTitle>
      <div className="card text-center">
        <p className="text-sm font-semibold text-stone-600">{customer.balance_paise < 0 ? 'Advance with shop' : 'Pending balance'}</p>
        <p className={`text-4xl font-extrabold tabular-nums ${balanceColor(customer.balance_paise)}`}>{formatPaise(Math.abs(customer.balance_paise))}</p>
        <p className="text-sm text-stone-600">{customer.phone ?? 'No phone saved'}</p>
      </div>
      <button className="btn-primary w-full" onClick={recordPayment}>₹ Record payment</button>
      <details className="card">
        <summary className="flex min-h-12 cursor-pointer items-center font-bold">WhatsApp statement</summary>
        <WhatsAppShare initial={statement} customerId={customer.id} label="Send statement" reload={async () => (await api<Ledger>(`/customers/${id}`)).statement satisfies WhatsAppMessage} />
      </details>
      </div>
      <ul className="space-y-2">
        {entries.map((e) => <EntryRow key={e.id} entry={e} running={e.running_balance_paise} />)}
        {!entries.length && <li className="card text-stone-600">No entries yet.</li>}
      </ul>
    </div>
  );
}
