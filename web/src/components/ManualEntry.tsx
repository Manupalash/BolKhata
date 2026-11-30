/** Manual entry and editing. It builds the same DraftInput as voice, so it commits the same way. */
import { useState } from 'react';
import type { Customer, DraftInput, EntityRef, EntryType, NewCustomerInput, NewProductInput, PaymentHint, Product, SpokenLang } from '../../../shared/types';
import { useApp, type Flow } from '../context';
import { useData } from '../hooks/useData';
import { formatPaise, rupeeInput, toPaise } from '../lib/format';
import { NewCustomerForm, NewProductForm } from './NewRecordForm';
import { Loading, Notice, Sheet } from './ui';

interface Row {
  key: number;
  ref: EntityRef<NewProductInput> | null;
  qty: string;
  rate: string;
}

const matched = <N,>(id: number, name: string, spoken = ''): EntityRef<N> =>
  ({ status: 'matched', id, name, spoken, candidates: [], suggestions: [] });

const created = <N extends { name: string }>(value: N): EntityRef<N> =>
  ({ status: 'new', name: value.name, spoken: '', candidates: [], suggestions: [], new: value });

/** Value used by the selects: an id, "new", or a still-unresolved spoken name. */
const refValue = (ref: EntityRef | null) =>
  !ref ? '' : ref.status === 'matched' ? String(ref.id) : ref.status === 'new' ? 'new' : 'unresolved';

let nextKey = 1;
const emptyRow = (): Row => ({ key: nextKey++, ref: null, qty: '1', rate: '' });

type ManualFlow = Extract<Flow, { kind: 'manual' }>;

export default function ManualEntry({ flow }: { flow: ManualFlow }) {
  const { version, setFlow } = useApp();
  const customers = useData<Customer[]>('/customers', version);
  const products = useData<Product[]>('/products', version);
  const close = () => setFlow({ kind: 'idle' });
  return (
    <Sheet title={flow.meta.replaces ? `Edit entry #${flow.meta.replaces}` : 'Manual entry'} onClose={close}>
      {customers.data && products.data
        ? <Form flow={flow} customers={customers.data} products={products.data} />
        : <Loading error={customers.error ?? products.error} />}
    </Sheet>
  );
}

