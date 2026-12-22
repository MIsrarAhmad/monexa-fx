import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { MINIMUM_INITIAL_DEPOSIT } from '../config/constants.js';
import { addBalancesExactly, getPlanMinimumInvestment } from '../utils/investmentPlanRules.js';
import { deliverNotificationPush } from './notificationService.js';
import { sendResolutionTransactionEmail } from '../utils/transactionEmail.js';
import { MicroWithdrawalError } from './microWithdrawal.js';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export const resolveMicroWithdrawal = async ({ transactionId, action, payoutTxHash }) => {
  const session = await mongoose.startSession();
  let result;
  let notification;
  try {
    await session.withTransaction(async () => {
      notification = null;
      const transaction = await Transaction.findById(transactionId).session(session);
      if (!transaction || transaction.type !== 'WITHDRAWAL_REQUEST' || transaction.withdrawalPlan !== 'MICRO') {
        throw new MicroWithdrawalError(404, 'Micro withdrawal not found.');
      }
      if (transaction.status !== 'PENDING') throw new MicroWithdrawalError(409, `Transaction already ${transaction.status.toLowerCase()}.`);
      const wallet = await Wallet.findOne({ user: transaction.user }).session(session);
      const user = await User.findById(transaction.user).session(session);
      if (!wallet || !user) throw new MicroWithdrawalError(404, 'User or wallet not found.');
      if (user.investmentPlan !== 'MICRO') throw new MicroWithdrawalError(409, 'Account plan changed while this withdrawal was pending.');
      if (action === 'REJECT') {
        const previousMain = wallet.mainBalance;
        wallet.mainBalance = addBalancesExactly(wallet.mainBalance, transaction.reservedMainBalance);
        wallet.profitBalance = addBalancesExactly(wallet.profitBalance, transaction.reservedProfitBalance);
        wallet.referralBalance = addBalancesExactly(wallet.referralBalance, transaction.reservedReferralBalance);
        const minimum = getPlanMinimumInvestment('MICRO');
        if (previousMain < minimum && wallet.mainBalance >= minimum) {
          user.firstDepositAt = new Date();
          wallet.yieldPaused = false;
          wallet.nextYieldAt = new Date(Date.now() + DAY_IN_MS);
        }
        if (previousMain < MINIMUM_INITIAL_DEPOSIT && wallet.mainBalance >= MINIMUM_INITIAL_DEPOSIT) {
          user.referralQualifiedAt = new Date();
        }
        transaction.status = 'REJECTED';
        notification = new Notification({
          user: transaction.user, type: 'WITHDRAWAL_REJECTED', title: 'Withdrawal request update',
          message: `Your $${transaction.amount.toFixed(2)} USDT withdrawal was not approved. Reserved funds have been restored to your wallet.`,
          url: '/transactions',
        });
      } else if (action === 'APPROVE') {
        wallet.unwithdrawnProfitCounter = 0;
        wallet.lastWithdrawalAt = new Date();
        user.firstDepositAt = new Date();
        transaction.status = 'COMPLETED';
        if (payoutTxHash) transaction.txHash = payoutTxHash;
        notification = new Notification({
          user: transaction.user, type: 'WITHDRAWAL_APPROVED', title: 'Withdrawal request marked completed',
          message: `Your $${transaction.amount.toFixed(2)} USDT withdrawal request was marked completed by an administrator.`,
          url: '/transactions',
        });
      } else {
        throw new MicroWithdrawalError(400, 'Invalid withdrawal action.');
      }
      await wallet.save({ session });
      if (user.isModified()) await user.save({ session });
      await transaction.save({ session });
      await notification.save({ session });
      result = { transaction, user };
    });
  } finally {
    await session.endSession();
  }
  if (notification) {
    deliverNotificationPush(result.transaction.user, notification);
    void sendResolutionTransactionEmail(result.transaction, action === 'APPROVE' ? 'completed' : 'rejected', result.user);
  }
  return result.transaction;
};
