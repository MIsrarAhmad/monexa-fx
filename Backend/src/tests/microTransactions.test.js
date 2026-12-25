import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { convertMicroToMacro } from '../services/planConversion.js';
import { requestMicroWithdrawal } from '../services/microWithdrawal.js';
import { submitMicroDeposit } from '../services/microDeposit.js';
import { processMicroYield } from '../services/microYield.js';
import { resolveMicroWithdrawal } from '../services/microWithdrawalResolution.js';
import { selectInvestmentPlan } from '../controllers/investmentPlanController.js';

const uri = process.env.MONEXA_TEST_MONGO_URI;
const address = 'TQfojQp5kTeUm6dKWtn12SF2ZzToauLSX4';

test('Micro conversions and concurrent withdrawals are atomic and idempotent', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  await mongoose.connect(uri);
  const ids = [];
  t.after(async () => {
    await Notification.deleteMany({ user: { $in: ids } });
    await Transaction.deleteMany({ user: { $in: ids } });
    await Wallet.deleteMany({ user: { $in: ids } });
    await User.deleteMany({ _id: { $in: ids } });
    await mongoose.disconnect();
    if (smtpUser !== undefined) process.env.SMTP_USER = smtpUser;
    if (smtpPass !== undefined) process.env.SMTP_PASS = smtpPass;
  });
  const createAccount = async (balances) => {
    const id = new mongoose.Types.ObjectId();
    ids.push(id);
    await User.create({
      _id: id, name: 'Micro Test', email: `${id}@example.invalid`, password: 'testing123',
      referralCode: String(id), investmentPlan: 'MICRO', role: 'user', kycStatus: 'APPROVED',
      firstDepositAt: new Date(Date.now() - 48 * 3600000), hasUsedGracePeriod: true,
    });
    await Wallet.create({ user: id, ...balances, nextYieldAt: new Date(Date.now() + 3600000) });
    return id;
  };

  const selectionId = new mongoose.Types.ObjectId();
  ids.push(selectionId);
  await User.create({
    _id: selectionId, name: 'Selection Test', email: `${selectionId}@example.invalid`,
    password: 'testing123', referralCode: String(selectionId), investmentPlan: 'PENDING',
  });
  const select = async (plan) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await selectInvestmentPlan({ user: { _id: selectionId }, body: { plan } }, res, (error) => { throw error; });
    return res;
  };
  const selected = await Promise.all([select('MICRO'), select('MACRO')]);
  assert.deepEqual(selected.map((result) => result.statusCode).sort(), [200, 409]);
  assert.ok(['MICRO', 'MACRO'].includes((await User.findById(selectionId).lean()).investmentPlan));

  const converted = await createAccount({ mainBalance: 200, profitBalance: 140, referralBalance: 25, microInvestmentProfitEarned: 140 });
  const result = await convertMicroToMacro(converted);
  assert.equal(result.alreadyConverted, false);
  let wallet = await Wallet.findOne({ user: converted }).lean();
  assert.equal(wallet.mainBalance, 300);
  assert.equal(wallet.profitBalance, 40);
  assert.equal(wallet.referralBalance, 25);
  assert.equal(wallet.unwithdrawnProfitCounter, 40);
  assert.equal((await User.findById(converted).lean()).investmentPlan, 'MACRO');
  assert.equal((await convertMicroToMacro(converted)).alreadyConverted, true);
  assert.equal(await Transaction.countDocuments({ user: converted, type: 'PLAN_CONVERSION' }), 1);
  assert.equal(await Notification.countDocuments({ user: converted, type: 'PLAN_CONVERSION' }), 1);

  const rollback = await createAccount({ mainBalance: 200, profitBalance: 140 });
  const originalNotificationSave = Notification.prototype.save;
  Notification.prototype.save = async function (...args) {
    if (this.type === 'PLAN_CONVERSION' && String(this.user) === String(rollback)) {
      throw new Error('Simulated notification failure');
    }
    return originalNotificationSave.apply(this, args);
  };
  try {
    await assert.rejects(convertMicroToMacro(rollback), /Simulated notification failure/);
  } finally {
    Notification.prototype.save = originalNotificationSave;
  }
  wallet = await Wallet.findOne({ user: rollback }).lean();
  assert.equal(wallet.mainBalance, 200);
  assert.equal(wallet.profitBalance, 140);
  assert.equal((await User.findById(rollback).lean()).investmentPlan, 'MICRO');
  assert.equal(await Transaction.countDocuments({ user: rollback, type: 'PLAN_CONVERSION' }), 0);

  const insufficient = await createAccount({ mainBalance: 200, profitBalance: 99.99 });
  await assert.rejects(convertMicroToMacro(insufficient), /At least \$300/);
  assert.equal((await User.findById(insufficient).lean()).investmentPlan, 'MICRO');
  assert.equal(await Transaction.countDocuments({ user: insufficient, type: 'PLAN_CONVERSION' }), 0);

  const earning = await createAccount({ mainBalance: 100, profitBalance: 29, referralBalance: 50, microInvestmentProfitEarned: 29 });
  await Wallet.updateOne({ user: earning }, { $set: { nextYieldAt: new Date(Date.now() - 3600000) } });
  const yields = await Promise.all([processMicroYield(earning), processMicroYield(earning)]);
  assert.equal(yields.reduce((sum, amount) => sum + amount, 0), 1);
  wallet = await Wallet.findOne({ user: earning }).lean();
  assert.equal(wallet.profitBalance, 30);
  assert.equal(wallet.microInvestmentProfitEarned, 30);
  assert.equal(wallet.referralBalance, 50);
  assert.equal(await Transaction.countDocuments({ user: earning, type: 'DAILY_YIELD' }), 1);

  const depositor = await createAccount({ mainBalance: 100, profitBalance: 200, microInvestmentProfitEarned: 200 });
  const deposits = await Promise.allSettled([
    submitMicroDeposit({ userId: depositor, amount: 100, txHash: 'micro-test-hash-1', paymentProofUrl: 'test-proof' }),
    submitMicroDeposit({ userId: depositor, amount: 100, txHash: 'micro-test-hash-2', paymentProofUrl: 'test-proof' }),
  ]);
  assert.equal(deposits.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  assert.equal(await Transaction.countDocuments({ user: depositor, type: 'DEPOSIT', status: 'PENDING' }), 1);
  await assert.rejects(convertMicroToMacro(depositor), /pending deposits/);

  const minimumUser = await createAccount({ mainBalance: 100, profitBalance: 30, microInvestmentProfitEarned: 30 });
  const minimumRequest = await requestMicroWithdrawal({ userId: minimumUser, amount: 10, receiverAddress: address });
  assert.equal(minimumRequest.transaction.amount, 10);
  assert.equal(minimumRequest.netAmount, 8);

  const withdrawalUser = await createAccount({ mainBalance: 100, profitBalance: 30, microInvestmentProfitEarned: 30 });
  const attempts = await Promise.allSettled([
    requestMicroWithdrawal({ userId: withdrawalUser, amount: 100, receiverAddress: address }),
    requestMicroWithdrawal({ userId: withdrawalUser, amount: 100, receiverAddress: address }),
  ]);
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  assert.equal(await Transaction.countDocuments({ user: withdrawalUser, type: 'WITHDRAWAL_REQUEST', status: 'PENDING' }), 1);
  wallet = await Wallet.findOne({ user: withdrawalUser }).lean();
  assert.equal(wallet.mainBalance + wallet.profitBalance + wallet.referralBalance, 30);
  await assert.rejects(convertMicroToMacro(withdrawalUser), /pending withdrawals/);
  const pendingWithdrawal = await Transaction.findOne({ user: withdrawalUser, type: 'WITHDRAWAL_REQUEST', status: 'PENDING' });
  const resolutions = await Promise.allSettled([
    resolveMicroWithdrawal({ transactionId: pendingWithdrawal._id, action: 'REJECT' }),
    resolveMicroWithdrawal({ transactionId: pendingWithdrawal._id, action: 'REJECT' }),
  ]);
  assert.equal(resolutions.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  wallet = await Wallet.findOne({ user: withdrawalUser }).lean();
  assert.equal(wallet.mainBalance, 100);
  assert.equal(wallet.profitBalance, 30);
  assert.equal(wallet.microInvestmentProfitEarned, 30);
  assert.equal(wallet.yieldPaused, false);

  const concurrent = await createAccount({ mainBalance: 200, profitBalance: 150, microInvestmentProfitEarned: 150 });
  const race = await Promise.allSettled([
    convertMicroToMacro(concurrent),
    requestMicroWithdrawal({ userId: concurrent, amount: 50, receiverAddress: address }),
  ]);
  assert.equal(race.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  const currentUser = await User.findById(concurrent).lean();
  wallet = await Wallet.findOne({ user: concurrent }).lean();
  const pending = await Transaction.findOne({ user: concurrent, type: 'WITHDRAWAL_REQUEST', status: 'PENDING' }).lean();
  assert.equal(wallet.mainBalance + wallet.profitBalance + wallet.referralBalance + (pending?.amount || 0), 350);
  assert.equal(currentUser.investmentPlan === 'MACRO', !pending);
});
