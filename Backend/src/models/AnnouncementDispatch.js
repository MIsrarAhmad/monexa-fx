import mongoose from 'mongoose';

const announcementDispatchSchema = new mongoose.Schema({
  requestId: { type: String, required: true, unique: true },
  admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  audience: { type: String, enum: ['all', 'kyc_approved'], required: true },
  title: { type: String, required: true, maxlength: 100 },
  message: { type: String, required: true, maxlength: 131072 },
  kind: { type: String, enum: ['announcement', 'profit_pause'], default: 'announcement' },
  recipientCount: { type: Number, required: true },
}, { timestamps: true });

const announcementDeliverySchema = new mongoose.Schema({
  dispatch: { type: mongoose.Schema.Types.ObjectId, ref: 'AnnouncementDispatch', required: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'processing', 'done', 'skipped', 'unknown'], default: 'pending', index: true },
  startedAt: Date,
  notificationCreated: { type: Boolean, default: false },
  emailAccepted: { type: Boolean, default: false },
}, { timestamps: true });

announcementDeliverySchema.index({ dispatch: 1, user: 1 }, { unique: true });

export const AnnouncementDispatch = mongoose.model('AnnouncementDispatch', announcementDispatchSchema);
export const AnnouncementDelivery = mongoose.model('AnnouncementDelivery', announcementDeliverySchema);
