import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { calculateMacroUpgrade } from '../utils/investmentPlanRules.js';
import { deliverNotificationPush } from './notificationService.js';
import { sendEmail } from './emailService.js';
import { MINIMUM_INITIAL_DEPOSIT } from '../config/constants.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export class PlanConversionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const convertMicroToMacro = async (userId) => {
  const session = await mongoose.startSession();
  let result;
  let notification;
  try {
    await session.withTransaction(async () => {
      notification = null;
      const user = await User.findById(userId).session(session);
      if (!user || user.role !== 'user') throw new PlanConversionError(404, 'User not found.');
      if (user.investmentPlan === 'MACRO' && user.macroConvertedAt) {
        const transaction = await Transaction.findOne({ user: userId, type: 'PLAN_CONVERSION', status: 'COMPLETED' }).session(session);
        if (!transaction) throw new PlanConversionError(409, 'Conversion record is missing. Contact support.');
        result = { transaction, alreadyConverted: true };
        return;
      }
      if (user.investmentPlan !== 'MICRO') throw new PlanConversionError(409, 'Only a Micro account can convert to Macro.');
      if (user.kycStatus !== 'APPROVED') throw new PlanConversionError(403, 'KYC verification is required before converting.');
      if (user.emailVerified === false) throw new PlanConversionError(403, 'Verify your email address before converting.');
      const wallet = await Wallet.findOne({ user: userId }).session(session);
      if (!wallet) throw new PlanConversionError(404, 'Wallet not found.');
      const pendingWithdrawal = await Transaction.exists({
        user: userId, type: 'WITHDRAWAL_REQUEST', status: 'PENDING',
      }).session(session);
      if (pendingWithdrawal) throw new PlanConversionError(409, 'Wait for pending withdrawals to be resolved before converting.');
      const pendingDeposit = await Transaction.exists({ user: userId, type: 'DEPOSIT', status: 'PENDING' }).session(session);
      if (pendingDeposit) throw new PlanConversionError(409, 'Wait for pending deposits to be resolved before converting.');
      let upgrade;
      try {
        upgrade = calculateMacroUpgrade(wallet.mainBalance, wallet.profitBalance);
      } catch (error) {
        if (error.message === 'Invalid balance for plan upgrade.'
          || error.message === 'At least $300 in investment and retained profit is required.') {
          throw new PlanConversionError(400, error.message);
        }
        throw error;
      }
      const mainBefore = wallet.mainBalance;
      const profitBefore = wallet.profitBalance;
      wallet.mainBalance = upgrade.mainBalance;
      wallet.profitBalance = upgrade.profitBalance;
      wallet.unwithdrawnProfitCounter = upgrade.profitBalance;
      if (wallet.yieldPaused || !wallet.nextYieldAt) {
        wallet.yieldPaused = false;
        wallet.nextYieldAt = new Date(Date.now() + DAY_IN_MS);
      }
      user.investmentPlan = 'MACRO';
      user.macroConvertedAt = new Date();
      user.hasUsedGracePeriod = true;
      user.firstDepositAt = mainBefore < MINIMUM_INITIAL_DEPOSIT ? user.macroConvertedAt : (user.referralQualifiedAt || user.macroConvertedAt);
      await wallet.save({ session });
      await user.save({ session });
      const transaction = new Transaction({
        user: userId, type: 'PLAN_CONVERSION', status: 'COMPLETED',
        amount: upgrade.transferredProfit,
        conversionMainBefore: mainBefore, conversionProfitBefore: profitBefore,
        conversionMainAfter: upgrade.mainBalance, conversionProfitAfter: upgrade.profitBalance,
        description: 'Micro to Macro plan conversion; amount is profit moved into investment.',
      });
      await transaction.save({ session });
      notification = new Notification({
        user: userId, type: 'PLAN_CONVERSION', title: 'Your account is now Macro',
        message: `Your account has changed to Macro. Investment: $${upgrade.mainBalance.toFixed(2)}; retained profit: $${upgrade.profitBalance.toFixed(2)}. Macro withdrawal rules now apply.`,
        url: '/dashboard',
      });
      await notification.save({ session });
      result = { transaction, user, alreadyConverted: false };
    });
  } finally {
    await session.endSession();
  }
  if (notification) {
    deliverNotificationPush(userId, notification);
    void sendEmail({
      to: result.user.email,
      subject: 'Your MonexaFX account changed to Macro',
      html: `<p>Your account has changed from Micro to Macro.</p><p>Investment: $${result.transaction.conversionMainAfter.toFixed(2)} USDT.<br>Retained profit: $${result.transaction.conversionProfitAfter.toFixed(2)} USDT.</p><p>Macro withdrawal rules now apply. Please sign in to review your account.</p>`,
    });
  }
  return result;
};
