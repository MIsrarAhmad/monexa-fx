import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { getMinimumDepositForBalance } from '../utils/depositRules.js';
import { deliverNotificationPush } from './notificationService.js';
import { isCombinedBalanceAbove } from '../utils/investmentPlanRules.js';

export class MicroDepositError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const submitMicroDeposit = async ({ userId, amount, txHash, paymentProofUrl, description }) => {
  const session = await mongoose.startSession();
  let result;
  let notification;
  try {
    await session.withTransaction(async () => {
      notification = null;
      const user = await User.findById(userId).session(session);
      if (!user || user.kycStatus !== 'APPROVED') throw new MicroDepositError(403, 'KYC verification is required before depositing.');
      if (user.investmentPlan !== 'MICRO') throw new MicroDepositError(409, 'Your investment plan changed. Refresh and try again.');
      const wallet = await Wallet.findOne({ user: userId }).session(session);
      if (!wallet) throw new MicroDepositError(404, 'Wallet not found.');
      if (!Number.isFinite(wallet.mainBalance) || wallet.mainBalance < 0
        || !Number.isFinite(amount) || amount <= 0 || typeof txHash !== 'string' || !txHash.trim()
        || typeof paymentProofUrl !== 'string' || !paymentProofUrl) {
        throw new MicroDepositError(400, 'Invalid deposit details.');
      }
      const pending = await Transaction.exists({ user: userId, type: 'DEPOSIT', status: 'PENDING' }).session(session);
      if (pending) throw new MicroDepositError(409, 'Wait for your pending deposit to be resolved before submitting another.');
      const existing = await Transaction.exists({ txHash }).session(session);
      if (existing) throw new MicroDepositError(400, 'This transaction ID has already been submitted.');
      const minimum = getMinimumDepositForBalance(wallet.mainBalance, 'MICRO');
      if (amount < minimum) throw new MicroDepositError(400, `Deposit at least $${minimum.toFixed(2)} USDT.`);
      if (!user.firstDepositAt && isCombinedBalanceAbove(amount, wallet.mainBalance, 200)) {
        throw new MicroDepositError(400, 'The initial Micro investment must not exceed $200 USDT.');
      }
      wallet.lastMicroDepositSubmittedAt = new Date();
      wallet.markModified('lastMicroDepositSubmittedAt');
      await wallet.save({ session });
      const transaction = new Transaction({
        user: userId, type: 'DEPOSIT', amount, minimumRequiredAtSubmission: minimum,
        principalAtSubmission: wallet.mainBalance, txHash, paymentMethod: 'TRC20',
        paymentProofUrl, status: 'PENDING', description: description || 'USDT TRC20 deposit proof submitted',
      });
      await transaction.save({ session });
      notification = new Notification({
        user: userId, type: 'DEPOSIT_PENDING', title: 'Deposit proof received',
        message: `Your $${amount.toFixed(2)} USDT deposit proof is in the review queue. We’ll notify you when it’s processed.`,
        url: '/transactions',
      });
      await notification.save({ session });
      result = { transaction, user };
    });
  } finally {
    await session.endSession();
  }
  if (notification) deliverNotificationPush(userId, notification);
  return result;
};
