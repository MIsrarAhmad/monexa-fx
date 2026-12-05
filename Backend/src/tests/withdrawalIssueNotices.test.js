import test from 'node:test';
import RevokedToken from '../models/RevokedToken.js';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import express from 'express';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { WithdrawalIssueNotice, WithdrawalIssueDelivery } from '../models/WithdrawalIssueNotice.js';
import { queueWithdrawalIssueNotice, processWithdrawalIssueNotices } from '../services/withdrawalIssueNotices.js';
import { withdrawalIssueTemplate } from '../utils/emailTemplates.js';
import adminRoutes from '../routes/adminRoutes.js';

const adminId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();
const withdrawalId = new mongoose.Types.ObjectId();
const requestId = 'c63f1cbb-5838-4ed9-b876-417300ec53a5';

const mockQueue = (t, { withdrawal = { user: userId }, users = [{ _id: userId }] } = {}) => {
  const session = { withTransaction: async (fn) => fn(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(WithdrawalIssueNotice, 'findOne', async () => null);
  const userFind = t.mock.method(User, 'find', () => ({ select: () => ({ session: () => ({ lean: async () => users }) }) }));
  const transactionFind = t.mock.method(Transaction, 'findOne', () => ({ session: async () => withdrawal }));
  const noticeCreate = t.mock.method(WithdrawalIssueNotice, 'create', async ([notice]) => [{ ...notice, _id: new mongoose.Types.ObjectId() }]);
  const deliveryCreate = t.mock.method(WithdrawalIssueDelivery, 'insertMany', async () => []);
  return { userFind, transactionFind, noticeCreate, deliveryCreate };
};

test('bulk queues only KYC-approved users in a transaction without changing funds', async (t) => {
  const { userFind, deliveryCreate, noticeCreate } = mockQueue(t);
  const result = await queueWithdrawalIssueNotice({ requestId, adminId });
  assert.deepEqual(userFind.mock.calls[0].arguments[0], { role: 'user', kycStatus: 'APPROVED' });
  assert.equal(result.scope, 'verified');
  assert.equal(result.recipientCount, 1);
  assert.deepEqual(deliveryCreate.mock.calls[0].arguments[0].map((item) => item.user), [userId]);
  assert.equal(noticeCreate.mock.calls[0].arguments[1].session !== undefined, true);
});

test('individual notice targets only the owner of a pending withdrawal', async (t) => {
  const { userFind, transactionFind, deliveryCreate } = mockQueue(t);
  const result = await queueWithdrawalIssueNotice({ requestId, adminId, withdrawalId });
  assert.deepEqual(transactionFind.mock.calls[0].arguments[0], { _id: withdrawalId, type: 'WITHDRAWAL_REQUEST', status: 'PENDING' });
  assert.deepEqual(userFind.mock.calls[0].arguments[0], { _id: userId, role: 'user' });
  assert.deepEqual(deliveryCreate.mock.calls[0].arguments[0].map((item) => item.user), [userId]);
  assert.equal(result.scope, 'withdrawal');
});

test('non-pending withdrawal does not queue a notice', async (t) => {
  const { deliveryCreate } = mockQueue(t, { withdrawal: null });
  await assert.rejects(queueWithdrawalIssueNotice({ requestId, adminId, withdrawalId }), { status: 404 });
  assert.equal(deliveryCreate.mock.callCount(), 0);
});

test('same request is idempotent and cannot be reused for a different scope', async (t) => {
  const existing = { admin: adminId, scope: 'verified', recipientCount: 1 };
  t.mock.method(WithdrawalIssueNotice, 'findOne', async () => existing);
  assert.equal(await queueWithdrawalIssueNotice({ requestId, adminId }), existing);
  await assert.rejects(queueWithdrawalIssueNotice({ requestId, adminId, withdrawalId }), { status: 409 });
});

test('a concurrent duplicate request returns the already-created notice', async (t) => {
  const { noticeCreate } = mockQueue(t);
  const existing = { admin: adminId, scope: 'verified', recipientCount: 1 };
  WithdrawalIssueNotice.findOne.mock.mockImplementationOnce(async () => null);
  WithdrawalIssueNotice.findOne.mock.mockImplementationOnce(async () => existing);
  noticeCreate.mock.mockImplementation(async () => { throw Object.assign(new Error('duplicate key'), { code: 11000 }); });
  assert.equal(await queueWithdrawalIssueNotice({ requestId, adminId }), existing);
});

test('email escapes names and contains the website, image and non-guaranteed estimate', () => {
  const html = withdrawalIssueTemplate('Test <User>', true, 'https://monexafx.com');
  assert.match(html, /Test &lt;User&gt;/);
  assert.doesNotMatch(html, /Test <User>/);
  assert.match(html, /https:\/\/monexafx\.com\/withdrawal-issue-banner\.png/);
  assert.match(html, /href="https:\/\/monexafx\.com\/"/);
  assert.match(html, /2–5 days/);
  assert.match(html, /not a guaranteed/);
  assert.match(html, /your pending withdrawal request/);
});

test('worker records notification success and SMTP failure independently, and skips revoked KYC', async (t) => {
  const oldUser = process.env.SMTP_USER;
  const oldPass = process.env.SMTP_PASS;
  process.env.SMTP_USER = 'test';
  process.env.SMTP_PASS = 'test';
  t.after(() => {
    if (oldUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = oldUser;
    if (oldPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = oldPass;
  });
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async () => { throw new Error('test SMTP failure'); } }));
  t.mock.method(Notification, 'create', async (data) => ({ ...data, _id: 'notification' }));
  t.mock.method(PushSubscription, 'find', async () => []);
  t.mock.method(WithdrawalIssueNotice, 'findById', async () => ({ scope: 'verified' }));
  let claims = 0;
  t.mock.method(WithdrawalIssueDelivery, 'findOneAndUpdate', async () => {
    claims += 1;
    return claims <= 2 ? { _id: `delivery${claims}`, notice: 'notice', user: userId } : null;
  });
  const updates = [];
  t.mock.method(WithdrawalIssueDelivery, 'updateMany', async () => ({ modifiedCount: 0 }));
  t.mock.method(WithdrawalIssueDelivery, 'updateOne', async (filter, update) => { updates.push({ filter, update }); return { modifiedCount: 1 }; });
  let lookups = 0;
  const userFind = t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => {
    lookups += 1;
    return lookups === 1 ? { _id: userId, name: 'Test User', email: 'test@example.invalid' } : null;
  } }) }));
  await processWithdrawalIssueNotices();
  assert.equal(userFind.mock.calls[0].arguments[0].kycStatus, 'APPROVED');
  assert.deepEqual(updates[0].update.$set, { status: 'done', notificationCreated: true, emailAccepted: false });
  assert.equal(updates[1].update.$set.status, 'skipped');
});

