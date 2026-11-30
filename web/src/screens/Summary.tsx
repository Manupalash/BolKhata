import { useState } from 'react';
import type { Staff, Summary as DaySummary } from '../../../shared/types';
import { useApp } from '../context';
import { Loading, PageTitle, Stat } from '../components/ui';
import { useData } from '../hooks/useData';
import { formatPaise, todayIST } from '../lib/format';

export default function Summary() {
  const { version, staff: me } = useApp();
  const [date, setDate] = useState(todayIST);
  const [staffId, setStaffId] = useState('');
  const staff = useData<Staff[]>('/staff', version);
  const { data, error } = useData<DaySummary>(`/summary?date=${date}${staffId ? `&staff_id=${staffId}` : ''}`, version);

  return (
    <div className="space-y-3">
      <PageTitle>Daily summary</PageTitle>
      <div className="grid grid-cols-2 gap-2 md:max-w-lg">
        <input className="field" type="date" aria-label="Date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} />
        <select className="field" aria-label="Filter by staff" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
          <option value="">{me.role === 'owner' ? 'All staff' : 'Whole shop'}</option>
          {staff.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      {!data ? <Loading error={error} /> : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3">
            <Stat label="Sales" paise={data.sales_paise} />
            <Stat label="Credit given" paise={data.credit_paise} tone="text-red-800" />
            <Stat label="Payments received" paise={data.payments_paise} tone="text-green-800" />
            <Stat label="Returns" paise={data.returns_paise} />
            <Stat label="Cash from sales" paise={data.cash_sales_paise} />
            <Stat label="Purchases" paise={data.purchases_paise} />
          </div>
          <p className="text-sm text-stone-600">{data.entry_count} entries (undone entries are not counted)</p>
          <div className="grid gap-3 md:grid-cols-2 md:items-start">
          <section className="card">
            <h2 className="mb-2 font-bold">Top customers</h2>
            {data.top_customers.map((c) => (
              <a key={c.id} href={`#/customers/${c.id}`} className="flex min-h-12 items-center justify-between border-t border-stone-100">
                <span>{c.name}</span><strong className="tabular-nums">{formatPaise(c.sales_paise)}</strong>
              </a>
            ))}
            {!data.top_customers.length && <p className="text-stone-600">No customer sales on this day.</p>}
          </section>
          <section className="card">
            <h2 className="mb-2 font-bold">Low stock now</h2>
            {data.low_stock.map((p) => (
              <p key={p.id} className="flex justify-between py-1 text-red-800"><span>{p.name}</span><strong>{p.stock_qty} {p.unit}</strong></p>
            ))}
            {!data.low_stock.length && <p className="text-stone-600">Nothing is running low.</p>}
          </section>
          </div>
        </>
      )}
    </div>
  );
}
