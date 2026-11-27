import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const HSN_PATTERN = /^\d{4}(\d{2}){0,2}$/;

/** The GSTIN check character (mod-36 algorithm published by GSTN). */
export function gstinCheckCharacter(first14: string): string {
  let sum = 0;
  for (let index = 0; index < 14; index++) {
    const product = GSTIN_CHARS.indexOf(first14[index]) * (index % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36];
}

export function isValidGstin(value: string): boolean {
  return GSTIN_PATTERN.test(value) && gstinCheckCharacter(value.slice(0, 14)) === value[14];
}

export const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isValidGstin, 'is not a valid GSTIN (format or check digit)');
export const pan = z.string().trim().toUpperCase().regex(PAN_PATTERN, 'is not a valid PAN');
export const ifsc = z.string().trim().toUpperCase().regex(IFSC_PATTERN, 'is not a valid IFSC code');
export const hsnCode = z.string().trim().regex(HSN_PATTERN, 'must be a 4, 6 or 8 digit HSN/SAC code');

/** State code and PAN embedded in a GSTIN. */
export function gstinParts(value: string): { stateCode: string; pan: string } {
  return { stateCode: value.slice(0, 2), pan: value.slice(2, 12) };
}

/**
 * Normalises a phone number to E.164 (+919876543210). Numbers without a country code are read
 * as Indian. Returns null when the number is not valid.
 */
export function toE164(raw: string, defaultCountry: 'IN' = 'IN'): string | null {
  const parsed = parsePhoneNumberFromString(raw, defaultCountry);
  return parsed?.isValid() ? parsed.number : null;
}

/** Zod: a phone number normalised to E.164. */
export const phoneE164 = z
  .string()
  .trim()
  .max(20)
  .transform((value, ctx) => {
    const normalised = toE164(value);
    if (!normalised) {
      ctx.addIssue({ code: 'custom', message: 'is not a valid phone number' });
      return z.NEVER;
    }
    return normalised;
  });
