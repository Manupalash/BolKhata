export { formatPaise } from '../../../shared/money';

/** crypto.randomUUID needs a secure context; fall back for plain-http LAN testing. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

export const balanceColor = (paise: number) =>
  paise >= 500_000 ? 'text-red-800' : paise > 0 ? 'text-amber-800' : paise < 0 ? 'text-green-800' : 'text-stone-600';

export const rupeeInput = (paise: number | null) => (paise === null ? '' : String(paise / 100));
export const toPaise = (value: string): number | null => {
  const n = Number(value);
  return value.trim() === '' || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100);
};
