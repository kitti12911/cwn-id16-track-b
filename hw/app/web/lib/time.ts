// Time helpers. Asia/Bangkok is UTC+7 all year (no DST), so plain offset arithmetic is exact.

export const BANGKOK_TZ = 'Asia/Bangkok';
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC ISO 8601 with milliseconds and `Z`, e.g. 2026-12-11T07:19:24.123Z. */
export function utcIso(d: Date = new Date()): string {
  return d.toISOString();
}

/** Server UTC time for the build-stamp, e.g. `2026-12-11 07:19:24 UTC`. */
export function utcStamp(d: Date = new Date()): string {
  return `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

/** Asia/Bangkok calendar day of an instant, `YYYY-MM-DD` (report date of a submit). */
export function bangkokDate(d: Date = new Date()): string {
  return new Date(d.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` today in Asia/Bangkok. */
export function bangkokToday(): string {
  return bangkokDate(new Date());
}

/** True for a valid `YYYY-MM-DD` calendar date. */
export function isDateString(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** UTC half-open range [start, end) covering the Asia/Bangkok day `YYYY-MM-DD`. */
export function bangkokDayRange(date: string): { start: Date; end: Date } {
  if (!isDateString(date)) throw new Error(`bad date: ${date}`);
  const start = new Date(Date.parse(`${date}T00:00:00Z`) - BANGKOK_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Asia/Bangkok wall-clock `YYYY-MM-DD HH:mm:ss` of an instant (for display). */
export function bangkokDateTime(d: Date = new Date()): string {
  return new Date(d.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 19).replace('T', ' ');
}
