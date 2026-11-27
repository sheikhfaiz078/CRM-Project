import { gstin, gstinCheckCharacter, gstinParts, isValidGstin, toE164 } from './india';

describe('GSTIN validation', () => {
  const base = '27AAPFU0939F1Z';
  const valid = base + gstinCheckCharacter(base);

  it('accepts a GSTIN with the correct check character', () => {
    expect(isValidGstin(valid)).toBe(true);
  });

  it('matches a check digit computed by hand for a published example', () => {
    // GSTN's published sample GSTIN.
    expect(gstinCheckCharacter('27AAPFU0939F1Z')).toBe('V');
  });

  it('rejects a wrong check character, bad format and lower case after trimming rules', () => {
    const wrong = valid.slice(0, 14) + (valid[14] === 'A' ? 'B' : 'A');
    expect(isValidGstin(wrong)).toBe(false);
    expect(isValidGstin('27AAPFU0939F1A' + valid[14])).toBe(false);
    expect(isValidGstin('2AAPFU0939F1ZV')).toBe(false);
    expect(gstin.safeParse(` ${valid.toLowerCase()} `).data).toBe(valid);
  });

  it('extracts state code and PAN', () => {
    expect(gstinParts(valid)).toEqual({ stateCode: '27', pan: 'AAPFU0939F' });
  });
});

describe('phone normalisation', () => {
  it('reads 10-digit numbers as Indian and keeps international numbers', () => {
    expect(toE164('98765 43210')).toBe('+919876543210');
    expect(toE164('+91-98765-43210')).toBe('+919876543210');
    expect(toE164('+61 412 345 678')).toBe('+61412345678');
  });

  it('rejects invalid numbers', () => {
    expect(toE164('12345')).toBeNull();
    expect(toE164('not a phone')).toBeNull();
  });
});
