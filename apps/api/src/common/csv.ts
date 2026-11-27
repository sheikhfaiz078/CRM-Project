/**
 * One CSV cell. Values that a spreadsheet would run as a formula (=, +, -, @ ...) are prefixed with
 * an apostrophe (CSV injection protection); numbers keep their sign. Quotes are escaped.
 */
export function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
