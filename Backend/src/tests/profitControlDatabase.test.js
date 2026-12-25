import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Referral from '../models/Referral.js';
import Transaction from '../models/Transaction.js';
import Notification from '../models/Notification.js';
import { AnnouncementDelivery, AnnouncementDispatch } from '../models/AnnouncementDispatch.js';
import { ProfitControl, ProfitControlEvent } from '../models/ProfitControl.js';
import { setProfitControl } from '../services/profitControl.js';
import { processInvestmentYield } from '../services/microYield.js';
import { processPassiveReferral } from '../services/passiveReferral.js';
import { processPendingDirectReferrals } from '../services/yieldService.js';
import { getAdminUserOverview } from '../controllers/adminController.js';

const uri = process.env.MONEXA_TEST_MONGO_URI;
const day = 24 * 60 * 60 * 1000;

test('profit controls stop credits atomically and resume without backpay', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const ids = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());
  const [admin, macro, micro, downstream, direct] = ids;
  const requestIds = [];
  t.after(async () => {
    const dispatches = await AnnouncementDispatch.find({ admin }).select('_id').lean();
    await AnnouncementDelivery.deleteMany({ dispatch: { $in: dispatches.map((item) => item._id) } });
    await AnnouncementDispatch.deleteMany({ admin });
    await ProfitControlEvent.deleteMany({ admin });
    await Referral.deleteMany({ referrer: { $in: ids } });
    await Notification.deleteMany({ user: { $in: ids } });
    await Transaction.deleteMany({ user: { $in: ids } });
    await Wallet.deleteMany({ user: { $in: ids } });
    await User.deleteMany({ _id: { $in: ids } });
    await ProfitControl.deleteOne({ _id: 'global' });
    await mongoose.disconnect();
  });
  await User.create(ids.slice(0, 4).map((_id, index) => ({
    _id, name: `Profit Test ${index}`, email: `${_id}@example.invalid`, password: 'testing123',
    referralCode: String(_id), role: index === 0 ? 'admin' : 'user',
    investmentPlan: index === 2 ? 'MICRO' : 'MACRO',
    firstDepositAt: new Date(Date.now() - 3 * day), hasUsedGracePeriod: true,
  })));
  await Wallet.create(ids.slice(1, 4).map((user) => ({
    user, mainBalance: String(user) === String(micro) ? 100 : 300,
    nextYieldAt: new Date(Date.now() - day),
  })));
  await Wallet.updateOne({ user: macro }, { $set: { profitBalance: 99, referralBalance: 10000 } });
  const referral = await Referral.create({
    referrer: macro, referredUser: downstream, hasTriggeredInitialBonus: true,
    isPassiveEligible: true, lastPassivePayoutAt: new Date(Date.now() - 2 * day),
  });
  const action = async (options) => {
    const requestId = randomUUID();
    requestIds.push(requestId);
    return setProfitControl({ requestId, adminId: admin, ...options });
  };
  const message = 'Market conditions have changed. '.repeat(30);
  const subject = 'Market holiday update';
  const pause = await action({ paused: true, subject, message });
  const repeat = await setProfitControl({ requestId: requestIds[0], adminId: admin, paused: true, subject, message });
  assert.equal(String(repeat._id), String(pause._id));
  await assert.rejects(
    setProfitControl({ requestId: requestIds[0], adminId: admin, paused: true, subject, message: 'Different message' }),
    /another action/
  );
  const invalidRequestId = randomUUID();
  await assert.rejects(
    setProfitControl({ requestId: invalidRequestId, adminId: admin, userId: new mongoose.Types.ObjectId(), paused: true }),
    /User not found/
  );
  assert.equal(await ProfitControlEvent.countDocuments({ requestId: invalidRequestId }), 0);
  assert.equal((await ProfitControl.findById('global')).paused, true);
  assert.equal((await AnnouncementDispatch.findById(pause.dispatch)).message, message);
  assert.equal((await AnnouncementDispatch.findById(pause.dispatch)).title, subject);
  assert.equal(await AnnouncementDelivery.countDocuments({ dispatch: pause.dispatch }), 3);
  await User.create({
    _id: direct, name: 'New referral', email: `${direct}@example.invalid`, password: 'testing123',
    referralCode: String(direct), role: 'user', investmentPlan: 'MACRO',
    firstDepositAt: new Date(Date.now() - 3 * day), hasUsedGracePeriod: true,
  });
  await Wallet.create({ user: direct, mainBalance: 300, nextYieldAt: new Date(Date.now() - day) });
  await Referral.create({ referrer: macro, referredUser: direct, hasTriggeredInitialBonus: false });
  assert.equal(await processInvestmentYield(macro), 0);
  assert.equal(await processInvestmentYield(micro), 0);
  assert.equal(await processPassiveReferral(referral._id), false);
  const res = {
    status() { return this; },
    json(body) { this.body = body; return this; },
  };
  await getAdminUserOverview({ query: { search: String(macro) } }, res, (error) => { throw error; });
  assert.equal(res.body.data.users[0].monthlyProfit.status, 'SCHEDULE_UNAVAILABLE');
  await processPendingDirectReferrals();
  assert.equal(await Transaction.countDocuments({ user: macro, type: 'REFERRAL_DIRECT_BONUS' }), 1);
  assert.equal((await Wallet.findOne({ user: macro })).referralBalance, 10050);

  await action({ userId: macro, paused: true });
  await action({ paused: false });
  const afterDay = new Date(Date.now() + day + 1000);
  assert.equal(await processInvestmentYield(macro, afterDay), 0);
  assert.equal(await processPassiveReferral(referral._id, afterDay), false);
  assert.equal(await processInvestmentYield(micro), 0);
  assert.equal(await processInvestmentYield(micro, afterDay), 1);
  assert.equal(await processInvestmentYield(micro, afterDay), 0);

  await action({ userId: macro, paused: false });
  assert.equal(await processInvestmentYield(macro), 0);
  assert.equal(await processPassiveReferral(referral._id), false);
  const yields = await Promise.all([processInvestmentYield(macro, afterDay), processInvestmentYield(macro, afterDay)]);
  assert.equal(yields.reduce((sum, amount) => sum + amount, 0), 3);
  const passive = await Promise.all([processPassiveReferral(referral._id, afterDay), processPassiveReferral(referral._id, afterDay)]);
  assert.equal(passive.filter(Boolean).length, 1);
  assert.equal(await Transaction.countDocuments({ user: macro, type: 'DAILY_YIELD' }), 1);
  assert.equal(await Transaction.countDocuments({ user: macro, type: 'REFERRAL_DAILY_PASSIVE' }), 1);
  const wallet = await Wallet.findOne({ user: macro });
  assert.equal(wallet.profitBalance, 102);
  assert.equal(wallet.referralBalance, 10050.2);
  assert.ok(wallet.nextYieldAt.getTime() >= afterDay.getTime() + day);
  assert.equal(await processInvestmentYield(macro, afterDay), 0);

  const future = new Date(afterDay.getTime() + 2 * day);
  await Wallet.updateOne({ user: downstream }, { $set: { nextYieldAt: future } });
  assert.equal(await processInvestmentYield(downstream, afterDay), 0);
  assert.equal((await Wallet.findOne({ user: downstream })).nextYieldAt.getTime(), future.getTime());
  await Wallet.updateOne({ user: direct }, { $set: { mainBalance: 299.99, yieldPaused: true, nextYieldAt: null } });
  assert.equal(await processInvestmentYield(direct, afterDay), 0);
  assert.equal((await Wallet.findOne({ user: direct })).nextYieldAt, null);
  const secondDay = new Date(afterDay.getTime() + day + 1000);
  assert.equal(await processInvestmentYield(macro, secondDay), 4);
  await Wallet.updateOne({ user: macro }, { $set: { profitBalance: 99, nextYieldAt: afterDay } });
  assert.equal(await processInvestmentYield(macro, secondDay), 3);
  assert.equal((await Wallet.findOne({ user: macro })).profitBalance, 102);
  await Wallet.updateOne({ user: macro }, { $set: { nextYieldAt: secondDay } });
  const [, racedYield] = await Promise.all([
    action({ paused: true, message: 'Concurrent stop test' }),
    processInvestmentYield(macro, secondDay),
  ]);
  assert.ok([0, 4].includes(racedYield));
  assert.equal(await processInvestmentYield(macro, new Date(secondDay.getTime() + day)), 0);
});
