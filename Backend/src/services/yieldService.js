// Backend/src/services/yieldService.js
import mongoose from 'mongoose';
import Wallet from '../models/Wallet.js';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import Referral from '../models/Referral.js';
import Notification from '../models/Notification.js';
import {
  MINIMUM_INITIAL_DEPOSIT,
  WITHDRAWAL_GRACE_PERIOD_HOURS,
} from '../config/constants.js';
import { deliverNotificationPush } from './notificationService.js';
import {
  addBalancesExactly, getEffectivePlan, getPlanDirectReferralBonus, planAllowsPassiveReferral,
} from '../utils/investmentPlanRules.js';
import { processInvestmentYield } from './microYield.js';
import { processPassiveReferral } from './passiveReferral.js';

export { calculateDailyYield } from '../utils/yieldRules.js';

export const processPendingDirectReferrals = async () => {
  const adminIds = await User.distinct('_id', { role: 'admin' });
  const pendingReferrals = await Referral.find({
    referrer: { $nin: adminIds },
    hasTriggeredInitialBonus: false,
  });

  for (const ref of pendingReferrals) {
    const session = await mongoose.startSession();
    let notification;
    try {
      await session.withTransaction(async () => {
        notification = null;
        const current = await Referral.findById(ref._id).session(session);
        if (!current || current.hasTriggeredInitialBonus) return;
        if (String(current.referrer) === String(current.referredUser)) throw new Error('Invalid self-referral record.');
        const userB = await User.findById(current.referredUser).session(session);
        const walletB = await Wallet.findOne({ user: current.referredUser }).session(session);
        const userA = await User.findById(current.referrer).session(session);
        const walletA = await Wallet.findOne({ user: current.referrer }).session(session);
        if (!userA || !userB || !walletA || !walletB || userA.role === 'admin') return;
        const referrerPlan = getEffectivePlan(userA);
        const referredPlan = getEffectivePlan(userB);
        if (referrerPlan === 'PENDING' || referredPlan === 'PENDING') return;
        const startedAt = referredPlan === 'MICRO' ? userB.referralQualifiedAt : userB.firstDepositAt;
        const startedAtMs = startedAt ? new Date(startedAt).getTime() : NaN;
        if (walletB.mainBalance < MINIMUM_INITIAL_DEPOSIT || !Number.isFinite(startedAtMs)
          || Date.now() - startedAtMs < WITHDRAWAL_GRACE_PERIOD_HOURS * 60 * 60 * 1000) return;
        const withdrawal = await Transaction.exists({
          user: userB._id, type: 'WITHDRAWAL_REQUEST', status: { $in: ['PENDING', 'COMPLETED'] },
          createdAt: { $gte: startedAt },
        }).session(session);
        if (withdrawal) return;
        const bonus = getPlanDirectReferralBonus(referrerPlan, referredPlan, walletB.mainBalance);
        walletA.referralBalance = addBalancesExactly(walletA.referralBalance, bonus);
        if (referrerPlan === 'MACRO') walletA.unwithdrawnProfitCounter = addBalancesExactly(walletA.unwithdrawnProfitCounter, bonus);
        walletB.lastReferralEvaluatedAt = new Date();
        walletB.markModified('lastReferralEvaluatedAt');
        await walletB.save({ session });
        await walletA.save({ session });
        current.hasTriggeredInitialBonus = true;
        current.isPassiveEligible = planAllowsPassiveReferral(referrerPlan);
        current.lastPassivePayoutAt = current.isPassiveEligible ? new Date() : null;
        current.totalEarnedFromUser += bonus;
        await current.save({ session });
        await new Transaction({
          user: current.referrer, type: 'REFERRAL_DIRECT_BONUS', status: 'COMPLETED', amount: bonus,
          description: 'Direct referral reward credited after the qualifying holding period',
        }).save({ session });
        notification = new Notification({
          user: current.referrer, type: 'REFERRAL_REWARD', title: 'Referral reward credited',
          message: `$${bonus.toFixed(2)} USDT has been added to your referral balance.`, url: '/referrals',
        });
        await notification.save({ session });
      });
    } finally {
      await session.endSession();
    }
    if (notification) deliverNotificationPush(ref.referrer, notification);
  }
};

// Process each user's 24-hour yield cycle and eligible referral payouts.
export const processDailyYields = async () => {
  try {
    const allWallets = await Wallet.find().populate('user');
    const now = new Date();
    let processedCount = 0;
    let totalYieldDistributed = 0;

    for (const wallet of allWallets) {
      if (!wallet.user) continue;

      const yieldAmount = await processInvestmentYield(wallet.user._id, now);
      if (yieldAmount > 0) {
        processedCount++;
        totalYieldDistributed += yieldAmount;
      }
    }

    // Evaluate and payout qualifying $50 direct referral bonuses
    await processPendingDirectReferrals();

    // Process $0.20 daily passive referral payouts for active nodes
    const adminIds = await User.distinct('_id', { role: 'admin' });
    const activeReferrals = await Referral.find({
      referrer: { $nin: adminIds },
      hasTriggeredInitialBonus: true,
    });
    let referralBonusCount = 0;

    for (const ref of activeReferrals) {
      if (await processPassiveReferral(ref._id, now)) referralBonusCount++;
    }

    if (processedCount || referralBonusCount) {
      console.log(
        `24-hour processing complete: ${processedCount} users paid ($${totalYieldDistributed.toFixed(
          2
        )} USDT), ${referralBonusCount} passive payouts issued.`
      );
    }
    return { processedCount, totalYieldDistributed, referralBonusCount };
  } catch (error) {
    console.error('Error during daily yield calculation:', error.message);
    throw error;
  }
};