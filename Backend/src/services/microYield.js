import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { calculateDailyYield } from '../utils/yieldRules.js';
import { addBalancesExactly, getPlanMinimumInvestment } from '../utils/investmentPlanRules.js';
import { deliverNotificationPush } from './notificationService.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export const processMicroYield = async (userId, now = new Date()) => {
  const session = await mongoose.startSession();
  let amount = 0;
  let notification;
  try {
    await session.withTransaction(async () => {
      amount = 0;
      notification = null;
      const user = await User.findById(userId).session(session);
      if (!user || user.investmentPlan !== 'MICRO') return;
      const wallet = await Wallet.findOne({ user: userId }).session(session);
      if (!wallet) return;
      if (wallet.mainBalance < getPlanMinimumInvestment('MICRO')) {
        if (!wallet.yieldPaused || wallet.nextYieldAt) {
          wallet.yieldPaused = true;
          wallet.nextYieldAt = null;
          await wallet.save({ session });
        }
        return;
      }
      if (wallet.yieldPaused) {
        wallet.yieldPaused = false;
        wallet.nextYieldAt = new Date(now.getTime() + DAY_IN_MS);
        await wallet.save({ session });
        return;
      }
      if (!wallet.nextYieldAt) {
        const last = await Transaction.findOne({ user: userId, type: 'DAILY_YIELD' }).sort({ createdAt: -1 }).session(session);
        const baseline = last?.createdAt || user.firstDepositAt;
        wallet.nextYieldAt = baseline
          ? new Date(new Date(baseline).getTime() + DAY_IN_MS)
          : new Date(now.getTime() + DAY_IN_MS);
      }
      if (now < wallet.nextYieldAt) {
        if (wallet.isModified('nextYieldAt')) await wallet.save({ session });
        return;
      }
      amount = calculateDailyYield(wallet.mainBalance, wallet.profitBalance, 'MICRO');
      wallet.profitBalance = addBalancesExactly(wallet.profitBalance, amount);
      wallet.unwithdrawnProfitCounter = addBalancesExactly(wallet.unwithdrawnProfitCounter, amount);
      wallet.microInvestmentProfitEarned = addBalancesExactly(wallet.microInvestmentProfitEarned, amount);
      wallet.nextYieldAt = new Date(now.getTime() + DAY_IN_MS);
      await wallet.save({ session });
      if (user.firstDepositAt && !user.hasUsedGracePeriod) {
        user.hasUsedGracePeriod = true;
        await user.save({ session });
      }
      await new Transaction({
        user: userId, type: 'DAILY_YIELD', amount, status: 'COMPLETED',
        description: 'Daily stepped yield: $1 per complete $100 of main balance plus retained profit',
      }).save({ session });
      notification = new Notification({
        user: userId, type: 'DAILY_YIELD', title: 'Your daily profit has been credited',
        message: `$${amount.toFixed(2)} USDT has been added to your profit balance under the $100-step rule.`,
        url: '/transactions',
      });
      await notification.save({ session });
    });
  } finally {
    await session.endSession();
  }
  if (notification) deliverNotificationPush(userId, notification);
  return amount;
};
