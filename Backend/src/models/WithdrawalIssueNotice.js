import mongoose from 'mongoose';

const noticeSchema = new mongoose.Schema({
  requestId: { type: String, required: true, unique: true },
  admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  scope: { type: String, enum: ['verified', 'withdrawal'], required: true },
  withdrawal: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  recipientCount: { type: Number, required: true },
}, { timestamps: true });

const deliverySchema = new mongoose.Schema({
  notice: { type: mongoose.Schema.Types.ObjectId, ref: 'WithdrawalIssueNotice', required: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'processing', 'done', 'skipped', 'unknown'], default: 'pending', index: true },
  startedAt: Date,
  notificationCreated: { type: Boolean, default: false },
  emailAccepted: { type: Boolean, default: false },
}, { timestamps: true });

deliverySchema.index({ notice: 1, user: 1 }, { unique: true });
export const WithdrawalIssueNotice = mongoose.model('WithdrawalIssueNotice', noticeSchema);
export const WithdrawalIssueDelivery = mongoose.model('WithdrawalIssueDelivery', deliverySchema);
