import { safeEqual, SecretBox, sha256Hex } from './secret-box';

describe('SecretBox', () => {
  const box = new SecretBox(Buffer.alloc(32, 1).toString('base64'));

  it('round-trips and never produces the same ciphertext twice', () => {
    const a = box.seal('EAAB-secret-token');
    const b = box.seal('EAAB-secret-token');
    expect(a).not.toBe(b);
    expect(a).not.toContain('secret');
    expect(box.open(a)).toBe('EAAB-secret-token');
  });

  it('detects tampering and wrong keys', () => {
    const sealed = box.seal('value');
    const tampered = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => box.open(tampered)).toThrow();
    const other = new SecretBox(Buffer.alloc(32, 2).toString('base64'));
    expect(() => other.open(sealed)).toThrow();
  });

  it('rejects keys of the wrong size', () => {
    expect(() => new SecretBox(Buffer.alloc(16).toString('base64'))).toThrow(/32 bytes/);
  });

  it('compares in constant time and hashes deterministically', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(sha256Hex('x')).toHaveLength(64);
  });
});
