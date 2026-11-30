const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** ₹1,24,500 (Indian digit grouping). Money is always integer paise internally. */
export function formatPaise(paise: number): string {
  return inr.format(paise / 100);
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/** Quantities may be fractional (kg, meter); keep 3 decimals to avoid float drift. */
export function roundQty(qty: number): number {
  return Math.round(qty * 1000) / 1000;
}

export function lineTotal(qty: number, ratePaise: number): number {
  return Math.round(qty * ratePaise);
}
