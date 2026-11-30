/**
 * Axis ticks for a column chart that starts at zero: at most six evenly spaced, round steps
 * (1, 2, 2.5 or 5 times a power of ten). Counts only get whole-number steps.
 */
export function niceTicks(max: number, wholeNumbers = false): number[] {
  if (!Number.isFinite(max) || max <= 0) return [0];
  const rough = max / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const multipliers = wholeNumbers ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  let step = multipliers.map((m) => m * power).find((candidate) => candidate >= rough) ?? 10 * power;
  if (wholeNumbers) step = Math.max(1, Math.round(step));
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let index = 0; index * step <= top + step / 1e6; index += 1) ticks.push(index * step);
  return ticks;
}

function short(value: number): string {
  const digits = Math.abs(value) < 10 ? 1 : 0;
  return value.toFixed(digits).replace(/\.0$/, '');
}

/** Short Indian-style rupee amounts for axis labels: ₹950, ₹12K, ₹1.5L, ₹2.3Cr. */
export function formatCompactMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const amount = Math.abs(value);
  if (amount >= 1e7) return `${sign}₹${short(amount / 1e7)}Cr`;
  if (amount >= 1e5) return `${sign}₹${short(amount / 1e5)}L`;
  if (amount >= 1e3) return `${sign}₹${short(amount / 1e3)}K`;
  return `${sign}₹${short(amount)}`;
}

/** "2026-11" → { short: "Nov", long: "November 2026" }. */
export function monthLabels(month: string): { short: string; long: string } {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1, 1));
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(date);
  return { short: format({ month: 'short' }), long: format({ month: 'long', year: 'numeric' }) };
}
