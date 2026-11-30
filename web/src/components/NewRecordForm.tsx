/** The pre-filled form shown after the user agrees to add an unknown customer or product. */
import { useState } from 'react';
import { UNITS, type Lang, type NewCustomerInput, type NewProductInput } from '../../../shared/types';
import { rupeeInput, toPaise } from '../lib/format';

export function NewCustomerForm({ initial, onSave }: { initial: NewCustomerInput; onSave: (value: NewCustomerInput) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave({ ...value, name: value.name.trim() }); }}>
      <label className="block"><span className="label">Customer name</span>
        <input className="field" required value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} />
      </label>
      <label className="block"><span className="label">Phone (for WhatsApp)</span>
        <input className="field" type="tel" inputMode="tel" pattern="[+0-9 \-]*" value={value.phone ?? ''} onChange={(e) => setValue({ ...value, phone: e.target.value })} />
      </label>
      <label className="block"><span className="label">Message language</span>
        <select className="field" value={value.lang} onChange={(e) => setValue({ ...value, lang: e.target.value as Lang })}>
          <option value="te">Telugu</option><option value="hi">Hindi</option><option value="en">English</option>
        </select>
      </label>
      <button className="btn-primary w-full">Add customer</button>
    </form>
  );
}

export function NewProductForm({ initial, onSave }: { initial: NewProductInput; onSave: (value: NewProductInput) => void }) {
  const [name, setName] = useState(initial.name);
  const [unit, setUnit] = useState(initial.unit || 'piece');
  const [rate, setRate] = useState(initial.default_rate_paise ? rupeeInput(initial.default_rate_paise) : '');
  const [stock, setStock] = useState(String(initial.stock_qty));
  const [low, setLow] = useState(String(initial.low_stock_at));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name: name.trim(), unit, default_rate_paise: toPaise(rate) ?? 0, stock_qty: Number(stock), low_stock_at: Number(low) });
      }}
    >
      <label className="block"><span className="label">Product name</span>
        <input className="field" required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label><span className="label">Unit</span>
          <select className="field" value={unit} onChange={(e) => setUnit(e.target.value)}>
            {UNITS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
        <label><span className="label">Selling rate ₹</span>
          <input className="field" required type="number" min="0.01" step="0.01" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </label>
        <label><span className="label">Stock before this entry</span>
          <input className="field" required type="number" min="0" step="0.001" inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} />
        </label>
        <label><span className="label">Low-stock alert at</span>
          <input className="field" required type="number" min="0" step="0.001" inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} />
        </label>
      </div>
      <button className="btn-primary w-full">Add product</button>
    </form>
  );
}