function Form({ flow, customers, products }: { flow: ManualFlow; customers: Customer[]; products: Product[] }) {
  const { review, shop } = useApp();
  const initial = flow.initial;
  const [type, setType] = useState<EntryType>(initial?.type ?? 'sale');
  const [customer, setCustomer] = useState(initial?.customer ?? null);
  const [rows, setRows] = useState<Row[]>(() =>
    initial?.items.length
      ? initial.items.map((i) => ({ key: nextKey++, ref: i.product, qty: String(i.qty), rate: rupeeInput(i.rate_paise) }))
      : [emptyRow()]);
  const [payment, setPayment] = useState<PaymentHint>(
    initial ? (initial.payment_hint === 'none' ? (initial.type === 'return' ? 'full_credit' : 'full_paid') : initial.payment_hint) : 'full_paid');
  const [paid, setPaid] = useState(rupeeInput(initial?.paid_paise ?? null));
  const [adding, setAdding] = useState<'customer' | number | null>(null);
  const [error, setError] = useState('');

  const update = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const rowRate = (r: Row) => {
    const record = r.ref?.status === 'new' ? r.ref.new : products.find((p) => p.id === r.ref?.id);
    return toPaise(r.rate) ?? record?.default_rate_paise ?? 0;
  };
  const total = rows.reduce((sum, r) => sum + Math.round((Number(r.qty) || 0) * rowRate(r)), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const isPayment = type === 'payment';
    if (!isPayment && rows.some((r) => !r.ref)) return setError('Choose a product for every line.');
    if ((isPayment || type === 'return') && !customer) return setError('Choose a customer.');
    const amount = toPaise(paid);
    if ((isPayment || payment === 'amount') && amount === null) return setError('Enter the amount.');
    const language: SpokenLang = initial?.language ?? shop.default_lang;
    const input: DraftInput = {
      type,
      language,
      customer: type === 'purchase' ? null : customer,
      items: isPayment ? [] : rows.map((r) => ({
        product: r.ref!,
        qty: Number(r.qty),
        unit: null,
        rate_paise: toPaise(r.rate),
      })),
      payment_hint: isPayment ? 'amount' : type === 'purchase' ? 'full_paid' : payment,
      paid_paise: isPayment || payment === 'amount' ? amount : null,
      spoken_total_paise: null,
      corrections: initial?.corrections ?? [],
    };
    void review(input, flow.meta);
  };

  if (adding === 'customer') {
    return (
      <NewCustomerForm
        initial={{ name: customer && customer.status !== 'matched' ? customer.name : '', phone: '', lang: shop.default_lang }}
        onSave={(value: NewCustomerInput) => { setCustomer(created(value)); setAdding(null); }}
      />
    );
  }
  if (adding !== null) {
    const row = rows.find((r) => r.key === adding)!;
    return (
      <NewProductForm
        initial={{ name: row.ref && row.ref.status !== 'matched' ? row.ref.name : '', unit: 'piece', default_rate_paise: toPaise(row.rate) ?? 0, stock_qty: type === 'sale' ? Number(row.qty) || 0 : 0, low_stock_at: 5 }}
        onSave={(value) => { update(row.key, { ref: created(value) }); setAdding(null); }}
      />
    );
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {flow.message && <Notice>{flow.message}</Notice>}
      {flow.meta.transcript && <p className="rounded-xl bg-stone-200 p-3 text-sm">“{flow.meta.transcript}”</p>}
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Entry type">
        {(['sale', 'payment', 'return', 'purchase'] as const).map((t) => (
          <button type="button" key={t} role="radio" aria-checked={type === t}
            className={`btn px-1 text-sm capitalize ${type === t ? 'bg-brand text-white' : 'border-2 border-stone-300 bg-white'}`}
            onClick={() => { setType(t); if (t === 'return') setPayment('full_credit'); if (t === 'sale') setPayment('full_paid'); }}>
            {t}
          </button>
        ))}
      </div>

      {type !== 'purchase' && (
        <label className="block"><span className="label">Customer</span>
          <select
            className="field"
            value={refValue(customer)}
            onChange={(e) => {
              if (e.target.value === 'add') return setAdding('customer');
              const found = customers.find((c) => String(c.id) === e.target.value);
              setCustomer(found ? matched(found.id, found.name, customer?.spoken) : null);
            }}
          >
            <option value="">{type === 'sale' ? 'Walk-in (cash)' : 'Choose…'}</option>
            {customer?.status === 'new' && <option value="new">{customer.name} (new)</option>}
            {refValue(customer) === 'unresolved' && <option value="unresolved">“{customer!.spoken}” — pick one</option>}
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.balance_paise ? ` · due ${formatPaise(c.balance_paise)}` : ''}</option>)}
            <option value="add">+ New customer</option>
          </select>
        </label>
      )}

      {type !== 'payment' && rows.map((row, index) => (
        <fieldset key={row.key} className="card space-y-2 p-3">
          <div className="flex items-center gap-2">
            <select
              className="field"
              aria-label={`Product ${index + 1}`}
              value={refValue(row.ref)}
              onChange={(e) => {
                if (e.target.value === 'add') return setAdding(row.key);
                const found = products.find((p) => String(p.id) === e.target.value);
                update(row.key, { ref: found ? matched(found.id, found.name, row.ref?.spoken) : null });
              }}
            >
              <option value="">Product…</option>
              {row.ref?.status === 'new' && <option value="new">{row.ref.name} (new)</option>}
              {refValue(row.ref) === 'unresolved' && <option value="unresolved">“{row.ref!.spoken}” — pick one</option>}
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock_qty} {p.unit})</option>)}
              <option value="add">+ New product</option>
            </select>
            {rows.length > 1 && <button type="button" className="btn-secondary min-w-12" aria-label="Remove line" onClick={() => setRows(rows.filter((r) => r.key !== row.key))}>✕</button>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label><span className="label">Qty</span>
              <input className="field" type="number" inputMode="decimal" min="0.001" step="0.001" required value={row.qty} onChange={(e) => update(row.key, { qty: e.target.value })} />
            </label>
            <label><span className="label">Rate ₹</span>
              <input className="field" type="number" inputMode="decimal" min="0" step="0.01" placeholder={rowRate({ ...row, rate: '' }) ? String(rowRate({ ...row, rate: '' }) / 100) : ''} value={row.rate} onChange={(e) => update(row.key, { rate: e.target.value })} />
            </label>
          </div>
        </fieldset>
      ))}
      {type !== 'payment' && (
        <>
          <button type="button" className="btn-secondary w-full" onClick={() => setRows([...rows, emptyRow()])}>+ Add item</button>
          <p className="text-right text-xl font-extrabold">Total {formatPaise(total)}</p>
        </>
      )}

      {(type === 'sale' || type === 'return') && (
        <label className="block"><span className="label">{type === 'sale' ? 'Payment' : 'Refund'}</span>
          <select className="field" value={payment} onChange={(e) => setPayment(e.target.value as PaymentHint)}>
            {type === 'sale' ? (
              <><option value="full_paid">Fully paid</option><option value="half_credit">Half credit</option><option value="full_credit">Full credit</option><option value="amount">Part paid (enter amount)</option></>
            ) : (
              <><option value="full_credit">Reduce what they owe</option><option value="full_paid">Refund all in cash</option><option value="half_credit">Refund half in cash</option><option value="amount">Refund an amount</option></>
            )}
          </select>
        </label>
      )}
      {(type === 'payment' || ((type === 'sale' || type === 'return') && payment === 'amount')) && (
        <label className="block"><span className="label">Amount ₹</span>
          <input className="field text-2xl font-bold" type="number" inputMode="decimal" min="0" step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} />
        </label>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      <button className="btn-primary min-h-14 w-full text-lg">Review entry</button>
    </form>
  );
}
