/** Date helpers that respect the organisation's time zone (default Asia/Kolkata). */

/** YYYY-MM-DD of an instant in the given time zone. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** A short human date and time in the given time zone, for timeline and notification text (e.g. "28 Nov 2026, 10:00 am"). */
export function displayDateTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(instant);
}

/** Offset of the time zone from UTC at the given instant, in minutes (e.g. +330 for IST). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** The UTC instant of 00:00 local time on the given YYYY-MM-DD. */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const guess = new Date(Date.UTC(year, month - 1, date));
  const offset = zoneOffsetMinutes(guess, timeZone);
  const result = new Date(guess.getTime() - offset * 60_000);
  // Correct once if the offset changes across the boundary (daylight-saving zones).
  const corrected = zoneOffsetMinutes(result, timeZone);
  return corrected === offset ? result : new Date(guess.getTime() - corrected * 60_000);
}

export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** Start (inclusive) and end (exclusive) instants of the local calendar day containing `instant`. */
export function dayRange(instant: Date, timeZone: string): { start: Date; end: Date } {
  const day = localDate(instant, timeZone);
  return { start: startOfLocalDay(day, timeZone), end: startOfLocalDay(addDays(day, 1), timeZone) };
}

/** A YYYY-MM-DD string as a Date at UTC midnight (how Prisma represents @db.Date columns). */
export function dateOnly(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function toDay(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}
