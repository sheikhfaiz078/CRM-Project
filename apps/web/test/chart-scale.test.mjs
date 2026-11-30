import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCompactMoney, monthLabels, niceTicks } from '../src/lib/chart-scale.ts';

test('axis ticks start at zero, cover the largest value and use round steps', () => {
  assert.deepEqual(niceTicks(0), [0]);
  assert.deepEqual(niceTicks(3, true), [0, 1, 2, 3]);
  assert.deepEqual(niceTicks(106200), [0, 25000, 50000, 75000, 100000, 125000]);
  assert.deepEqual(niceTicks(100000), [0, 20000, 40000, 60000, 80000, 100000]);
  assert.deepEqual(niceTicks(7, true), [0, 2, 4, 6, 8]);
  for (const max of [1, 9, 17, 433, 12345.67, 9876543]) {
    const ticks = niceTicks(max);
    assert.equal(ticks[0], 0);
    assert.ok(ticks.at(-1) >= max, `${max}: ${ticks}`);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${max}: ${ticks}`);
  }
  for (const tick of niceTicks(13, true)) assert.ok(Number.isInteger(tick));
});

test('compact rupee labels use thousands, lakhs and crores', () => {
  assert.equal(formatCompactMoney(0), '₹0');
  assert.equal(formatCompactMoney(950), '₹950');
  assert.equal(formatCompactMoney(25000), '₹25K');
  assert.equal(formatCompactMoney(150000), '₹1.5L');
  assert.equal(formatCompactMoney(106200), '₹1.1L');
  assert.equal(formatCompactMoney(23000000), '₹2.3Cr');
});

test('month labels', () => {
  assert.deepEqual(monthLabels('2026-11'), { short: 'Nov', long: 'November 2026' });
  assert.deepEqual(monthLabels('2027-01'), { short: 'Jan', long: 'January 2027' });
});
