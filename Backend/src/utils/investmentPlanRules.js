import {
  MINIMUM_INITIAL_DEPOSIT, REFERRAL_DIRECT_BONUS_FLAT, WITHDRAWAL_LOCK_PROFIT_TARGET,
} from '../config/constants.js';

const validatePlan = (plan) => {
  if (plan !== 'MICRO' && plan !== 'MACRO') throw new Error('Invalid investment plan.');
};

export const getEffectivePlan = (user) => {
  const plan = user?.investmentPlan ?? 'MACRO';
  if (plan === 'PENDING') return plan;
  validatePlan(plan);
  return plan;
};

export const getPlanMinimumInvestment = (plan) => {
  validatePlan(plan);
  return plan === 'MICRO' ? 100 : MINIMUM_INITIAL_DEPOSIT;
};

export const getPlanWithdrawalTarget = (plan) => {
  validatePlan(plan);
  return plan === 'MICRO' ? 30 : WITHDRAWAL_LOCK_PROFIT_TARGET;
};

export const getPlanDirectReferralBonus = (referrerPlan, referredPlan, referredInvestment) => {
  validatePlan(referrerPlan);
  validatePlan(referredPlan);
  if (!Number.isFinite(referredInvestment) || referredInvestment < 0) {
    throw new Error('Invalid referred investment.');
  }
  if (referredInvestment < MINIMUM_INITIAL_DEPOSIT) return 0;
  return referrerPlan === 'MACRO' && referredPlan === 'MACRO' ? REFERRAL_DIRECT_BONUS_FLAT : 25;
};

export const planAllowsPassiveReferral = (plan) => {
  validatePlan(plan);
  return plan === 'MACRO';
};

export const decimalParts = (amount) => {
  const [mantissa, exponent = '0'] = amount.toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
};

export const addBalancesExactly = (first, second) => {
  if (![first, second].every((value) => Number.isFinite(value) && value >= 0)) {
    throw new Error('Invalid balance.');
  }
  const parts = [first, second].map(decimalParts);
  const exponent = Math.min(0, ...parts.map((part) => part.exponent));
  const total = parts.reduce((sum, part) => sum + part.digits * 10n ** BigInt(part.exponent - exponent), 0n);
  return Number(`${total}e${exponent}`);
};

export const isCombinedBalanceAbove = (first, second, limit) => {
  if (![first, second, limit].every((value) => Number.isFinite(value) && value >= 0)) {
    throw new Error('Invalid balance.');
  }
  const parts = [first, second, limit].map(decimalParts);
  const exponent = Math.min(0, ...parts.map((part) => part.exponent));
  const values = parts.map((part) => part.digits * 10n ** BigInt(part.exponent - exponent));
  return values[0] + values[1] > values[2];
};

export const reserveWithdrawalBalances = ({ mainBalance, profitBalance, referralBalance }, amount) => {
  if (![mainBalance, profitBalance, referralBalance, amount].every((value) => Number.isFinite(value) && value >= 0)
    || amount === 0) throw new Error('Invalid balance or withdrawal amount.');
  const parts = [mainBalance, profitBalance, referralBalance, amount].map(decimalParts);
  const exponent = Math.min(0, ...parts.map((part) => part.exponent));
  const units = parts.map((part) => part.digits * 10n ** BigInt(part.exponent - exponent));
  const [main, profit, referral, requested] = units;
  if (requested > main + profit + referral) throw new Error('Insufficient total balance.');
  let remaining = requested;
  const reserve = (balance) => {
    const taken = balance < remaining ? balance : remaining;
    remaining -= taken;
    return taken;
  };
  const profitTaken = reserve(profit);
  const referralTaken = reserve(referral);
  const mainTaken = reserve(main);
  const toNumber = (value) => Number(`${value}e${exponent}`);
  return {
    mainBalance: toNumber(main - mainTaken),
    profitBalance: toNumber(profit - profitTaken),
    referralBalance: toNumber(referral - referralTaken),
    reservedMainBalance: toNumber(mainTaken),
    reservedProfitBalance: toNumber(profitTaken),
    reservedReferralBalance: toNumber(referralTaken),
  };
};

export const calculateMacroUpgrade = (mainBalance, profitBalance) => {
  if (![mainBalance, profitBalance].every((amount) => Number.isFinite(amount) && amount >= 0)) {
    throw new Error('Invalid balance for plan upgrade.');
  }
  const main = decimalParts(mainBalance);
  const profit = decimalParts(profitBalance);
  const exponent = Math.min(main.exponent, profit.exponent, 0);
  const scale = (value) => value.digits * 10n ** BigInt(value.exponent - exponent);
  const mainUnits = scale(main);
  const profitUnits = scale(profit);
  const minimumUnits = BigInt(MINIMUM_INITIAL_DEPOSIT) * 10n ** BigInt(-exponent);
  if (mainUnits + profitUnits < minimumUnits) {
    throw new Error('At least $300 in investment and retained profit is required.');
  }

  const transferred = mainUnits < minimumUnits ? minimumUnits - mainUnits : 0n;
  const toNumber = (units) => Number(`${units}e${exponent}`);
  return {
    mainBalance: toNumber(mainUnits + transferred),
    profitBalance: toNumber(profitUnits - transferred),
    transferredProfit: toNumber(transferred),
  };
};
