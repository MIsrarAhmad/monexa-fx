import { sendNotification, setVapidDetails } from 'web-push';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import User from '../models/User.js';

let missingVapidWarningLogged = false;

const getVapidConfiguration = () => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return null;
  return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT };
};

export const getPublicVapidKey = () => getVapidConfiguration()?.publicKey || null;

const sendPushNotification = async (userId, notification) => {
  const subscriptions = await PushSubscription.find({ user: userId });
  if (!subscriptions.length) return;

  const vapid = getVapidConfiguration();
  if (!vapid) {
    if (!missingVapidWarningLogged) {
      console.warn('Push delivery is disabled: configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT.');
      missingVapidWarningLogged = true;
    }
    return;
  }

  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const payload = JSON.stringify({
    title: notification.title,
    body: notification.message,
    url: notification.url,
    tag: String(notification._id),
  });

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: subscription.keys,
        },
        payload
      );
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await PushSubscription.deleteOne({ _id: subscription._id });
        return;
      }
      console.error(`Push delivery failed for subscription ${subscription._id}:`, error.message);
    }
  }));
};

export const deliverNotificationPush = (userId, notification) => {
  sendPushNotification(userId, notification).catch((error) => {
    console.error(`Push delivery could not be started for notification ${notification._id}:`, error.message);
  });
};

export const notifyUser = async ({ userId, type, title, message, url = '/dashboard-home' }) => {
  try {
    const notification = await Notification.create({
      user: userId,
      type,
      title,
      message,
      url,
    });
    deliverNotificationPush(userId, notification);
    return notification;
  } catch (error) {
    console.error(`Could not create or deliver ${type} notification for user ${userId}:`, error.message);
    return null;
  }
};

export const notifyAdminsOfRegistration = async (user) => {
  try {
    const admins = await User.find({ role: 'admin' }).select('_id');
    const suffix = ` (${user.email}) registered an account.`;
    const results = await Promise.all(admins.map((admin) => notifyUser({
      userId: admin._id,
      type: 'NEW_REGISTRATION',
      title: 'New user registration',
      message: `${user.name.slice(0, Math.max(0, 300 - suffix.length))}${suffix}`,
      url: '/admin',
    })));
    if (results.some((result) => !result)) {
      console.error(`Registration notification could not be created for every admin for user ${user._id}.`);
    }
  } catch (error) {
    console.error(`Could not notify admins of registration ${user._id}:`, error.message);
  }
};

export const notifyAdminsOfVerification = async (user, verificationType) => {
  const isKyc = verificationType === 'kyc';
  const type = isKyc ? 'KYC_VERIFIED' : 'EMAIL_VERIFIED';
  const title = isKyc ? 'User identity verified' : 'User email verified';
  const message = `${user.name} (${user.email}) ${isKyc ? 'completed identity verification' : 'verified their email address'}.`;
  try {
    const admins = await User.find({ role: 'admin' }).select('_id');
    const results = await Promise.all(admins.map((admin) => notifyUser({
      userId: admin._id, type, title, message, url: '/admin',
    })));
    if (results.some((result) => !result)) {
      console.error(`Could not notify every admin about ${verificationType} verification for user ${user._id}.`);
    }
  } catch (error) {
    console.error(`Could not notify admins about ${verificationType} verification for user ${user._id}:`, error.message);
  }
};
