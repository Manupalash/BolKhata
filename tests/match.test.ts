import { describe, expect, it } from 'vitest';
import { classifyReply } from '../shared/replies';
import { listCustomers, listProducts } from '../server/src/services/catalog';
import { aliasOffer, resolveName, stripHonorifics } from '../server/src/services/match';
import { freshDb } from './helpers';

const t = freshDb();
const customers = listCustomers(t.db);
const products = listProducts(t.db);
const who = (spoken: string, normalized = spoken) => resolveName(spoken, normalized, customers, 0.75);
const what = (spoken: string) => resolveName(spoken, spoken, products, 0.75);

describe('alias hits', () => {
  it.each([
    ['RK', 'Ramesh Kumar'], ['rk', 'Ramesh Kumar'], ['Ramesh anna', 'Ramesh Kumar'], ['Lakshmi amma', 'Lakshmi Devi'],
    ['Abdul bhai', 'Abdul Rahman'], ['Venkat garu', 'Venkat Rao'], ['Ramesh Reddy', 'Ramesh Reddy'], ['Priya', 'Priya Textiles'],
  ])('%s -> %s', (spoken, name) => expect(who(spoken)).toMatchObject({ status: 'matched', name }));

  it.each([
    ['Kanchi silk', 'Kanchi Silk Saree'], ['toor dal', 'Toor Dal'], ['chai patti', 'Tea Powder'], ['oil', 'Sunflower Oil'],
    ['Pochampalli', 'Pochampally Saree'], ['cotton saree', 'Cotton Saree'], ['bedsheets', 'Bedsheet'], ['soap', 'Soap'],
  ])('product %s -> %s', (spoken, name) => expect(what(spoken)).toMatchObject({ status: 'matched', name }));
});

describe('honorific stripping', () => {
  it('drops honorifics but never the whole name', () => {
    expect(stripHonorifics('Venkat Garu')).toBe('venkat');
    expect(stripHonorifics('Abdul bhai, ji')).toBe('abdul');
    expect(stripHonorifics('Anna')).toBe('anna');
  });
  it('matches names carrying an honorific the alias list does not have', () => {
    expect(who('Venkat sir')).toMatchObject({ status: 'matched', name: 'Venkat Rao' });
    expect(who('Priya ji', 'Priya')).toMatchObject({ status: 'matched', name: 'Priya Textiles' });
  });
});

describe('ambiguous pairs', () => {
  it('asks which Ramesh', () => {
    const ref = who('Ramesh');
    expect(ref.status).toBe('ambiguous');
    expect(ref.candidates.map((c) => c.name).sort()).toEqual(['Ramesh Kumar', 'Ramesh Reddy']);
  });
  it('asks which saree', () => expect(what('saree').status).toBe('ambiguous'));
});

describe('no match', () => {
  it.each(['Suresh', 'Ramesh Gupta', 'Ravi ke customer', 'Mahesh'])('%s is unknown, never auto-matched', (name) => {
    const ref = who(name);
    expect(ref.status).toBe('unknown');
    expect(ref.suggestions).toHaveLength(3);
  });
  it('unknown product', () => expect(what('pressure cooker').status).toBe('unknown'));
});

describe('nickname offers', () => {
  const rk = customers.find((c) => c.name === 'Ramesh Kumar')!.id;
  it('offers a genuinely new nickname', () => expect(aliasOffer('rameshu', rk, customers)).toBe('Rameshu'));
  it('does not offer partial or already known names', () => {
    expect(aliasOffer('Ramesh', rk, customers)).toBeUndefined();
    expect(aliasOffer('RK', rk, customers)).toBeUndefined();
  });
});

describe('spoken replies', () => {
  it.each(['haan', 'Ha', 'yes', 'theek hai', 'Theek hai ji', 'avunu', 'हाँ', 'అవును', 'ok add karun'])('%s confirms', (r) => expect(classifyReply(r)).toBe('yes'));
  it.each(['nahi', 'No.', 'cancel', 'vaddu', 'नहीं'])('%s cancels', (r) => expect(classifyReply(r)).toBe('no'));
  it('understands edit and corrections', () => {
    expect(classifyReply('edit karo')).toBe('edit');
    expect(classifyReply('nahi, 12 piece')).toBe('correction');
  });
  it.each(['haan nahi', 'ramesh reddy', 'ji', '', 'yes but change the rate to 100'])('"%s" never confirms', (r) => expect(classifyReply(r)).not.toBe('yes'));
});
