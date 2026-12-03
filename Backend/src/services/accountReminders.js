import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import Wallet from '../models/Wallet.js';
import { sendEmail } from './emailService.js';
import { depositReminderTemplate, kycReminderTemplate } from '../utils/emailTemplates.js';

const DAY = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 100;

export const processAccountReminders = async (now = new Date()) => {
  const cutoff = new Date(now.getTime() - DAY);
  const baseUrl = process.env.FRONTEND_URL || 'https://monexafx.com';
  for (const kind of ['kyc', 'deposit']) {
    const field = kind === 'kyc' ? 'lastKycReminderAt' : 'lastDepositReminderAt';
    const filter = {
      role: 'user', isActive: { $ne: false }, emailVerified: { $ne: false },
      createdAt: { $lte: cutoff },
      $or: [{ [field]: { $exists: false } }, { [field]: null }, { [field]: { $lte: cutoff } }],
      ...(kind === 'kyc' ? { kycStatus: { $ne: 'APPROVED' } } : {}),
    };
    const candidates = await User.find(filter).select('_id').sort({ [field]: 1, _id: 1 }).limit(BATCH_SIZE).lean();
    for (const candidate of candidates) {
      const user = await User.findOneAndUpdate(
        { ...filter, _id: candidate._id },
        { $set: { [field]: now } },
        { returnDocument: 'after' }
      ).select('name email kycStatus emailVerified isActive firstDepositAt');
      if (!user) continue;

      if (kind === 'kyc') {
        const current = await User.findOne({ _id: user._id, role: 'user', isActive: { $ne: false }, emailVerified: { $ne: false }, kycStatus: { $ne: 'APPROVED' } }).select('name email kycStatus').lean();
        if (!current) continue;
        const sent = await sendEmail({
          to: current.email,
          subject: 'Your Monexa FX verification status',
          html: kycReminderTemplate(current.name, current.kycStatus, new URL('/verification', baseUrl).toString()),
        });
        if (!sent) console.error(`KYC reminder delivery failed for user ${current._id}; next attempt after 24 hours.`);
      } else {
        if (user.firstDepositAt || await Wallet.exists({ user: user._id, mainBalance: { $gt: 0 } })) continue;
        const completed = await Transaction.exists({ user: user._id, type: 'DEPOSIT', status: { $in: ['COMPLETED', 'APPROVED'] } });
        if (completed) continue;
        const pending = await Transaction.exists({ user: user._id, type: 'DEPOSIT', status: 'PENDING' });
        const current = await User.findOne({ _id: user._id, role: 'user', isActive: { $ne: false }, emailVerified: { $ne: false } }).select('name email').lean();
        if (!current) continue;
        const sent = await sendEmail({
          to: current.email,
          subject: 'Your Monexa FX account update',
          html: depositReminderTemplate(current.name, Boolean(pending), new URL('/dashboard-home', baseUrl).toString()),
        });
        if (!sent) console.error(`Deposit reminder delivery failed for user ${current._id}; next attempt after 24 hours.`);
      }
    }
  }
};
