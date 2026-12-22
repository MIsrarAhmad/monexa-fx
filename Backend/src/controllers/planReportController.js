import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';

export const getPlanReport = async (req, res, next) => {
  try {
    const plan = req.query.plan || 'ALL';
    const page = Number(req.query.page || 1);
    if (!['ALL', 'MICRO', 'MACRO', 'PENDING', 'UNKNOWN'].includes(plan)
      || !Number.isSafeInteger(page) || page < 1 || page > 1000000) {
      return res.status(400).json({ success: false, error: 'Invalid plan report filter or page.' });
    }

    const pageSize = 25;
    const [report] = await User.aggregate([
      { $match: { role: 'user' } },
      { $set: {
        plan: {
          $switch: {
            branches: [
              { case: { $eq: [{ $ifNull: ['$investmentPlan', 'MACRO'] }, 'MACRO'] }, then: 'MACRO' },
              { case: { $eq: ['$investmentPlan', 'MICRO'] }, then: 'MICRO' },
              { case: { $eq: ['$investmentPlan', 'PENDING'] }, then: 'PENDING' },
            ],
            default: 'UNKNOWN',
          },
        },
      } },
      { $lookup: {
        from: Wallet.collection.name, localField: '_id', foreignField: 'user', as: 'wallet',
      } },
      { $set: { wallet: { $arrayElemAt: ['$wallet', 0] } } },
      { $lookup: {
        from: Transaction.collection.name,
        let: { userId: '$_id' },
        pipeline: [
          { $match: {
            type: 'DEPOSIT', status: 'COMPLETED', $expr: { $eq: ['$user', '$$userId'] },
          } },
          { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
        ],
        as: 'deposits',
      } },
      { $set: {
        deposits: { $arrayElemAt: ['$deposits', 0] },
        walletValid: { $and: [
          { $isNumber: '$wallet.mainBalance' }, { $gte: ['$wallet.mainBalance', 0] },
          { $lte: ['$wallet.mainBalance', Number.MAX_VALUE] },
        ] },
      } },
      { $set: {
        investment: { $cond: ['$walletValid', '$wallet.mainBalance', null] },
        completedDeposits: { $ifNull: ['$deposits.count', 0] },
        completedDepositAmount: { $ifNull: ['$deposits.amount', 0] },
      } },
      { $facet: {
        totals: [{ $group: {
          _id: '$plan',
          members: { $sum: 1 },
          investors: { $sum: { $cond: [{ $gt: ['$investment', 0] }, 1, 0] } },
          investment: { $sum: '$investment' },
          unavailableWallets: { $sum: { $cond: ['$walletValid', 0, 1] } },
          completedDeposits: { $sum: '$completedDeposits' },
          completedDepositAmount: { $sum: '$completedDepositAmount' },
        } }],
        count: [
          ...(plan === 'ALL' ? [] : [{ $match: { plan } }]),
          { $count: 'total' },
        ],
        members: [
          ...(plan === 'ALL' ? [] : [{ $match: { plan } }]),
          { $sort: { createdAt: -1, _id: -1 } },
          { $skip: (page - 1) * pageSize },
          { $limit: pageSize },
          { $project: {
            name: 1, email: 1, createdAt: 1, plan: 1, investment: 1,
            completedDeposits: 1, completedDepositAmount: 1,
          } },
        ],
      } },
    ]);

    const defaults = () => ({
      members: 0, investors: 0, investment: 0, unavailableWallets: 0,
      completedDeposits: 0, completedDepositAmount: 0,
    });
    const totals = Object.fromEntries(['MICRO', 'MACRO', 'PENDING', 'UNKNOWN'].map((key) => [key, defaults()]));
    for (const { _id, ...values } of report.totals) totals[_id] = values;
    const total = report.count[0]?.total || 0;
    return res.status(200).json({
      success: true,
      data: { totals, members: report.members, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } },
    });
  } catch (error) {
    next(error);
  }
};
