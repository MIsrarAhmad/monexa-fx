import { WITHDRAWAL_GRACE_PERIOD_HOURS } from '../config/constants.js';
import { getEffectivePlan, getPlanWithdrawalTarget } from './investmentPlanRules.js';

export const expireWithdrawalGracePeriod = async (user, now = Date.now()) => {
  if (user.firstDepositAt && !user.hasUsedGracePeriod
    && now - new Date(user.firstDepositAt).getTime() >= WITHDRAWAL_GRACE_PERIOD_HOURS * 60 * 60 * 1000) {
    user.hasUsedGracePeriod = true;
    await user.save();
  }
};

export const getWithdrawalEligibility = ({ user, wallet, priorWithdrawalCount, permanentlyUnlocked, now = Date.now() }) => {
  const hoursElapsed = user.firstDepositAt
    ? (now - new Date(user.firstDepositAt).getTime()) / (60 * 60 * 1000)
    : null;
  const isInGracePeriod = hoursElapsed !== null && !user.hasUsedGracePeriod
    && priorWithdrawalCount === 0 && hoursElapsed < WITHDRAWAL_GRACE_PERIOD_HOURS;
  const plan = getEffectivePlan(user);
  if (plan === 'PENDING') {
    return { isInGracePeriod: false, hoursRemainingInGrace: 0, profitTargetMet: false, permanentlyUnlocked: false, canWithdraw: false };
  }
  const target = getPlanWithdrawalTarget(plan);
  const profitTargetMet = plan === 'MICRO'
    ? wallet.microInvestmentProfitEarned >= target
    : wallet.unwithdrawnProfitCounter >= target;
  const unlocked = plan === 'MICRO' ? profitTargetMet : Boolean(permanentlyUnlocked);
  return {
    isInGracePeriod,
    hoursRemainingInGrace: isInGracePeriod ? Math.max(0, WITHDRAWAL_GRACE_PERIOD_HOURS - hoursElapsed).toFixed(4) : 0,
    profitTargetMet,
    permanentlyUnlocked: unlocked,
    canWithdraw: isInGracePeriod || profitTargetMet || unlocked,
  };
};
