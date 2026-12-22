import { MINIMUM_DEPOSIT_AMOUNT } from '../config/constants.js';
import { decimalParts, getPlanMinimumInvestment } from './investmentPlanRules.js';

export const getMinimumDepositForBalance = (mainBalance, plan = 'MACRO') => {
  const minimum = getPlanMinimumInvestment(plan);
  if (!Number.isFinite(mainBalance) || mainBalance < 0) throw new Error('Invalid main balance.');
  if (mainBalance >= minimum) return plan === 'MICRO' ? minimum : MINIMUM_DEPOSIT_AMOUNT;
  const balance = decimalParts(mainBalance);
  const exponent = Math.min(0, balance.exponent);
  const scale = 10n ** BigInt(-exponent);
  const units = balance.digits * 10n ** BigInt(balance.exponent - exponent);
  const difference = BigInt(minimum) * scale - units;
  return Number((difference * 100n + scale - 1n) / scale) / 100;
};
