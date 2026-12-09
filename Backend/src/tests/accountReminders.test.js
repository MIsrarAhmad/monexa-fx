import test from 'node:test';
import RevokedToken from '../models/RevokedToken.js';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import mongoose from 'mongoose';
import express from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import Wallet from '../models/Wallet.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { processAccountReminders } from '../services/accountReminders.js';
import { notifyAdminsOfRegistration, notifyAdminsOfVerification } from '../services/notificationService.js';
import { getVerifiedKycs } from '../controllers/kycController.js';
import { depositReminderTemplate, kycReminderTemplate } from '../utils/emailTemplates.js';
import kycRoutes from '../routes/kycRoutes.js';

test('registration notifies each administrator without including private registration details', async (t) => {
  t.mock.method(User, 'find', () => ({ select: async () => [{ _id: 'admin1' }, { _id: 'admin2' }] }));
  const notifications = [];
  t.mock.method(Notification, 'create', async (data) => { notifications.push(data); return { ...data, _id: 'notification' }; });
  t.mock.method(PushSubscription, 'find', async () => []);
  await notifyAdminsOfRegistration({ _id: 'user1', name: 'New User', email: 'new@example.invalid' });
  assert.deepEqual(notifications.map((entry) => entry.user), ['admin1', 'admin2']);
  assert.ok(notifications.every((entry) => entry.type === 'NEW_REGISTRATION' && entry.message.includes('new@example.invalid')));
  assert.ok(notifications.every((entry) => entry.url === '/admin'));
});

test('email and KYC verification notify admins with the affected user identity', async (t) => {
  t.mock.method(User, 'find', () => ({ select: async () => [{ _id: 'admin1' }, { _id: 'admin2' }] }));
  const notifications = [];
  t.mock.method(Notification, 'create', async (data) => { notifications.push(data); return { ...data, _id: 'notification' }; });
  t.mock.method(PushSubscription, 'find', async () => []);
  const verifiedUser = { _id: 'user1', name: 'Verified User', email: 'verified@example.invalid' };
  await notifyAdminsOfVerification(verifiedUser, 'email');
  await notifyAdminsOfVerification(verifiedUser, 'kyc');
  assert.deepEqual(notifications.map(({ type }) => type), ['EMAIL_VERIFIED', 'EMAIL_VERIFIED', 'KYC_VERIFIED', 'KYC_VERIFIED']);
  assert.ok(notifications.every((item) => item.message.includes('Verified User') && item.message.includes(verifiedUser.email)));
  assert.ok(notifications.every((item) => item.url === '/admin'));
});

test('reminders claim once per 24 hours and use the correct pending messages', async (t) => {
  const oldUser = process.env.SMTP_USER;
  const oldPass = process.env.SMTP_PASS;
  process.env.SMTP_USER = 'test';
  process.env.SMTP_PASS = 'test';
  t.after(() => {
    if (oldUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = oldUser;
    if (oldPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = oldPass;
  });
  const sent = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (message) => { sent.push(message); return { messageId: 'test' }; } }));
  const state = {};
  const user = { _id: 'user1', name: 'Test <User>', email: 'user@example.invalid', kycStatus: 'PENDING' };
  t.mock.method(User, 'find', (filter) => ({
    select: () => ({ sort: () => ({ limit: () => ({ lean: async () => {
      const field = filter.kycStatus ? 'lastKycReminderAt' : 'lastDepositReminderAt';
      const cutoff = filter.createdAt.$lte;
      return !state[field] || state[field] <= cutoff ? [{ _id: 'user1' }] : [];
    } }) }) }),
  }));
  t.mock.method(User, 'findOneAndUpdate', (filter, update) => ({
    select: async () => {
      const field = Object.keys(update.$set)[0];
      if (state[field] && state[field] > filter.createdAt.$lte) return null;
      state[field] = update.$set[field];
      return user;
    },
  }));
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => user }) }));
  t.mock.method(Transaction, 'exists', async (filter) => filter.status === 'PENDING');
  t.mock.method(Wallet, 'exists', async () => false);
  const first = new Date('2026-01-03T00:00:00Z');
  await processAccountReminders(first);
  assert.equal(sent.length, 2);
  assert.match(sent[0].html, /awaiting review/);
  assert.match(sent[0].html, /Test &lt;User&gt;/);
  assert.match(sent[1].html, /no need to submit the same transfer again/);
  await processAccountReminders(new Date(first.getTime() + 23 * 60 * 60 * 1000));
  assert.equal(sent.length, 2);
  await processAccountReminders(new Date(first.getTime() + 24 * 60 * 60 * 1000));
  assert.equal(sent.length, 4);
});

