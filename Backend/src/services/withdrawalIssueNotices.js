import mongoose from 'mongoose';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import { WithdrawalIssueNotice, WithdrawalIssueDelivery } from '../models/WithdrawalIssueNotice.js';
import { notifyUser } from './notificationService.js';
import { sendEmail } from './emailService.js';
import { withdrawalIssueTemplate } from '../utils/emailTemplates.js';

export const ISSUE_TITLE = 'Update on withdrawal processing';
const issueMessage = (name, specificRequest) => `Hi ${name}, ${specificRequest ? 'your withdrawal request may be affected by' : 'withdrawal processing is experiencing'} a technical issue. Estimated resolution: 2–5 days (not guaranteed). We will share updates.`;

export const queueWithdrawalIssueNotice = async ({ requestId, adminId, withdrawalId }) => {
  const existing = await WithdrawalIssueNotice.findOne({ requestId });
  if (existing) {
    if (String(existing.admin) !== String(adminId) || String(existing.withdrawal || '') !== String(withdrawalId || '')) {
      throw Object.assign(new Error('This request ID belongs to another notice.'), { status: 409 });
    }
    return existing;
  }
  const session = await mongoose.startSession();
  try {
    let notice;
    await session.withTransaction(async () => {
      let recipients;
      if (withdrawalId) {
        const withdrawal = await Transaction.findOne({ _id: withdrawalId, type: 'WITHDRAWAL_REQUEST', status: 'PENDING' }).session(session);
        if (!withdrawal) throw Object.assign(new Error('Pending withdrawal request not found.'), { status: 404 });
        recipients = await User.find({ _id: withdrawal.user, role: 'user' }).select('_id').session(session).lean();
        if (!recipients.length) throw Object.assign(new Error('Withdrawal user not found.'), { status: 404 });
      } else {
        recipients = await User.find({ role: 'user', kycStatus: 'APPROVED' }).select('_id').session(session).lean();
      }
      [notice] = await WithdrawalIssueNotice.create([{
        requestId, admin: adminId, scope: withdrawalId ? 'withdrawal' : 'verified',
        ...(withdrawalId ? { withdrawal: withdrawalId } : {}), recipientCount: recipients.length,
      }], { session });
      if (recipients.length) {
        await WithdrawalIssueDelivery.insertMany(
          recipients.map((user) => ({ notice: notice._id, user: user._id })),
          { session }
        );
      }
    });
    return notice;
  } catch (error) {
    if (error.code === 11000) {
      const concurrent = await WithdrawalIssueNotice.findOne({ requestId });
      if (concurrent && String(concurrent.admin) === String(adminId) && String(concurrent.withdrawal || '') === String(withdrawalId || '')) return concurrent;
      if (concurrent) throw Object.assign(new Error('This request ID belongs to another notice.'), { status: 409 });
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const getWithdrawalIssueNoticeStatus = async (notice) => {
  const groups = await WithdrawalIssueDelivery.aggregate([
    { $match: { notice: notice._id } },
    { $group: {
      _id: '$status', count: { $sum: 1 },
      notifications: { $sum: { $cond: ['$notificationCreated', 1, 0] } },
      emailsAccepted: { $sum: { $cond: ['$emailAccepted', 1, 0] } },
    } },
  ]);
  const result = { total: notice.recipientCount, pending: 0, processing: 0, done: 0, skipped: 0, unknown: 0, notifications: 0, emailsAccepted: 0 };
  for (const group of groups) {
    result[group._id] = group.count;
    result.notifications += group.notifications;
    result.emailsAccepted += group.emailsAccepted;
  }
  return result;
};

export const processWithdrawalIssueNotices = async () => {
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
  const stale = await WithdrawalIssueDelivery.updateMany(
    { status: 'processing', startedAt: { $lt: staleBefore } }, { $set: { status: 'unknown' } }
  );
  if (stale.modifiedCount) console.error(`${stale.modifiedCount} withdrawal issue deliveries have an unknown outcome after interruption.`);
  for (let index = 0; index < 20; index += 1) {
    const delivery = await WithdrawalIssueDelivery.findOneAndUpdate(
      { status: 'pending' }, { $set: { status: 'processing', startedAt: new Date() } },
      { sort: { createdAt: 1, _id: 1 }, new: true }
    );
    if (!delivery) break;
    try {
      const notice = await WithdrawalIssueNotice.findById(delivery.notice);
      if (!notice) throw new Error('Notice not found');
      const user = await User.findOne({
        _id: delivery.user, role: 'user', ...(notice.scope === 'verified' ? { kycStatus: 'APPROVED' } : {}),
      }).select('_id name email').lean();
      const pending = notice.scope !== 'withdrawal' || await Transaction.exists({
        _id: notice.withdrawal, user: delivery.user, type: 'WITHDRAWAL_REQUEST', status: 'PENDING',
      });
      if (!user || !pending) {
        await WithdrawalIssueDelivery.updateOne({ _id: delivery._id, status: 'processing' }, { $set: { status: 'skipped' } });
        continue;
      }
      const notification = await notifyUser({
        userId: user._id, type: 'ANNOUNCEMENT', title: ISSUE_TITLE,
        message: issueMessage(user.name, notice.scope === 'withdrawal'), url: '/transactions',
      });
      const emailAccepted = await sendEmail({
        to: user.email, subject: 'Update on Withdrawal Processing',
        html: withdrawalIssueTemplate(user.name, notice.scope === 'withdrawal', process.env.FRONTEND_URL || 'https://monexafx.com'),
      });
      const result = await WithdrawalIssueDelivery.updateOne(
        { _id: delivery._id, status: 'processing' },
        { $set: { status: 'done', notificationCreated: Boolean(notification), emailAccepted } }
      );
      if (!result.modifiedCount) console.error(`Withdrawal issue delivery ${delivery._id} completed after its lease expired; outcome needs review.`);
    } catch (error) {
      console.error(`Withdrawal issue delivery ${delivery._id} interrupted:`, error.message);
      await WithdrawalIssueDelivery.updateOne({ _id: delivery._id, status: 'processing' }, { $set: { status: 'unknown' } });
    }
  }
};
