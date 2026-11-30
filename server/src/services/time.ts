// The shop runs on India Standard Time (UTC+05:30, no DST), whatever the container's TZ is.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD in IST. */
export function istDate(ms: number = Date.now()): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** [start, end) epoch milliseconds of an IST calendar day. */
export function istDayRange(date: string = istDate()): [number, number] {
  const start = Date.parse(`${date}T00:00:00Z`) - IST_OFFSET_MS;
  return [start, start + DAY_MS];
}
