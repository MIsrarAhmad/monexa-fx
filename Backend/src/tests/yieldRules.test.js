import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDailyYield } from '../utils/yieldRules.js';

test('daily yield counts complete $100 steps of main balance and retained profit', () => {
  for (const [main, profit, expected] of [
    [300, 0, 3], [300, 99.99, 3], [300, 99.999, 3], [300, 100, 4],
    [399.999, 0, 3], [300, 99.99999999999999, 3], [300.1, 99.89999999999998, 3],
    [350.25, 49.75, 4], [300.1, 99.9, 4], [300, 1e-7, 3], [299.99, 1000, 0],
  ]) {
    assert.equal(calculateDailyYield(main, profit), expected);
  }
  for (const [main, profit] of [[NaN, 0], [300, NaN], [300, -1], [300, undefined]]) {
    assert.throws(() => calculateDailyYield(main, profit), /Invalid balance/);
  }
});
