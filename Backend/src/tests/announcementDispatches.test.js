import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { AnnouncementDelivery, AnnouncementDispatch } from '../models/AnnouncementDispatch.js';
import { queueAnnouncement, processAnnouncementDispatches } from '../services/announcementDispatches.js';
import { announcementEmailTemplate } from '../utils/emailTemplates.js';

const requestId = 'c63f1cbb-5838-4ed9-b876-417300ec53a5';
const adminId = new mongoose.Types.ObjectId();
const firstUser = new mongoose.Types.ObjectId();
const secondUser = new mongoose.Types.ObjectId();

const mockQueue = (t, recipients = [{ _id: firstUser }, { _id: secondUser }]) => {
  const session = { withTransaction: async (callback) => callback(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AnnouncementDispatch, 'findOne', async () => null);
  const find = t.mock.method(User, 'find', () => ({ select: () => ({ session: () => ({ lean: async () => recipients }) }) }));
  const create = t.mock.method(AnnouncementDispatch, 'create', async ([dispatch]) => [{ ...dispatch, _id: new mongoose.Types.ObjectId() }]);
  const insertMany = t.mock.method(AnnouncementDelivery, 'insertMany', async () => []);
  return { find, create, insertMany };
};

test('all-user announcement snapshots registered users and queues delivery records atomically', async (t) => {
  const { find, create, insertMany } = mockQueue(t);
  const dispatch = await queueAnnouncement({
    requestId, adminId, audience: 'all', title: 'Update', message: 'A new platform update.',
  });
  assert.deepEqual(find.mock.calls[0].arguments[0], { role: 'user' });
  assert.equal(dispatch.recipientCount, 2);
  assert.deepEqual(insertMany.mock.calls[0].arguments[0].map((item) => item.user), [firstUser, secondUser]);
  assert.ok(create.mock.calls[0].arguments[1].session);
});

test('KYC-only announcement selects approved users on the server', async (t) => {
  const { find } = mockQueue(t, [{ _id: firstUser }]);
  await queueAnnouncement({
    requestId, adminId, audience: 'kyc_approved', title: 'Update', message: 'A new platform update.',
  });
  assert.deepEqual(find.mock.calls[0].arguments[0], { role: 'user', kycStatus: 'APPROVED' });
});

test('announcement request retry is idempotent and changed content cannot reuse an ID', async (t) => {
  const existing = { admin: adminId, audience: 'all', title: 'Update', message: 'A new platform update.' };
  t.mock.method(AnnouncementDispatch, 'findOne', async () => existing);
  assert.equal(await queueAnnouncement({
    requestId, adminId, audience: 'all', title: 'Update', message: 'A new platform update.',
  }), existing);
  await assert.rejects(queueAnnouncement({
    requestId, adminId, audience: 'kyc_approved', title: 'Update', message: 'A new platform update.',
  }), { status: 409 });
});

test('announcement email escapes HTML and preserves message line breaks', () => {
  const html = announcementEmailTemplate('<Update>', 'Hello <user>\nSecond line', '<Alice & Bob>', 'https://monexafx.com');
  assert.match(html, /&lt;Update&gt;/);
  assert.match(html, /Hello &lt;user&gt;<br>Second line/);
  assert.match(html, /Hello &lt;Alice &amp; Bob&gt;,/);
  assert.doesNotMatch(html, /<user>/);
  assert.match(html, /https:\/\/monexafx\.com/);
});

test('worker creates an inbox notification and attempts email, reporting channel results separately', async (t) => {
  const oldUser = process.env.SMTP_USER;
  const oldPass = process.env.SMTP_PASS;
  process.env.SMTP_USER = 'smtp-test';
  process.env.SMTP_PASS = 'smtp-test';
  t.after(() => {
    if (oldUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = oldUser;
    if (oldPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = oldPass;
  });
  const emails = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (mail) => { emails.push(mail); return { messageId: 'test' }; } }));
  const notifications = [];
  t.mock.method(Notification, 'create', async (notification) => { notifications.push(notification); return { ...notification, _id: 'notification' }; });
  t.mock.method(PushSubscription, 'find', async () => []);
  t.mock.method(AnnouncementDispatch, 'findById', async (id) => (
    id === 'pause'
      ? { audience: 'all', title: 'Profit paused', message: 'Market holiday.', kind: 'profit_pause' }
      : { audience: 'all', title: 'Service update', message: 'We have news.' }
  ));
  const deliveries = [
    { _id: 'delivery-1', dispatch: 'dispatch', user: firstUser },
    { _id: 'delivery-2', dispatch: 'pause', user: secondUser },
  ];
  t.mock.method(AnnouncementDelivery, 'findOneAndUpdate', async () => deliveries.shift() || null);
  t.mock.method(AnnouncementDelivery, 'updateMany', async () => ({ modifiedCount: 0 }));
  const updates = [];
  t.mock.method(AnnouncementDelivery, 'updateOne', async (_filter, update) => { updates.push(update); return { modifiedCount: 1 }; });
  t.mock.method(User, 'findOne', ({ _id }) => ({ select: () => ({ lean: async () => (
    String(_id) === String(firstUser)
      ? { _id, name: 'Alice', email: 'alice@example.invalid' }
      : { _id, name: 'Bob', email: 'bob@example.invalid' }
  ) }) }));

  await processAnnouncementDispatches();
  assert.equal(notifications.length, 2);
  assert.equal(notifications[0].type, 'ANNOUNCEMENT');
  assert.equal(notifications[0].message, 'We have news.');
  assert.match(notifications[1].message, /temporarily paused/);
  assert.equal(emails.length, 2);
  assert.match(emails[0].html, /We have news\./);
  assert.equal(emails[0].to, 'alice@example.invalid');
  assert.match(emails[0].html, /Hello Alice,/);
  assert.equal(emails[1].to, 'bob@example.invalid');
  assert.equal(emails[1].subject, 'Profit paused - MonexaFX');
  assert.match(emails[1].html, /Hello Bob,/);
  assert.match(emails[1].html, /Market holiday\./);
  assert.doesNotMatch(emails[1].html, /Hello Alice,/);
  assert.deepEqual(updates[0].$set, { status: 'done', notificationCreated: true, emailAccepted: true });
});

