import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeNext } from '../src/lib/safe-next.ts';

const ORIGIN = 'https://crm.example';

test('keeps same-site paths with their query and fragment', () => {
  assert.equal(safeNext('/leads?status=new#top'), '/leads?status=new#top');
  assert.equal(safeNext('/tax-invoices/018f-1'), '/tax-invoices/018f-1');
});

test('never lets the redirect leave the site, however the address is disguised', () => {
  for (const value of [
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/\\\t/evil.example',
    '/%09/evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    'evil.example',
    '',
    null,
    undefined,
  ]) {
    const target = safeNext(value);
    // What the browser would open after the redirect.
    assert.equal(new URL(target, ORIGIN).origin, ORIGIN, `${JSON.stringify(value)} -> ${target}`);
    assert.ok(!target.startsWith('//') && !target.includes('\\'), `${JSON.stringify(value)} -> ${target}`);
  }
  for (const value of ['//evil.example', '/\t/evil.example', 'https://evil.example', 'javascript:alert(1)']) {
    assert.equal(safeNext(value), '/');
  }
});
