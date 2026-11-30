import { useState } from 'react';
import type { CommitResponse, Customer, DraftInput, Entry, Staff } from '../../../shared/types';
import { useApp } from '../context';
import { EntryRow } from '../components/EntryRow';
import { Loading, Notice, PageTitle } from '../components/ui';
import { useData } from '../hooks/useData';
import { api, ApiError } from '../lib/api';
import { todayIST } from '../lib/format';

/** Rebuilds an editable draft from a saved entry. */
function toInput(e: Entry, language: DraftInput['language']): DraftInput {
  const ref = (id: number, name: string) => ({ status: 'matched' as const, id, name, spoken: '', candidates: [], suggestions: [] });
  return {
    type: e.type,
    language,
    customer: e.customer_id ? ref(e.customer_id, e.customer_name!) : null,
    items: e.items.map((i) => ({ product: ref(i.product_id, i.name), qty: i.qty, unit: null, rate_paise: i.rate_paise })),
    payment_hint: e.type === 'payment' ? 'amount' : e.pending_paise === 0 ? 'full_paid' : e.paid_paise === 0 ? 'full_credit' : 'amount',
    paid_paise: e.paid_paise,
    spoken_total_paise: null,
    corrections: [],
  };
}

export default function History() {
  const { version, staff: me, shop, refresh, manual } = useApp();
  const [filters, setFilters] = useState({ today: false, customer: '', staff: '', type: '' });
  const [error, setError] = useState<{ message: string; retryId?: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const query = new URLSearchParams();
  if (filters.today) query.set('date', todayIST());
  if (filters.customer) query.set('customer_id', filters.customer);
  if (filters.staff) query.set('staff_id', filters.staff);
  if (filters.type) query.set('type', filters.type);
  const entries = useData<Entry[]>(`/entries?${query}`, version);
  const customers = useData<Customer[]>('/customers', version);
  const staff = useData<Staff[]>('/staff', version);

  const act = async (id: number, action: 'undo' | 'redo', allowNegative = false) => {
    setBusy(true);
    setError(null);
    try {
      await api<CommitResponse>(`/entries/${id}/${action}`, { json: { allow_negative: allowNegative } });
      refresh();
    } catch (e) {
      const err = e as ApiError;
      setError({ message: err.message, retryId: err.code === 'STOCK_INSUFFICIENT' ? id : undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <PageTitle>History</PageTitle>
      {me.role !== 'owner' && <p className="text-sm text-stone-600">Showing your entries.</p>}
      <div className={`grid grid-cols-2 gap-2 ${me.role === 'owner' ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
        <button aria-pressed={filters.today} className={`btn ${filters.today ? 'bg-ink text-white' : 'border-2 border-stone-300 bg-white'}`} onClick={() => setFilters({ ...filters, today: !filters.today })}>Today only</button>
        <select className="field" aria-label="Filter by type" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
          <option value="">All types</option><option value="sale">Sales</option><option value="payment">Payments</option><option value="return">Returns</option><option value="purchase">Purchases</option>
        </select>
        <select className="field" aria-label="Filter by customer" value={filters.customer} onChange={(e) => setFilters({ ...filters, customer: e.target.value })}>
          <option value="">All customers</option>
          {customers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {me.role === 'owner' && (
          <select className="field" aria-label="Filter by staff" value={filters.staff} onChange={(e) => setFilters({ ...filters, staff: e.target.value })}>
            <option value="">All staff</option>
            {staff.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>
      {error && (
        <div className="sticky top-2 z-10">
          <Notice tone="error">
            {error.message}
            {error.retryId && <button className="btn-danger mt-2 w-full" onClick={() => act(error.retryId!, 'redo', true)}>Redo anyway</button>}
          </Notice>
        </div>
      )}
      {entries.data ? (
        <ul className="grid gap-2 lg:grid-cols-2 lg:items-start">
          {entries.data.map((e) => (
            <EntryRow
              key={e.id}
              entry={e}
              actions={(e.can_undo || e.can_redo) && (
                <div className="flex gap-2 border-t border-stone-200 p-2">
                  {e.can_undo && <button className="btn-secondary flex-1" disabled={busy} onClick={() => act(e.id, 'undo')}>↶ Undo</button>}
                  {e.can_undo && !e.adjustment && <button className="btn-secondary flex-1" disabled={busy} onClick={() => manual(toInput(e, shop.default_lang), e.id)}>✎ Edit</button>}
                  {e.can_redo && <button className="btn-secondary flex-1" disabled={busy} onClick={() => act(e.id, 'redo')}>↷ Redo</button>}
                </div>
              )}
            />
          ))}
          {!entries.data.length && <li className="card text-stone-600">No entries match these filters.</li>}
        </ul>
      ) : <Loading error={entries.error} />}
    </div>
  );
}
