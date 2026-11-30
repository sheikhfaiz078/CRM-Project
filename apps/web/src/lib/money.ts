/**
 * Exact arithmetic on the 2-decimal amount strings the API returns (integer paise with BigInt).
 * Only for display sums such as "advances received"; the API remains the authority for totals.
 */
function paise(value: string): bigint {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const [whole = '0', fraction = ''] = trimmed.replace(/^-/, '').split('.');
  const amount = BigInt((whole || '0') + fraction.padEnd(2, '0').slice(0, 2));
  return negative ? -amount : amount;
}

function toText(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

export function addAmounts(...values: string[]): string {
  return toText(values.reduce((sum, value) => sum + paise(value), 0n));
}

export function subtractAmount(from: string, value: string): string {
  return toText(paise(from) - paise(value));
}

export function isPositive(value: string): boolean {
  return paise(value) > 0n;
}

/** True for "0", "0.00", "-0.00" and similar (the API sends stored amounts without trailing zeros). */
export function isZero(value: string | null | undefined): boolean {
  return !value || /^-?0*(\.0*)?$/.test(value.trim());
}
