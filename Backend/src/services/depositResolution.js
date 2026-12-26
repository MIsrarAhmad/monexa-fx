import mongoose from 'mongoose';
import Transaction from '../models/Transaction.js';
import Wallet from '../models/Wallet.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { getMinimumDepositForBalance } from '../utils/depositRules.js';
import { MINIMUM_INITIAL_DEPOSIT } from '../config/constants.js';
import { addBalancesExactly, decimalParts, getEffectivePlan, getPlanMinimumInvestment } from '../utils/investmentPlanRules.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export class DepositResolutionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const validAmount = (value) => {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return Number.isSafeInteger(Math.round(amount * 100)) && amount > 0 ? amount : null;
};

const isExactSum = (first, second, result) => {
  const parts = [first, second, result].map(decimalParts);
  const exponent = Math.min(...parts.map((part) => part.exponent));
  const units = parts.map((part) => part.digits * 10n ** BigInt(part.exponent - exponent));
  return units[0] + units[1] === units[2];
};

export const resolveDeposit = async ({
  transactionId, merchantTradeNo, action, correctedAmount, correctionReason, reviewerId, gatewayAmount, extraCredit,
}) => {
  let bonus = 0;
  if (extraCredit !== undefined) {
    if (action !== 'APPROVE' || gatewayAmount !== undefined || !reviewerId) {
      throw new DepositResolutionError(400, 'Extra credit is only available for admin deposit approvals.');
    }
    const text = typeof extraCredit === 'number' ? String(extraCredit) : extraCredit;
    if (typeof text !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(text)) {
      throw new DepositResolutionError(400, 'Enter a non-negative extra credit with at most two decimal places.');
    }
    if (Number(text) !== 0) {
      bonus = validAmount(extraCredit);
      if (bonus === null) throw new DepositResolutionError(400, 'Enter a non-negative extra credit with at most two decimal places.');
    }
  }
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const query = transactionId ? Transaction.findById(transactionId) : Transaction.findOne({ merchantTradeNo });
      const transaction = await query.session(session);
      if (!transaction || transaction.type !== 'DEPOSIT') {
        throw new DepositResolutionError(404, 'Deposit transaction not found.');
      }
      if (transaction.status !== 'PENDING') {
        const error = new DepositResolutionError(409, `Deposit already ${transaction.status.toLowerCase()}.`);
        error.depositStatus = transaction.status;
        throw error;
      }
      if (action === 'REJECT') {
        transaction.status = 'REJECTED';
        await transaction.save({ session });
        result = { transaction };
        return;
      }

      const wallet = await Wallet.findOne({ user: transaction.user }).session(session);
      if (!wallet) throw new DepositResolutionError(404, 'User wallet record not found.');
      const user = await User.findById(transaction.user).session(session);
      if (!user) throw new DepositResolutionError(404, 'User account not found.');
      const plan = getEffectivePlan(user);
      if (plan === 'PENDING') throw new DepositResolutionError(409, 'Select an investment plan before resolving this deposit.');
      const threshold = getPlanMinimumInvestment(plan);
      let amount = transaction.amount;
      if (gatewayAmount !== undefined) {
        amount = Number(gatewayAmount);
        if ((typeof gatewayAmount !== 'number' && typeof gatewayAmount !== 'string')
          || !Number.isFinite(amount) || amount <= 0) {
          throw new DepositResolutionError(400, 'Invalid payment amount.');
        }
      } else if (correctedAmount !== undefined) {
        const verifiedAmount = validAmount(correctedAmount);
        if (verifiedAmount === null) {
          throw new DepositResolutionError(400, 'Enter a positive verified amount with at most two decimal places.');
        }
        if (verifiedAmount !== transaction.amount) {
          if (transaction.merchantTradeNo || transaction.paymentMethod !== 'TRC20' || !transaction.paymentProofUrl) {
            throw new DepositResolutionError(400, 'Only manual TRC20 deposits with a proof can be corrected.');
          }
          const reason = typeof correctionReason === 'string' ? correctionReason.trim() : '';
          if (reason.length < 10 || reason.length > 300 || !reviewerId) {
            throw new DepositResolutionError(400, 'Provide a correction reason of 10 to 300 characters.');
          }
          transaction.originalSubmittedAmount = transaction.amount;
          transaction.depositCorrectionReason = reason;
          transaction.depositCorrectedBy = reviewerId;
          transaction.depositCorrectedAt = new Date();
          amount = verifiedAmount;
        }
      }
      const corrected = transaction.originalSubmittedAmount != null;
      const minimum = transaction.minimumRequiredAtSubmission ?? getMinimumDepositForBalance(wallet.mainBalance, plan);
      if (gatewayAmount === undefined && !corrected && amount < minimum) {
        throw new DepositResolutionError(400, `This deposit is below the required minimum of $${minimum.toFixed(2)} USDT.`);
      }

      const previousBalance = wallet.mainBalance;
      const depositBalance = plan === 'MICRO' || bonus ? addBalancesExactly(wallet.mainBalance, amount) : wallet.mainBalance + amount;
      const totalCredit = bonus ? addBalancesExactly(amount, bonus) : amount;
      const newBalance = bonus ? addBalancesExactly(depositBalance, bonus) : depositBalance;
      if (bonus && (![totalCredit, newBalance].every((value) => Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER / 100)
        || !isExactSum(wallet.mainBalance, amount, depositBalance)
        || !isExactSum(amount, bonus, totalCredit)
        || !isExactSum(depositBalance, bonus, newBalance))) {
        throw new DepositResolutionError(400, 'Extra credit would exceed the supported balance precision.');
      }
      wallet.mainBalance = newBalance;
      if (plan === 'MICRO' && previousBalance < MINIMUM_INITIAL_DEPOSIT && wallet.mainBalance >= MINIMUM_INITIAL_DEPOSIT) {
        user.referralQualifiedAt = new Date();
        await user.save({ session });
      }
      if (previousBalance < threshold && wallet.mainBalance >= threshold) {
        const approvedAt = new Date();
        if (user) {
          user.firstDepositAt = approvedAt;
          await user.save({ session });
        }
        wallet.yieldPaused = false;
        wallet.nextYieldAt = new Date(approvedAt.getTime() + DAY_IN_MS);
      }
      transaction.amount = amount;
      transaction.status = 'COMPLETED';
      let notification;
      if (bonus) {
        transaction.depositExtraCredit = bonus;
        transaction.depositExtraCreditBy = reviewerId;
        transaction.depositExtraCreditAt = new Date();
        [notification] = await Notification.create([{
          user: transaction.user,
          type: 'DEPOSIT_APPROVED',
          title: 'Deposit and extra credit approved',
          message: `Your $${amount.toFixed(2)} USDT deposit plus $${bonus.toFixed(2)} USDT extra credit was approved. Total credited: $${totalCredit.toFixed(2)} USDT.`,
          url: '/transactions',
        }], { session });
      }
      await wallet.save({ session });
      await transaction.save({ session });
      result = { transaction, user, updatedMainBalance: wallet.mainBalance, notification, totalCredit };
    });
    return result;
  } finally {
    await session.endSession();
  }
};
