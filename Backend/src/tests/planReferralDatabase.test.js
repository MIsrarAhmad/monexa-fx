import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Referral from '../models/Referral.js';
import Notification from '../models/Notification.js';
import { processPendingDirectReferrals } from '../services/yieldService.js';

const uri = process.env.MONEXA_TEST_MONGO_URI;
test('referral matrix pays once under concurrent workers and excludes sub-$300 referrals', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const ids = [];
  t.after(async () => {
    await Notification.deleteMany({ user: { $in: ids } });
    await Referral.deleteMany({ referredUser: { $in: ids } });
    await Transaction.deleteMany({ user: { $in: ids } });
    await Wallet.deleteMany({ user: { $in: ids } });
    await User.deleteMany({ _id: { $in: ids } });
    await mongoose.disconnect();
  });
  const old = new Date(Date.now() - 48 * 3600000);
  const pairs = [];
  for (const [referrerPlan, referredPlan, principal, expected] of [
    ['MICRO', 'MICRO', 300, 25], ['MICRO', 'MACRO', 300, 25],
    ['MACRO', 'MICRO', 300, 25], ['MACRO', 'MACRO', 300, 50],
    ['MACRO', 'MICRO', 299.99, 0],
  ]) {
    const referrer = new mongoose.Types.ObjectId();
    const referred = new mongoose.Types.ObjectId();
    ids.push(referrer, referred);
    await User.create([referrer, referred].map((id, index) => ({
      _id: id, name: 'Referral Test', email: `${id}@example.invalid`, password: 'testing123',
      referralCode: String(id), investmentPlan: index ? referredPlan : referrerPlan,
      firstDepositAt: old, referralQualifiedAt: old,
    })));
    await Wallet.create([{ user: referrer }, { user: referred, mainBalance: principal }]);
    await Referral.create({ referrer, referredUser: referred });
    pairs.push({ referrer, referred, referrerPlan, expected });
  }
  await Promise.all([processPendingDirectReferrals(), processPendingDirectReferrals()]);
  for (const pair of pairs) {
    const wallet = await Wallet.findOne({ user: pair.referrer }).lean();
    const referral = await Referral.findOne({ referredUser: pair.referred }).lean();
    assert.equal(wallet.referralBalance, pair.expected);
    assert.equal(wallet.unwithdrawnProfitCounter, pair.referrerPlan === 'MACRO' ? pair.expected : 0);
    assert.equal(referral.hasTriggeredInitialBonus, pair.expected > 0);
    assert.equal(await Transaction.countDocuments({ user: pair.referrer, type: 'REFERRAL_DIRECT_BONUS' }), pair.expected ? 1 : 0);
    if (pair.expected) assert.equal(referral.isPassiveEligible, pair.referrerPlan === 'MACRO');
  }
});
