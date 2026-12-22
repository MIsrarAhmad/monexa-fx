import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMacroUpgrade, getEffectivePlan, getPlanDirectReferralBonus, getPlanMinimumInvestment,
  getPlanWithdrawalTarget, planAllowsPassiveReferral, reserveWithdrawalBalances,
} from '../utils/investmentPlanRules.js';
import { calculateDailyYield } from '../utils/yieldRules.js';
import { getMinimumDepositForBalance } from '../utils/depositRules.js';

test('legacy accounts remain Macro without overriding newly selected plans', () => {
  assert.equal(getEffectivePlan({}), 'MACRO');
  assert.equal(getEffectivePlan({ investmentPlan: null }), 'MACRO');
  assert.equal(getEffectivePlan({ investmentPlan: 'MICRO' }), 'MICRO');
  assert.equal(getEffectivePlan({ investmentPlan: 'PENDING' }), 'PENDING');
});

test('Micro yield uses complete $100 steps and stops below $100 principal', () => {
  for (const [main, profit, expected] of [
    [99.99, 1000, 0], [100, 0, 1], [199, 0, 1], [199, 1, 2],
    [200, 99.99, 2], [200, 100, 3], [300, 700, 10],
  ]) {
    assert.equal(calculateDailyYield(main, profit, 'MICRO'), expected);
  }
  assert.equal(calculateDailyYield(200, 100), 0);
  assert.throws(() => calculateDailyYield(300, 0, 'unknown'), /Invalid investment plan/);
});

test('withdrawal reserves exact decimal balances without rounding into principal or overspending', () => {
  assert.deepEqual(reserveWithdrawalBalances({ mainBalance: 0, profitBalance: 0.1, referralBalance: 0.2 }, 0.3), {
    mainBalance: 0, profitBalance: 0, referralBalance: 0,
    reservedMainBalance: 0, reservedProfitBalance: 0.1, reservedReferralBalance: 0.2,
  });
  assert.throws(() => reserveWithdrawalBalances({ mainBalance: 0, profitBalance: 0.1, referralBalance: 0.2 }, 0.30000000000000004), /Insufficient/);
});

test('Micro deposit shortfall rounds up exact decimal cents', () => {
  assert.equal(getMinimumDepositForBalance(99.85, 'MICRO'), 0.15);
  assert.equal(getMinimumDepositForBalance(99.999, 'MICRO'), 0.01);
  assert.equal(getMinimumDepositForBalance(100, 'MICRO'), 100);
  assert.equal(getMinimumDepositForBalance(299.85), 0.15);
});

test('plan thresholds and referral bonuses follow the requested matrix', () => {
  assert.equal(getPlanMinimumInvestment('MICRO'), 100);
  assert.equal(getPlanMinimumInvestment('MACRO'), 300);
  assert.equal(getPlanWithdrawalTarget('MICRO'), 30);
  assert.equal(getPlanWithdrawalTarget('MACRO'), 50);
  for (const referrer of ['MICRO', 'MACRO']) {
    for (const referred of ['MICRO', 'MACRO']) {
      assert.equal(getPlanDirectReferralBonus(referrer, referred, 299.99), 0);
      assert.equal(
        getPlanDirectReferralBonus(referrer, referred, 300),
        referrer === 'MACRO' && referred === 'MACRO' ? 50 : 25,
      );
    }
  }
  assert.equal(planAllowsPassiveReferral('MICRO'), false);
  assert.equal(planAllowsPassiveReferral('MACRO'), true);
  assert.throws(() => getPlanDirectReferralBonus('MICRO', 'MACRO', NaN), /Invalid referred investment/);
  assert.throws(() => planAllowsPassiveReferral('unknown'), /Invalid investment plan/);
});

test('Macro upgrade moves only the profit needed for $300 principal', () => {
  assert.deepEqual(calculateMacroUpgrade(200, 199), {
    mainBalance: 300, profitBalance: 99, transferredProfit: 100,
  });
  assert.deepEqual(calculateMacroUpgrade(199.99, 100.01), {
    mainBalance: 300, profitBalance: 0, transferredProfit: 100.01,
  });
  assert.deepEqual(calculateMacroUpgrade(350, 49), {
    mainBalance: 350, profitBalance: 49, transferredProfit: 0,
  });
});

test('Macro upgrade rejects invalid and insufficient available balances', () => {
  assert.throws(() => calculateMacroUpgrade(199, 100.99), /At least \$300/);
  assert.throws(() => calculateMacroUpgrade(300.1, -1), /Invalid balance/);
  assert.throws(() => calculateMacroUpgrade(NaN, 100), /Invalid balance/);
});