test('worker still creates an in-app notification if legacy account has no email', async (t) => {
  t.mock.method(AnnouncementDispatch, 'findById', async () => ({ audience: 'all', title: 'Update', message: 'A service message.' }));
  let claimed = false;
  t.mock.method(AnnouncementDelivery, 'findOneAndUpdate', async () => {
    if (claimed) return null;
    claimed = true;
    return { _id: 'delivery', dispatch: 'dispatch', user: firstUser };
  });
  t.mock.method(AnnouncementDelivery, 'updateMany', async () => ({ modifiedCount: 0 }));
  const updates = [];
  t.mock.method(AnnouncementDelivery, 'updateOne', async (_filter, update) => { updates.push(update); return { modifiedCount: 1 }; });
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: firstUser, name: 'Alice', email: null }) }) }));
  t.mock.method(Notification, 'create', async (data) => ({ ...data, _id: 'notification' }));
  t.mock.method(PushSubscription, 'find', async () => []);
  await processAnnouncementDispatches();
  assert.deepEqual(updates[0].$set, { status: 'done', notificationCreated: true, emailAccepted: false });
});

test('worker does not email a recipient without an account name', async (t) => {
  t.mock.method(AnnouncementDispatch, 'findById', async () => ({ audience: 'all', title: 'Update', message: 'A service message.' }));
  let claimed = false;
  t.mock.method(AnnouncementDelivery, 'findOneAndUpdate', async () => {
    if (claimed) return null;
    claimed = true;
    return { _id: 'delivery', dispatch: 'dispatch', user: firstUser };
  });
  t.mock.method(AnnouncementDelivery, 'updateMany', async () => ({ modifiedCount: 0 }));
  const updates = [];
  t.mock.method(AnnouncementDelivery, 'updateOne', async (_filter, update) => { updates.push(update); return { modifiedCount: 1 }; });
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: firstUser, name: ' ', email: 'user@example.invalid' }) }) }));
  t.mock.method(Notification, 'create', async (data) => ({ ...data, _id: 'notification' }));
  t.mock.method(PushSubscription, 'find', async () => []);
  await processAnnouncementDispatches();
  assert.deepEqual(updates[0].$set, { status: 'done', notificationCreated: true, emailAccepted: false });
});
