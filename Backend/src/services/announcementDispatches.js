import mongoose from 'mongoose';
import User from '../models/User.js';
import { AnnouncementDelivery, AnnouncementDispatch } from '../models/AnnouncementDispatch.js';
import { notifyUser } from './notificationService.js';
import { sendEmail } from './emailService.js';
import { announcementEmailTemplate } from '../utils/emailTemplates.js';

const getRecipientFilter = (audience) => ({
  role: 'user',
  ...(audience === 'kyc_approved' ? { kycStatus: 'APPROVED' } : {}),
});

export const queueAnnouncement = async ({ requestId, adminId, audience, title, message }) => {
  const existing = await AnnouncementDispatch.findOne({ requestId });
  if (existing) {
    const same = String(existing.admin) === String(adminId)
      && existing.audience === audience && existing.title === title && existing.message === message;
    if (!same) throw Object.assign(new Error('This request ID belongs to another announcement.'), { status: 409 });
    return existing;
  }

  const session = await mongoose.startSession();
  try {
    let dispatch;
    await session.withTransaction(async () => {
      const recipients = await User.find(getRecipientFilter(audience)).select('_id').session(session).lean();
      [dispatch] = await AnnouncementDispatch.create([{
        requestId, admin: adminId, audience, title, message, recipientCount: recipients.length,
      }], { session });
      if (recipients.length) {
        await AnnouncementDelivery.insertMany(
          recipients.map(({ _id }) => ({ dispatch: dispatch._id, user: _id })),
          { session }
        );
      }
    });
    return dispatch;
  } catch (error) {
    if (error.code === 11000) {
      const concurrent = await AnnouncementDispatch.findOne({ requestId });
      if (concurrent && String(concurrent.admin) === String(adminId)
        && concurrent.audience === audience && concurrent.title === title && concurrent.message === message) return concurrent;
      if (concurrent) throw Object.assign(new Error('This request ID belongs to another announcement.'), { status: 409 });
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const getAnnouncementDispatchStatus = async (dispatch) => {
  const groups = await AnnouncementDelivery.aggregate([
    { $match: { dispatch: dispatch._id } },
    { $group: {
      _id: '$status',
      count: { $sum: 1 },
      notifications: { $sum: { $cond: ['$notificationCreated', 1, 0] } },
      emailsAccepted: { $sum: { $cond: ['$emailAccepted', 1, 0] } },
    } },
  ]);
  const result = {
    total: dispatch.recipientCount, pending: 0, processing: 0, done: 0, skipped: 0, unknown: 0,
    notifications: 0, emailsAccepted: 0,
  };
  for (const group of groups) {
    result[group._id] = group.count;
    result.notifications += group.notifications;
    result.emailsAccepted += group.emailsAccepted;
  }
  return result;
};

export const processAnnouncementDispatches = async () => {
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
  const stale = await AnnouncementDelivery.updateMany(
    { status: 'processing', startedAt: { $lt: staleBefore } },
    { $set: { status: 'unknown' } }
  );
  if (stale.modifiedCount) {
    console.error(`${stale.modifiedCount} announcement deliveries have unknown outcomes after interruption.`);
  }

  for (let index = 0; index < 5; index += 1) {
    const delivery = await AnnouncementDelivery.findOneAndUpdate(
      { status: 'pending' },
      { $set: { status: 'processing', startedAt: new Date() } },
      { sort: { createdAt: 1, _id: 1 }, new: true }
    );
    if (!delivery) break;

    try {
      const dispatch = await AnnouncementDispatch.findById(delivery.dispatch);
      if (!dispatch) throw new Error('Announcement dispatch not found.');
      const user = await User.findOne({
        _id: delivery.user,
        ...getRecipientFilter(dispatch.audience),
      }).select('_id name email').lean();
      if (!user) {
        await AnnouncementDelivery.updateOne(
          { _id: delivery._id, status: 'processing' },
          { $set: { status: 'skipped' } }
        );
        continue;
      }

      const notification = await notifyUser({
        userId: user._id,
        type: 'ANNOUNCEMENT',
        title: dispatch.title,
        message: dispatch.kind === 'profit_pause'
          ? 'Daily investment profit and passive referral income are temporarily paused. Please check your email for details.'
          : dispatch.message,
        url: '/dashboard-home',
      });
      const hasName = typeof user.name === 'string' && user.name.trim().length > 0;
      const emailAccepted = user.email && hasName ? await sendEmail({
        to: user.email,
        subject: `${dispatch.title} - MonexaFX`,
        html: announcementEmailTemplate(dispatch.title, dispatch.message, user.name.trim()),
      }) : false;
      if (!user.email) console.error(`Announcement dispatch ${dispatch._id} has a recipient without an email address.`);
      if (!hasName) console.error(`Announcement dispatch ${dispatch._id} has a recipient without a registered name; email not sent.`);
      const result = await AnnouncementDelivery.updateOne(
        { _id: delivery._id, status: 'processing' },
        { $set: { status: 'done', notificationCreated: Boolean(notification), emailAccepted } }
      );
      if (!result.modifiedCount) {
        console.error(`Announcement delivery ${delivery._id} completed after its lease expired; review its outcome.`);
      }
    } catch (error) {
      console.error(`Announcement delivery ${delivery._id} interrupted:`, error.message);
      await AnnouncementDelivery.updateOne(
        { _id: delivery._id, status: 'processing' },
        { $set: { status: 'unknown' } }
      );
    }
  }
};
