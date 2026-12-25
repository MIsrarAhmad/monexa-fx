import mongoose from 'mongoose';
import User from '../models/User.js';
import { ProfitControl, ProfitControlEvent } from '../models/ProfitControl.js';
import { AnnouncementDelivery, AnnouncementDispatch } from '../models/AnnouncementDispatch.js';

export const DEFAULT_PROFIT_PAUSE_SUBJECT = 'Profit temporarily paused';

const eventSubject = (event) => event.subject || (!event.user && event.paused ? DEFAULT_PROFIT_PAUSE_SUBJECT : '');

export const ensureProfitControl = async () => {
  try {
    await ProfitControl.updateOne(
      { _id: 'global' },
      { $setOnInsert: { paused: false, resumedAt: null, revision: 0 } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
};

// All payout and control transactions write this document so stop cannot race a credit.
export const lockProfitControl = (session) => ProfitControl.findByIdAndUpdate(
  'global', { $inc: { revision: 1 } }, { returnDocument: 'after', session }
);

export const lockProfitUser = (userId, session) => User.findByIdAndUpdate(
  userId, { $inc: { profitControlRevision: 1 } }, { returnDocument: 'after', session }
);

export const getProfitResumeTime = (control, user) => Math.max(
  control.resumedAt ? new Date(control.resumedAt).getTime() : 0,
  user.adminProfitResumedAt ? new Date(user.adminProfitResumedAt).getTime() : 0
);

export const setProfitControl = async ({ requestId, adminId, userId = null, paused, subject = !userId && paused ? DEFAULT_PROFIT_PAUSE_SUBJECT : '', message = '' }) => {
  await ensureProfitControl();
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const existing = await ProfitControlEvent.findOne({ requestId }).session(session);
      if (existing) {
        if (String(existing.admin) !== String(adminId)
          || String(existing.user || '') !== String(userId || '')
          || existing.paused !== paused || eventSubject(existing) !== subject || existing.message !== message) {
          throw Object.assign(new Error('This request ID belongs to another action.'), { status: 409 });
        }
        result = existing;
        return;
      }

      const control = await lockProfitControl(session);
      if (!control) throw new Error('Profit control is unavailable.');
      let dispatch = null;
      if (userId) {
        const user = await lockProfitUser(userId, session);
        if (!user || user.role !== 'user') throw Object.assign(new Error('User not found.'), { status: 404 });
        if (user.adminProfitPaused === paused) {
          throw Object.assign(new Error('This user is already in the requested state.'), { status: 409 });
        }
        user.adminProfitPaused = paused;
        if (!paused) user.adminProfitResumedAt = new Date();
        await user.save({ session });
      } else {
        if (control.paused === paused) {
          throw Object.assign(new Error('Profit is already in the requested state.'), { status: 409 });
        }
        control.paused = paused;
        if (!paused) control.resumedAt = new Date();
        await control.save({ session });
        if (paused) {
          const recipients = await User.find({ role: 'user' }).select('_id').session(session).lean();
          [dispatch] = await AnnouncementDispatch.create([{
            requestId, admin: adminId, audience: 'all', title: subject,
            message, recipientCount: recipients.length, kind: 'profit_pause',
          }], { session });
          if (recipients.length) {
            await AnnouncementDelivery.insertMany(
              recipients.map(({ _id }) => ({ dispatch: dispatch._id, user: _id })),
              { session }
            );
          }
        }
      }
      [result] = await ProfitControlEvent.create([{
        requestId, admin: adminId, user: userId, paused, subject, message, dispatch: dispatch?._id || null,
      }], { session });
    });
    return result;
  } catch (error) {
    if (error.code === 11000) {
      const existing = await ProfitControlEvent.findOne({ requestId });
      if (existing && String(existing.admin) === String(adminId)
        && String(existing.user || '') === String(userId || '')
        && existing.paused === paused && eventSubject(existing) === subject && existing.message === message) return existing;
    }
    throw error;
  } finally {
    await session.endSession();
  }
};
