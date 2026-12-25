import mongoose from 'mongoose';

const profitControlSchema = new mongoose.Schema({
  _id: { type: String, default: 'global' },
  paused: { type: Boolean, default: false },
  resumedAt: { type: Date, default: null },
  revision: { type: Number, default: 0 },
}, { timestamps: true });

const profitControlEventSchema = new mongoose.Schema({
  requestId: { type: String, required: true, unique: true },
  admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  paused: { type: Boolean, required: true },
  subject: { type: String, default: '' },
  message: { type: String, default: '' },
  dispatch: { type: mongoose.Schema.Types.ObjectId, ref: 'AnnouncementDispatch', default: null },
}, { timestamps: true });

export const ProfitControl = mongoose.model('ProfitControl', profitControlSchema);
export const ProfitControlEvent = mongoose.model('ProfitControlEvent', profitControlEventSchema);
