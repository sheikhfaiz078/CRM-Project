import { z } from 'zod';

/** Shared request validation building blocks (Zod; documented in Swagger automatically). */

export const idParam = z.object({ id: z.uuid() });

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
const RATE = /^\d{1,3}(\.\d{1,2})?$/;

const numericString = (pattern: RegExp, message: string) =>
  z
    .union([z.number().nonnegative(), z.string().trim()])
    .transform((value) => (typeof value === 'number' ? value.toString() : value))
    .refine((value) => pattern.test(value), message);

/** Non-negative amount with at most 2 decimals, returned as a string (never a float). */
export const money = numericString(MONEY, 'must be an amount with at most 2 decimals');
/** Positive quantity with at most 3 decimals. */
export const quantity = numericString(QUANTITY, 'must be a quantity with at most 3 decimals').refine(
  (value) => Number(value) > 0,
  'must be greater than zero',
);
/** GST / cess rate in percent (0 - 100, 2 decimals). */
export const rate = numericString(RATE, 'must be a percentage with at most 2 decimals').refine(
  (value) => Number(value) <= 100,
  'must be 100 or less',
);

export const isoDate = z.iso.date();
export const isoDateTime = z.iso.datetime({ offset: true });
/** Two-digit Indian GST state code ("01" - "38", "96" foreign country, "97" other territory). */
export const stateCode = z
  .string()
  .regex(/^(0[1-9]|[12]\d|3[0-8]|9[67])$/, 'must be a two-digit GST state code');
export const email = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const phone = z.string().trim().min(6).max(20);
export const text = (max: number) => z.string().trim().min(1).max(max);
/** Optional text; an empty string clears the value (stored as null). */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullish();

/** Query-string boolean: "true" / "false". */
export const queryBoolean = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Comma-separated list in a query string, e.g. ?status=new,assigned */
export const queryList = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).max(50));
