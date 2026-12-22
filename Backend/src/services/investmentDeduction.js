import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { deliverNotificationPush } from './notificationService.js';
import { MINIMUM_INITIAL_DEPOSIT } from '../config/constants.js';
import { getEffectivePlan, getPlanMinimumInvestment } from '../utils/investmentPlanRules.js';

export class InvestmentDeductionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const normalizeCentNoise = (value, scale = value) => {
  const cents = Math.round(value * 100) / 100;
  return Math.abs(value - cents) <= Number.EPSILON * Math.max(1, Math.abs(scale)) * 4 ? cents : value;
};

export const deductInvestment = async ({ userId, adminId, requestId, amount, reason }) => {
  const text = typeof amount === 'number' ? String(amount) : amount;
  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(requestId)
    || !mongoose.isValidObjectId(adminId) || typeof text !== 'string'
    || !/^\d+(?:\.\d{1,2})?$/.test(text)
    || !Number.isSafeInteger(Math.round(Number(text) * 100)) || Number(text) <= 0
    || normalizedReason.length < 10 || normalizedReason.length > 300) {
    throw new InvestmentDeductionError(400, 'Provide a valid request ID, positive amount with at most two decimals, and a reason of 10 to 300 characters.');
  }
  const value = Number(text);
  const checkExisting = (existing) => {
    if (existing.type !== 'ADMIN_INVESTMENT_DEDUCTION'
      || String(existing.user) !== String(userId)
      || String(existing.deductionBy) !== String(adminId)
      || existing.amount !== value || existing.deductionReason !== normalizedReason) {
      throw new InvestmentDeductionError(409, 'This request ID was already used for a different transaction.');
    }
    return { transaction: existing, alreadyProcessed: true };
  };
  const session = await mongoose.startSession();
  let result;
  let notification;
  try {
    try {
      await session.withTransaction(async () => {
        notification = null;
        const existing = await Transaction.findById(requestId).session(session);
        if (existing) {
          result = checkExisting(existing);
          return;
        }
        const user = await User.findOne({ _id: userId, role: 'user' }).session(session);
        if (!user) throw new InvestmentDeductionError(404, 'User not found.');
        const plan = getEffectivePlan(user);
        if (plan === 'PENDING') throw new InvestmentDeductionError(409, 'User has not selected an investment plan.');
        const minimum = getPlanMinimumInvestment(plan);
        const wallet = await Wallet.findOne({ user: userId }).session(session);
        if (!wallet) throw new InvestmentDeductionError(404, 'User wallet not found.');
        if (!Number.isFinite(wallet.mainBalance) || wallet.mainBalance < 0) {
          throw new InvestmentDeductionError(409, 'Investment balance is invalid; deduction was not applied.');
        }
        const before = normalizeCentNoise(wallet.mainBalance);
        if (value > before) {
          throw new InvestmentDeductionError(400, 'Insufficient investment balance.');
        }
        wallet.mainBalance = normalizeCentNoise(before - value, before);
        if (plan === 'MICRO' && before >= MINIMUM_INITIAL_DEPOSIT && wallet.mainBalance < MINIMUM_INITIAL_DEPOSIT) {
          user.referralQualifiedAt = null;
          await user.save({ session });
        }
        if (wallet.mainBalance < minimum) {
          wallet.yieldPaused = true;
          wallet.nextYieldAt = null;
        }
        await wallet.save({ session });
        const transaction = new Transaction({
          _id: requestId, user: userId, type: 'ADMIN_INVESTMENT_DEDUCTION',
          amount: value, status: 'COMPLETED', deductionBy: adminId,
          deductionReason: normalizedReason, deductionBalanceBefore: before,
          deductionBalanceAfter: wallet.mainBalance,
          description: 'Admin deduction from investment balance',
        });
        await transaction.save({ session });
        notification = new Notification({
          user: userId, type: 'INVESTMENT_DEDUCTION', title: 'Investment balance adjusted',
          message: `$${value.toFixed(2)} USDT was deducted from your investment balance by an administrator.${wallet.mainBalance < minimum ? ` Profit is paused while investment is below $${minimum}.` : ''}`,
          url: '/transactions',
        });
        await notification.save({ session });
        result = { transaction, alreadyProcessed: false };
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const existing = await Transaction.findById(requestId);
      if (!existing) throw error;
      result = checkExisting(existing);
      notification = null;
    }
  } finally {
    await session.endSession();
  }
  if (notification) deliverNotificationPush(userId, notification);
  return result;
};
