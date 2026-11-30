import { useState } from 'react';
import type { CommitRequest, Product } from '../../../shared/types';
import { roundQty } from '../../../shared/money';
import { useApp } from '../context';
import { Loading, Notice, PageTitle, Sheet } from '../components/ui';
import { useData } from '../hooks/useData';
import { api } from '../lib/api';
import { formatPaise, rupeeInput, toPaise, uuid } from '../lib/format';

/** Stock never changes silently: both options create a ledger entry that can be undone. */
function AdjustSheet({ product, onClose }: { product: Product; onClose: () => void }) {
  const { refresh, showUndo } = useApp();
  const [mode, setMode] = useState<'received' | 'count'>('received');
  const [qty, setQty] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [key] = useState(uuid);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const adjustment = mode === 'count';
    const change = adjustment ? roundQty(Number(qty) - product.stock_qty) : roundQty(Number(qty));
    if (change === 0) return setError('That is already the current stock.');
    const ratePaise = adjustment ? 0 : (toPaise(rate) ?? 0);
    const request: CommitRequest = {
      idempotency_key: key,
      type: 'purchase',
      adjustment,
      customer: null,
      items: [{ product: { id: product.id }, qty: change, rate_paise: ratePaise }],
      paid_paise: 0,
      source: 'manual',
    };
    setSaving(true);
    try {
      const response = await api<Parameters<typeof showUndo>[0]>('/entries', { json: request });
      refresh();
      showUndo(response);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Sheet title={product.name} onClose={onClose}>
      <form className="space-y-3" onSubmit={save}>
        <p>Now in stock: <strong>{product.stock_qty} {product.unit}</strong> · sells at {formatPaise(product.default_rate_paise)}</p>
        <div className="grid grid-cols-2 gap-2">
          {([['received', 'Stock received'], ['count', 'Fix the count']] as const).map(([value, label]) => (
            <button type="button" key={value} aria-pressed={mode === value} className={`btn ${mode === value ? 'bg-brand text-white' : 'border-2 border-stone-300 bg-white'}`} onClick={() => { setMode(value); setQty(''); setError(''); }}>{label}</button>
          ))}
        </div>
        <label className="block"><span className="label">{mode === 'received' ? `Quantity received (${product.unit})` : `Correct stock now (${product.unit})`}</span>
          <input className="field text-2xl font-bold" required autoFocus type="number" inputMode="decimal" min={mode === 'received' ? 0.001 : 0} step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} />
        </label>
        {mode === 'received' && (
          <label className="block"><span className="label">Purchase rate ₹ per {product.unit}</span>
            <input className="field" required type="number" inputMode="decimal" min="0" step="0.01" placeholder={rupeeInput(product.default_rate_paise)} value={rate} onChange={(e) => setRate(e.target.value)} />
          </label>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn-primary w-full" disabled={saving}>{mode === 'received' ? 'Record purchase' : 'Record adjustment'}</button>
      </form>
    </Sheet>
  );
}

export default function Stock() {
  const { version } = useApp();
  const { data, error } = useData<Product[]>('/products', version);
  const [selected, setSelected] = useState<Product | null>(null);
  if (!data) return <Loading error={error} />;
  const low = data.filter((p) => p.low).length;
  return (
    <div className="space-y-3">
      <PageTitle>Stock</PageTitle>
      {low > 0 && <Notice tone="error">{low} product{low > 1 ? 's are' : ' is'} low on stock</Notice>}
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {data.map((p) => (
          <li key={p.id} className="flex">
            <button className={`card flex min-h-16 w-full items-center justify-between gap-3 text-left ${p.low ? 'border-2 border-red-700 bg-red-50' : ''}`} onClick={() => setSelected(p)}>
              <span>
                <span className="block font-bold">{p.name}</span>
                <span className="block text-sm text-stone-700">{formatPaise(p.default_rate_paise)} / {p.unit}</span>
                {p.low && <span className="text-xs font-bold text-red-800 uppercase">⚠ Low stock (alert at {p.low_stock_at})</span>}
              </span>
              <span className={`text-right text-2xl font-extrabold tabular-nums ${p.low ? 'text-red-800' : ''}`}>{p.stock_qty}<span className="block text-xs font-semibold">{p.unit}</span></span>
            </button>
          </li>
        ))}
      </ul>
      {selected && <AdjustSheet product={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
