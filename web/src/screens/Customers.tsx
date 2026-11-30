import { useState } from 'react';
import type { Customer } from '../../../shared/types';
import { useApp } from '../context';
import { Loading, PageTitle } from '../components/ui';
import { useData } from '../hooks/useData';
import { balanceColor, formatPaise } from '../lib/format';

export default function Customers() {
  const { version } = useApp();
  const { data, error } = useData<Customer[]>('/customers', version);
  const [search, setSearch] = useState('');
  if (!data) return <Loading error={error} />;
  const term = search.trim().toLowerCase();
  const shown = data.filter((c) => [c.name, c.phone ?? '', ...c.aliases].some((s) => s.toLowerCase().includes(term)));
  const owed = data.reduce((sum, c) => sum + Math.max(0, c.balance_paise), 0);
  return (
    <div className="space-y-3">
      <PageTitle>Customers</PageTitle>
      <p className="font-semibold">Total pending <span className="text-xl font-extrabold text-red-800">{formatPaise(owed)}</span></p>
      <input className="field md:max-w-md" type="search" placeholder="Search name, nickname or phone" aria-label="Search customers" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((c) => (
          <li key={c.id}>
            <a href={`#/customers/${c.id}`} className="card flex min-h-16 items-center justify-between gap-3 active:bg-stone-100">
              <span className="min-w-0">
                <span className="block truncate font-bold">{c.name}</span>
                <span className="block truncate text-sm text-stone-600">{c.aliases.join(', ') || c.phone}</span>
              </span>
              <span className={`text-xl font-extrabold tabular-nums ${balanceColor(c.balance_paise)}`}>
                {formatPaise(Math.abs(c.balance_paise))}{c.balance_paise < 0 && <span className="block text-right text-xs">advance</span>}
              </span>
            </a>
          </li>
        ))}
        {!shown.length && <li className="card text-stone-600">No customer matches.</li>}
      </ul>
    </div>
  );
}
