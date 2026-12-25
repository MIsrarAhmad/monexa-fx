import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { MINIMUM_INITIAL_DEPOSIT, MINIMUM_WITHDRAWAL_AMOUNT, WITHDRAWAL_FEE_PERCENTAGE } from '../config/constants.js';
import { getWithdrawalEligibility } from '../utils/withdrawalRules.js';
import { getPlanMinimumInvestment, reserveWithdrawalBalances } from '../utils/investmentPlanRules.js';
import { getMinimumDepositForBalance } from '../utils/depositRules.js';
import { deliverNotificationPush } from './notificationService.js';

export class MicroWithdrawalError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const requestMicroWithdrawal = async ({ userId, amount, receiverAddress }) => {
  if (!Number.isFinite(amount) || amount <= 0
    || typeof receiverAddress !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(receiverAddress)) {
    throw new MicroWithdrawalError(400, 'Provide a valid amount and USDT TRC20 receiving address.');
  }
  if (amount < MINIMUM_WITHDRAWAL_AMOUNT) {
    throw new MicroWithdrawalError(400, `Minimum withdrawal request is $${MINIMUM_WITHDRAWAL_AMOUNT} USDT before fees.`);
  }
  const session = await mongoose.startSession();
  let result;
  let notification;
  try {
    await session.withTransaction(async () => {
      notification = null;
      const user = await User.findById(userId).session(session);
      if (!user || user.kycStatus !== 'APPROVED') {
        throw new MicroWithdrawalError(403, 'KYC verification is required before withdrawing.');
      }
      if (user.investmentPlan !== 'MICRO') {
        throw new MicroWithdrawalError(409, 'Your investment plan changed. Refresh and try again.');
      }
      const wallet = await Wallet.findOne({ user: userId }).session(session);
      if (!wallet) throw new MicroWithdrawalError(404, 'Wallet record not found.');
      if (![wallet.mainBalance, wallet.profitBalance, wallet.referralBalance]
        .every((balance) => Number.isFinite(balance) && balance >= 0)) {
        throw new MicroWithdrawalError(409, 'Wallet balances are invalid. Contact support.');
      }
      let balances;
      try {
        balances = reserveWithdrawalBalances(wallet, amount);
      } catch (error) {
        if (error.message !== 'Insufficient total balance.') throw error;
        throw new MicroWithdrawalError(400, 'Insufficient total balance.');
      }
      const priorWithdrawalCount = await Transaction.countDocuments({
        user: userId, type: 'WITHDRAWAL_REQUEST', status: { $in: ['PENDING', 'COMPLETED'] },
      }).session(session);
      const eligibility = getWithdrawalEligibility({ user, wallet, priorWithdrawalCount, permanentlyUnlocked: false });
      if (!eligibility.canWithdraw) {
        throw new MicroWithdrawalError(400, `Withdrawal locked until $30 in investment profit is earned. Current: $${(wallet.microInvestmentProfitEarned || 0).toFixed(2)} USDT.`);
      }

      const previousMainBalance = wallet.mainBalance;
      const { reservedProfitBalance, reservedReferralBalance, reservedMainBalance } = balances;
      wallet.mainBalance = balances.mainBalance;
      wallet.profitBalance = balances.profitBalance;
      wallet.referralBalance = balances.referralBalance;
      const minimum = getPlanMinimumInvestment('MICRO');
      if (wallet.mainBalance < minimum) {
        wallet.yieldPaused = true;
        wallet.nextYieldAt = null;
      }
      wallet.trc20Address = receiverAddress;
      await wallet.save({ session });
      if (previousMainBalance >= MINIMUM_INITIAL_DEPOSIT && wallet.mainBalance < MINIMUM_INITIAL_DEPOSIT) {
        user.referralQualifiedAt = null;
        await user.save({ session });
      }

      const feeDeducted = Number((amount * WITHDRAWAL_FEE_PERCENTAGE).toFixed(2));
      const netAmount = Number((amount - feeDeducted).toFixed(2));
      const transaction = new Transaction({
        user: userId, type: 'WITHDRAWAL_REQUEST', amount,
        reservedProfitBalance, reservedReferralBalance, reservedMainBalance,
        profitUnlockQualified: false, withdrawalPlan: 'MICRO', feeDeducted, netAmount,
        paymentMethod: 'TRC20', receiverAddress, status: 'PENDING',
        description: `USDT TRC20 withdrawal request (Net Payout: $${netAmount} USDT)`,
      });
      await transaction.save({ session });
      notification = new Notification({
        user: userId, type: 'WITHDRAWAL_PENDING', title: 'Withdrawal request received',
        message: `Your $${amount.toFixed(2)} USDT TRC20 withdrawal request is awaiting admin review.`,
        url: '/transactions',
      });
      await notification.save({ session });
      if (previousMainBalance >= minimum && wallet.mainBalance < minimum) {
        const shortfall = getMinimumDepositForBalance(wallet.mainBalance, 'MICRO');
        const pausedNotification = new Notification({
          user: userId, type: 'YIELD_PAUSED', title: 'Profit paused while withdrawal is pending',
          message: `Your reserved withdrawal brought principal below $${minimum}. Add $${shortfall.toFixed(2)} USDT to restore the minimum and restart the 24-hour activation. Rejected requests restore reserved funds.`,
          url: '/dashboard',
        });
        await pausedNotification.save({ session });
      }
      result = { transaction, user, netAmount, walletStatus: {
        mainBalance: wallet.mainBalance, profitBalance: wallet.profitBalance, referralBalance: wallet.referralBalance,
      } };
    });
  } finally {
    await session.endSession();
  }
  if (notification) deliverNotificationPush(userId, notification);
  return result;
};
