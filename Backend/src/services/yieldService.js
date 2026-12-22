// Backend/src/services/yieldService.js
import mongoose from 'mongoose';
import Wallet from '../models/Wallet.js';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import Referral from '../models/Referral.js';
import Notification from '../models/Notification.js';
import {
  REFERRAL_DAILY_PASSIVE_USD,
  MINIMUM_INITIAL_DEPOSIT,
  WITHDRAWAL_GRACE_PERIOD_HOURS,
} from '../config/constants.js';
import { notifyUser, deliverNotificationPush } from './notificationService.js';
import { calculateDailyYield } from '../utils/yieldRules.js';
import {
  addBalancesExactly, getEffectivePlan, getPlanDirectReferralBonus, getPlanMinimumInvestment, planAllowsPassiveReferral,
} from '../utils/investmentPlanRules.js';
import { processMicroYield } from './microYield.js';

export { calculateDailyYield } from '../utils/yieldRules.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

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
    const legacyWallets = allWallets.filter((wallet) => (
      wallet.user
      && getEffectivePlan(wallet.user) === 'MACRO'
      && wallet.mainBalance >= getPlanMinimumInvestment(getEffectivePlan(wallet.user))
      && !wallet.yieldPaused
      && !wallet.nextYieldAt
    ));
    const lastYieldTransactions = legacyWallets.length
      ? await Transaction.aggregate([
        {
          $match: {
            user: { $in: legacyWallets.map((wallet) => wallet.user._id) },
            type: 'DAILY_YIELD',
          },
        },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$user', createdAt: { $first: '$createdAt' } } },
      ])
      : [];
    const lastYieldByUser = new Map(
      lastYieldTransactions.map((transaction) => [String(transaction._id), transaction.createdAt])
    );

    let processedCount = 0;
    let totalYieldDistributed = 0;

    for (const wallet of allWallets) {
      if (!wallet.user) continue;

      const plan = getEffectivePlan(wallet.user);
      if (plan === 'PENDING') continue;
      if (plan === 'MICRO') {
        const amount = await processMicroYield(wallet.user._id, now);
        if (amount > 0) {
          processedCount++;
          totalYieldDistributed += amount;
        }
        continue;
      }
      if (wallet.mainBalance < getPlanMinimumInvestment(plan)) {
        if (!wallet.yieldPaused || wallet.nextYieldAt) {
          wallet.yieldPaused = true;
          wallet.nextYieldAt = null;
          await wallet.save();
        }
        continue;
      }

      if (wallet.yieldPaused) {
        wallet.yieldPaused = false;
        wallet.nextYieldAt = new Date(now.getTime() + DAY_IN_MS);
        await wallet.save();
        continue;
      }

      if (!wallet.nextYieldAt) {
        const lastYieldAt = lastYieldByUser.get(String(wallet.user._id));
        const baseline = lastYieldAt || wallet.user.firstDepositAt;
        wallet.nextYieldAt = baseline
          ? new Date(new Date(baseline).getTime() + DAY_IN_MS)
          : new Date(now.getTime() + DAY_IN_MS);
        await wallet.save();
      }

      if (now < wallet.nextYieldAt) continue;

      const yieldAmount = calculateDailyYield(wallet.mainBalance, wallet.profitBalance, plan);

      if (yieldAmount > 0) {
        wallet.profitBalance += yieldAmount;
        wallet.unwithdrawnProfitCounter += yieldAmount;
        if (plan === 'MICRO') wallet.microInvestmentProfitEarned = (wallet.microInvestmentProfitEarned || 0) + yieldAmount;
        wallet.nextYieldAt = new Date(now.getTime() + DAY_IN_MS);
        await wallet.save();

        await Transaction.create({
          user: wallet.user._id,
          type: 'DAILY_YIELD',
          amount: yieldAmount,
          description: 'Daily stepped yield: $1 per complete $100 of main balance plus retained profit',
        });
        await notifyUser({
          userId: wallet.user._id,
          type: 'DAILY_YIELD',
          title: 'Your daily profit has been credited',
          message: `$${yieldAmount.toFixed(2)} USDT has been added to your profit balance under the $100-step rule.`,
          url: '/transactions',
        });

        if (wallet.user.firstDepositAt && !wallet.user.hasUsedGracePeriod) {
          await User.findByIdAndUpdate(wallet.user._id, { hasUsedGracePeriod: true });
        }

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
      const referrer = await User.findById(ref.referrer);
      if (!referrer || getEffectivePlan(referrer) === 'PENDING'
        || !planAllowsPassiveReferral(getEffectivePlan(referrer))) continue;
      const downstreamWallet = await Wallet.findOne({ user: ref.referredUser });

      if (downstreamWallet && downstreamWallet.mainBalance >= MINIMUM_INITIAL_DEPOSIT) {
        if (!ref.isPassiveEligible) {
          ref.isPassiveEligible = true;
          ref.lastPassivePayoutAt = new Date();
          await ref.save();
          continue;
        }
        if (!ref.lastPassivePayoutAt) {
          ref.lastPassivePayoutAt = new Date();
          await ref.save();
          continue;
        }
        if (now.getTime() - new Date(ref.lastPassivePayoutAt).getTime() < DAY_IN_MS) continue;

        const referrerWallet = await Wallet.findOne({ user: ref.referrer });
        if (referrerWallet) {
          referrerWallet.referralBalance += REFERRAL_DAILY_PASSIVE_USD;
          referrerWallet.unwithdrawnProfitCounter += REFERRAL_DAILY_PASSIVE_USD;
          await referrerWallet.save();

          await Transaction.create({
            user: ref.referrer,
            type: 'REFERRAL_DAILY_PASSIVE',
            amount: REFERRAL_DAILY_PASSIVE_USD,
            description: `Daily passive referral bonus from active user node`,
          });
          await notifyUser({
            userId: ref.referrer,
            type: 'REFERRAL_REWARD',
            title: 'Referral income credited',
            message: `$${REFERRAL_DAILY_PASSIVE_USD.toFixed(2)} USDT has been added to your referral balance.`,
            url: '/referrals',
          });

          ref.totalEarnedFromUser += REFERRAL_DAILY_PASSIVE_USD;
          ref.lastPassivePayoutAt = now;
          await ref.save();
          referralBonusCount++;
        }
      } else {
        if (ref.isPassiveEligible || ref.lastPassivePayoutAt) {
          ref.isPassiveEligible = false;
          ref.lastPassivePayoutAt = null;
          await ref.save();
        }
      }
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