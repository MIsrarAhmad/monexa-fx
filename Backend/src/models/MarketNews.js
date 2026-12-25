import mongoose from 'mongoose';

const marketNewsSchema = new mongoose.Schema({
  url: { type: String, required: true, unique: true, maxlength: 2048 },
  title: { type: String, required: true, maxlength: 500 },
  source: { type: String, required: true, maxlength: 200 },
  publishedAt: { type: Date, required: true },
  pending: { type: Boolean, default: true, index: true },
  cursor: { type: mongoose.Schema.Types.ObjectId, default: null },
  revision: { type: Number, default: 0 },
}, { timestamps: true });

marketNewsSchema.index({ publishedAt: -1 });
const feedStateSchema = new mongoose.Schema({
  _id: { type: String, default: 'news' },
  lastSuccessAt: Date,
  lastFailureAt: Date,
}, { timestamps: true });

export const MarketNewsFeedState = mongoose.model('MarketNewsFeedState', feedStateSchema);
export default mongoose.model('MarketNews', marketNewsSchema);