test('worker skips a resolved individual request without sending either channel', async (t) => {
  t.mock.method(WithdrawalIssueNotice, 'findById', async () => ({ scope: 'withdrawal', withdrawal: withdrawalId }));
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: userId, name: 'Test User', email: 'test@example.invalid' }) }) }));
  const exists = t.mock.method(Transaction, 'exists', async () => false);
  let claimed = false;
  t.mock.method(WithdrawalIssueDelivery, 'findOneAndUpdate', async () => {
    if (claimed) return null;
    claimed = true;
    return { _id: 'delivery', notice: 'notice', user: userId };
  });
  t.mock.method(WithdrawalIssueDelivery, 'updateMany', async () => ({ modifiedCount: 0 }));
  const update = t.mock.method(WithdrawalIssueDelivery, 'updateOne', async () => ({ modifiedCount: 1 }));
  const notification = t.mock.method(Notification, 'create', async () => { throw new Error('must not send'); });
  await processWithdrawalIssueNotices();
  assert.deepEqual(exists.mock.calls[0].arguments[0], { _id: withdrawalId, user: userId, type: 'WITHDRAWAL_REQUEST', status: 'PENDING' });
  assert.equal(update.mock.calls[0].arguments[1].$set.status, 'skipped');
  assert.equal(notification.mock.callCount(), 0);
});

test('worker marks interrupted delivery unknown instead of retrying it', async (t) => {
  const stale = t.mock.method(WithdrawalIssueDelivery, 'updateMany', async () => ({ modifiedCount: 0 }));
  let claimed = false;
  t.mock.method(WithdrawalIssueDelivery, 'findOneAndUpdate', async () => {
    if (claimed) return null;
    claimed = true;
    return { _id: 'delivery', notice: 'missing', user: userId };
  });
  t.mock.method(WithdrawalIssueNotice, 'findById', async () => null);
  const update = t.mock.method(WithdrawalIssueDelivery, 'updateOne', async () => ({ modifiedCount: 1 }));
  await processWithdrawalIssueNotices();
  assert.equal(stale.mock.calls[0].arguments[1].$set.status, 'unknown');
  assert.equal(update.mock.calls[0].arguments[1].$set.status, 'unknown');
});

test('notice routes require authenticated admin access', async (t) => {
  t.mock.method(RevokedToken, 'exists', async () => false);
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ role: 'user' }) }));
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/withdrawal-issue-notices`;
  const token = jwt.sign({ id: String(userId) }, process.env.JWT_SECRET);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId }) })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ requestId }) })).status, 403);
  assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${token}` } })).status, 403);
});
