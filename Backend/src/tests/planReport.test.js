import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import { getPlanReport } from '../controllers/planReportController.js';
import { getAdminUserOverview, getAdminUserFinancialLedger } from '../controllers/adminController.js';

const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const invoke = async (query = {}) => {
  const res = response();
  await getPlanReport({ query }, res, (error) => { throw error; });
  return res;
};

test('plan report returns totals and paginated members without exposing user records', async (t) => {
  const aggregate = t.mock.method(User, 'aggregate', async () => [{
    totals: [{ _id: 'MACRO', members: 1, investors: 1, investment: 300, unavailableWallets: 0, completedDeposits: 1, completedDepositAmount: 400 }],
    count: [{ total: 26 }],
    members: [{ name: 'Jane', email: 'jane@example.invalid', plan: 'MACRO', investment: 300 }],
  }]);
  const res = await invoke({ plan: 'MACRO', page: '2' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.totals.MACRO.investment, 300);
  assert.equal(res.body.data.totals.MICRO.members, 0);
  assert.deepEqual(res.body.data.pagination, { page: 2, pageSize: 25, total: 26, pages: 2 });
  const facet = aggregate.mock.calls[0].arguments[0].find((stage) => stage.$facet).$facet;
  assert.deepEqual(facet.members[0], { $match: { plan: 'MACRO' } });
  assert.deepEqual(facet.members.slice(2, 4), [{ $skip: 25 }, { $limit: 25 }]);
  assert.equal(facet.members.at(-1).$project.email, 1);
  assert.equal(facet.members.at(-1).$project.password, undefined);
});

test('plan report rejects invalid filters before database access', async (t) => {
  t.mock.method(User, 'aggregate', () => { throw new Error('unexpected database query'); });
  for (const query of [{ plan: 'other' }, { page: '-1' }, { page: '1.5' }, { page: 'Infinity' }]) {
    assert.equal((await invoke(query)).statusCode, 400);
  }
});

const uri = process.env.MONEXA_TEST_MONGO_URI;
test('plan report groups legacy, Micro and unselected users with completed deposits only', { skip: !uri }, async (t) => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/monexa_admin_test');
  await mongoose.connect(uri);
  const ids = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  t.after(async () => {
    await Transaction.deleteMany({ user: { $in: ids } });
    await Wallet.deleteMany({ user: { $in: ids } });
    await User.deleteMany({ _id: { $in: ids } });
    await mongoose.disconnect();
  });
  await User.create(ids.map((id, index) => ({
    _id: id, name: `Plan Test ${index}`, email: `${id}@example.invalid`, password: 'testing123',
    referralCode: String(id), kycStatus: 'APPROVED', emailVerified: true, hasUsedGracePeriod: true,
    ...(index === 0 ? {} : { investmentPlan: index === 1 ? 'MICRO' : 'PENDING' }),
  })));
  await Wallet.create([{ user: ids[0], mainBalance: 300 }, {
    user: ids[1], mainBalance: 150, profitBalance: 30, microInvestmentProfitEarned: 30,
    nextYieldAt: new Date(Date.now() + 3600000),
  }]);
  await Transaction.create([
    { user: ids[0], type: 'DEPOSIT', status: 'COMPLETED', amount: 350 },
    { user: ids[1], type: 'DEPOSIT', status: 'COMPLETED', amount: 150 },
    { user: ids[1], type: 'DEPOSIT', status: 'PENDING', amount: 50 },
  ]);
  const data = (await invoke()).body.data;
  const ourMembers = data.members.filter((member) => ids.some((id) => id.equals(member._id)));
  assert.equal(ourMembers.length, 3);
  assert.equal(ourMembers.find((member) => ids[0].equals(member._id)).plan, 'MACRO');
  assert.equal(ourMembers.find((member) => ids[1].equals(member._id)).completedDepositAmount, 150);
  assert.equal(ourMembers.find((member) => ids[2].equals(member._id)).investment, null);
  const overviewResponse = response();
  await getAdminUserOverview({ query: { search: `${ids[1]}@example.invalid` } }, overviewResponse, (error) => { throw error; });
  const micro = overviewResponse.body.data.users[0];
  assert.equal(micro.investmentPlan, 'MICRO');
  assert.equal(micro.status, 'ACTIVE_QUALIFIED');
  assert.equal(micro.minimumInvestment, 100);
  assert.equal(micro.withdrawalEligibility, 'ELIGIBLE');
  assert.equal(micro.requestableGross, 180);
  const ledgerResponse = response();
  await getAdminUserFinancialLedger({ params: { userId: String(ids[1]) }, query: {} }, ledgerResponse, (error) => { throw error; });
  assert.equal(ledgerResponse.body.data.user.investmentPlan, 'MICRO');
  assert.equal(ledgerResponse.body.data.summary.profitTimer.threshold, 100);
  assert.equal(ledgerResponse.body.data.referrals.forecast.eligibleCount, 0);
});
