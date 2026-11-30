import { openDb } from '../server/src/db/client';
import { seedIfEmpty } from '../server/src/db/seed';
import { listCustomers, listProducts } from '../server/src/services/catalog';

export function freshDb() {
  const handle = openDb(':memory:');
  seedIfEmpty(handle.db, handle.sqlite);
  const customer = (name: string) => listCustomers(handle.db).find((c) => c.name === name)!;
  const product = (name: string) => listProducts(handle.db).find((p) => p.name === name)!;
  return { ...handle, customer, product };
}

export const owner = { id: 1, role: 'owner' as const };
export const ravi = { id: 2, role: 'staff' as const };
