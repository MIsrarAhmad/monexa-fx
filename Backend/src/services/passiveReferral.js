import mongoose from 'mongoose';
import Wallet from '../models/Wallet.js';
import Referral from '../models/Referral.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { MINIMUM_INITIAL_DEPOSIT, REFERRAL_DAILY_PASSIVE_USD } from '../config/constants.js';
import { addBalancesExactly, getEffectivePlan, planAllowsPassiveReferral } from '../utils/investmentPlanRules.js';
import { deliverNotificationPush } from './notificationService.js';
import { ensureProfitControl, getProfitResumeTime, lockProfitControl, lockProfitUser } from './profitControl.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export const processPassiveReferral = async (referralId, now = new Date()) => {
  await ensureProfitControl();
  const session = await mongoose.startSession();
  let notification;
  let paid = false;
  let referrerId;
  try {
    await session.withTransaction(async () => {
      notification = null;
      paid = false;
      const control = await lockProfitControl(session);
      if (!control) throw new Error('Profit control is unavailable.');
      const referral = await Referral.findById(referralId).session(session);
      if (!referral || !referral.hasTriggeredInitialBonus) return;
      const referrer = await lockProfitUser(referral.referrer, session);
      if (!referrer || referrer.role === 'admin' || !planAllowsPassiveReferral(getEffectivePlan(referrer))) return;
      if (control.paused || referrer.adminProfitPaused) return;
      let downstream = await Wallet.findOne({ user: referral.referredUser }).session(session);
      if (!downstream || downstream.mainBalance < MINIMUM_INITIAL_DEPOSIT) {
        if (referral.isPassiveEligible || referral.lastPassivePayoutAt) {
          referral.isPassiveEligible = false;
          referral.lastPassivePayoutAt = null;
          await referral.save({ session });
        }
        return;
      }
      if (!referral.isPassiveEligible || !referral.lastPassivePayoutAt) {
        referral.isPassiveEligible = true;
        referral.lastPassivePayoutAt = now;
        await referral.save({ session });
        return;
      }
      const baseline = Math.max(new Date(referral.lastPassivePayoutAt).getTime(), getProfitResumeTime(control, referrer));
      if (now.getTime() - baseline < DAY_IN_MS) return;
      downstream = await Wallet.findOneAndUpdate(
        { user: referral.referredUser }, { $inc: { __v: 1 } }, { returnDocument: 'after', session }
      );
      if (!downstream || downstream.mainBalance < MINIMUM_INITIAL_DEPOSIT) return;
      const wallet = await Wallet.findOne({ user: referrer._id }).session(session);
      if (!wallet) return;
      wallet.referralBalance = addBalancesExactly(wallet.referralBalance, REFERRAL_DAILY_PASSIVE_USD);
      wallet.unwithdrawnProfitCounter = addBalancesExactly(wallet.unwithdrawnProfitCounter, REFERRAL_DAILY_PASSIVE_USD);
      await wallet.save({ session });
      referral.totalEarnedFromUser = addBalancesExactly(referral.totalEarnedFromUser, REFERRAL_DAILY_PASSIVE_USD);
      referral.lastPassivePayoutAt = now;
      await referral.save({ session });
      await new Transaction({
        user: referrer._id, type: 'REFERRAL_DAILY_PASSIVE', amount: REFERRAL_DAILY_PASSIVE_USD,
        description: 'Daily passive referral bonus from active user node',
      }).save({ session });
      notification = new Notification({
        user: referrer._id, type: 'REFERRAL_REWARD', title: 'Referral income credited',
        message: `$${REFERRAL_DAILY_PASSIVE_USD.toFixed(2)} USDT has been added to your referral balance.`,
        url: '/referrals',
      });
      await notification.save({ session });
      referrerId = referrer._id;
      paid = true;
    });
  } finally {
    await session.endSession();
  }
  if (notification) deliverNotificationPush(referrerId, notification);
  return paid;
};