test('completed deposits and approved KYC do not receive reminders', async (t) => {
  const filters = [];
  t.mock.method(User, 'find', (filter) => {
    filters.push(filter);
    return { select: () => ({ sort: () => ({ limit: () => ({ lean: async () => filter.kycStatus ? [] : [{ _id: 'user1' }] }) }) }) };
  });
  t.mock.method(User, 'findOneAndUpdate', () => ({ select: async () => ({ _id: 'user1' }) }));
  t.mock.method(Wallet, 'exists', async () => false);
  const exists = t.mock.method(Transaction, 'exists', async () => true);
  await processAccountReminders(new Date('2026-01-03'));
  assert.deepEqual(filters[0].kycStatus, { $ne: 'APPROVED' });
  assert.deepEqual(filters[0].emailVerified, { $ne: false });
  assert.deepEqual(exists.mock.calls[0].arguments[0].status.$in, ['COMPLETED', 'APPROVED']);
});

test('reminder templates distinguish rejected KYC and untouched deposits', () => {
  assert.match(kycReminderTemplate('User', 'REJECTED', 'https://example.invalid/verification'), /requested corrections/);
  assert.match(depositReminderTemplate('User', false, 'https://example.invalid/dashboard-home'), /not yet made a completed deposit/);
});

test('verified KYC endpoint paginates approved users only', async (t) => {
  const find = t.mock.method(User, 'find', () => ({ select: () => ({ sort: () => ({ skip: (offset) => {
    assert.equal(offset, 25);
    return { limit: (size) => { assert.equal(size, 25); return { lean: async () => [{ name: 'Approved', country: 'invalid' }] }; } };
  } }) }) }));
  t.mock.method(User, 'countDocuments', async () => 26);
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await getVerifiedKycs({ query: { page: '2' } }, res, (error) => { throw error; });
  assert.deepEqual(find.mock.calls[0].arguments[0], { role: 'user', kycStatus: 'APPROVED' });
  assert.deepEqual(res.body.data.pagination, { page: 2, pageSize: 25, total: 26, pages: 2 });
  assert.equal(res.body.data.users[0].name, 'Approved');
  assert.equal(res.body.data.users[0].country, null);
});

test('verified KYC records require an authenticated administrator', async (t) => {
  t.mock.method(RevokedToken, 'exists', async () => false);
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  let role = 'user';
  t.mock.method(User, 'findById', () => ({ select: async () => ({ role }) }));
  t.mock.method(User, 'find', () => ({ select: () => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [] }) }) }) }) }));
  t.mock.method(User, 'countDocuments', async () => 0);
  const app = express();
  app.use('/api/kyc', kycRoutes);
  const server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/api/kyc/admin/verified`;
  const token = jwt.sign({ id: 'user' }, process.env.JWT_SECRET);
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status, 403);
  role = 'admin';
  assert.equal((await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status, 200);
});

const uri = process.env.MONEXA_TEST_MONGO_URI;
test('real database claims reminders across concurrent workers', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const userId = new mongoose.Types.ObjectId();
  const oldUser = process.env.SMTP_USER;
  const oldPass = process.env.SMTP_PASS;
  process.env.SMTP_USER = 'test';
  process.env.SMTP_PASS = 'test';
  t.after(async () => {
    await User.deleteMany({ _id: userId });
    await Transaction.deleteMany({ user: userId });
    await Wallet.deleteMany({ user: userId });
    await mongoose.disconnect();
    if (oldUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = oldUser;
    if (oldPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = oldPass;
  });
  const sent = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (message) => { sent.push(message); return { messageId: 'test' }; } }));
  await User.create({ _id: userId, name: 'Test', email: `${userId}@example.invalid`, password: 'testing123', referralCode: String(userId), emailVerified: true });
  const now = new Date();
  await User.collection.updateOne({ _id: userId }, { $set: { createdAt: new Date(now.getTime() - 2 * 86400000) } });
  await Promise.all([processAccountReminders(now), processAccountReminders(now)]);
  assert.equal(sent.length, 2);
  await processAccountReminders(new Date(now.getTime() + 23 * 3600000));
  assert.equal(sent.length, 2);
  await User.updateOne({ _id: userId }, { $set: { kycStatus: 'APPROVED' } });
  await Transaction.create({ user: userId, type: 'DEPOSIT', amount: 300, status: 'COMPLETED' });
  await processAccountReminders(new Date(now.getTime() + 86400000));
  assert.equal(sent.length, 2);
});
