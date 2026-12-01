import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { deductInvestment } from '../services/investmentDeduction.js';
import { deductUserInvestment } from '../controllers/adminController.js';
import { adminOnly } from '../middleware/authMiddleware.js';

const id = () => new mongoose.Types.ObjectId();
const query = (value) => ({ session: async () => value });
const setup = (t, balance = 500) => {
  const session = { withTransaction: async (work) => work(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(PushSubscription, 'find', async () => []);
  t.mock.method(Transaction, 'findById', () => query(null));
  t.mock.method(User, 'findOne', () => query({}));
  const wallet = { mainBalance: balance, profitBalance: 75, referralBalance: 25, nextYieldAt: new Date(), save: async () => {} };
  t.mock.method(Wallet, 'findOne', () => query(wallet));
  const saveTransaction = t.mock.method(Transaction.prototype, 'save', async function () { return this; });
  const saveNotification = t.mock.method(Notification.prototype, 'save', async function () { return this; });
  return { wallet, saveTransaction, saveNotification };
};
const input = () => ({ userId: id(), adminId: id(), requestId: id(), amount: '201.00', reason: 'Correcting investment balance' });

test('deduction records admin, balances and notification and pauses profit below threshold', async (t) => {
  const { wallet, saveTransaction, saveNotification } = setup(t);
  const request = input();
  const result = await deductInvestment(request);
  assert.equal(wallet.mainBalance, 299);
  assert.equal(wallet.profitBalance, 75);
  assert.equal(wallet.referralBalance, 25);
  assert.equal(wallet.yieldPaused, true);
  assert.equal(wallet.nextYieldAt, null);
  assert.equal(result.transaction.deductionBalanceBefore, 500);
  assert.equal(result.transaction.deductionBalanceAfter, 299);
  assert.equal(String(result.transaction.deductionBy), String(request.adminId));
  assert.equal(result.transaction.deductionReason, request.reason);
  assert.equal(saveTransaction.mock.callCount(), 1);
  assert.equal(saveNotification.mock.callCount(), 1);
});

test('deduction preserves profit schedule at the $300 threshold', async (t) => {
  const { wallet } = setup(t);
  const schedule = wallet.nextYieldAt;
  await deductInvestment({ ...input(), amount: '200' });
  assert.equal(wallet.mainBalance, 300);
  assert.equal(wallet.nextYieldAt, schedule);
  assert.notEqual(wallet.yieldPaused, true);
});

test('decimal subtraction avoids cent-sized floating point leftovers without rounding fractional deposits', async (t) => {
  const { wallet } = setup(t, 500);
  await deductInvestment({ ...input(), amount: '499.99' });
  assert.equal(wallet.mainBalance, 0.01);
  wallet.mainBalance = 300.001;
  await deductInvestment({ ...input(), amount: '0.01' });
  assert.ok(Math.abs(wallet.mainBalance - 299.991) < 1e-10);
});

test('invalid inputs and insufficient funds cannot write a deduction', async (t) => {
  const { wallet, saveTransaction } = setup(t);
  for (const amount of ['0', '-1', '1.001', 'Infinity', '', '9007199254740992']) {
    await assert.rejects(deductInvestment({ ...input(), amount }), (error) => error.status === 400);
  }
  await assert.rejects(deductInvestment({ ...input(), reason: 'short' }), (error) => error.status === 400);
  await assert.rejects(deductInvestment({ ...input(), amount: '501' }), (error) => error.status === 400);
  assert.equal(wallet.mainBalance, 500);
  assert.equal(saveTransaction.mock.callCount(), 0);
});

test('matching retry returns existing record; changed details are rejected', async (t) => {
  setup(t);
  const request = input();
  const existing = new Transaction({
    _id: request.requestId, user: request.userId, type: 'ADMIN_INVESTMENT_DEDUCTION',
    amount: 201, deductionBy: request.adminId, deductionReason: request.reason,
  });
  Transaction.findById.mock.mockImplementation(() => query(existing));
  const result = await deductInvestment(request);
  assert.equal(result.alreadyProcessed, true);
  await assert.rejects(deductInvestment({ ...request, amount: '202' }), (error) => error.status === 409);
});

test('non-admin users are denied and invalid requests are rejected', async () => {
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  adminOnly({ user: { role: 'user' } }, res, () => assert.fail('non-admin passed'));
  assert.equal(res.statusCode, 403);
  await deductUserInvestment({ params: { userId: 'invalid' }, user: { _id: id() }, body: {} }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
});

const uri = process.env.MONEXA_TEST_MONGO_URI;
test('replica set atomically handles concurrency, idempotency, rollback and stale wallets', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const userId = id();
  const adminId = id();
  t.after(async () => {
    await Notification.deleteMany({ user: userId });
    await Transaction.deleteMany({ user: userId });
    await Wallet.deleteMany({ user: userId });
    await User.deleteMany({ _id: userId });
    await mongoose.disconnect();
  });
  await User.create({ _id: userId, name: 'Test User', email: `${userId}@example.invalid`, password: 'testing123', referralCode: String(userId) });
  await Wallet.create({ user: userId, mainBalance: 500, profitBalance: 50, referralBalance: 20, nextYieldAt: new Date() });
  const stale = await Wallet.findOne({ user: userId });
  const request = { userId, adminId, requestId: id(), amount: '150', reason: 'Test investment correction' };
  const results = await Promise.all([deductInvestment(request), deductInvestment(request)]);
  assert.equal(results.filter((result) => !result.alreadyProcessed).length, 1);
  let wallet = await Wallet.findOne({ user: userId });
  assert.deepEqual([wallet.mainBalance, wallet.profitBalance, wallet.referralBalance], [350, 50, 20]);
  assert.equal(await Transaction.countDocuments({ user: userId, type: 'ADMIN_INVESTMENT_DEDUCTION' }), 1);
  assert.equal(await Notification.countDocuments({ user: userId, type: 'INVESTMENT_DEDUCTION' }), 1);
  stale.mainBalance = 490;
  await assert.rejects(stale.save(), mongoose.Error.VersionError);
  const competing = await Promise.allSettled([
    deductInvestment({ ...request, requestId: id(), amount: '250' }),
    deductInvestment({ ...request, requestId: id(), amount: '250' }),
  ]);
  assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
  wallet = await Wallet.findOne({ user: userId });
  assert.equal(wallet.mainBalance, 100);
  assert.equal(wallet.yieldPaused, true);
  assert.equal(wallet.nextYieldAt, null);
  const originalSave = Notification.prototype.save;
  const stub = t.mock.method(Notification.prototype, 'save', function (...args) {
    if (this.type === 'INVESTMENT_DEDUCTION') throw new Error('injected notification failure');
    return originalSave.apply(this, args);
  });
  await assert.rejects(deductInvestment({ ...request, requestId: id(), amount: '10' }), /injected notification failure/);
  stub.mock.restore();
  assert.equal((await Wallet.findOne({ user: userId })).mainBalance, 100);
  assert.equal(await Transaction.countDocuments({ user: userId, type: 'ADMIN_INVESTMENT_DEDUCTION' }), 2);
});
