import Wallet from '../models/Wallet.js';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import { MINIMUM_WITHDRAWAL_AMOUNT, WITHDRAWAL_FEE_PERCENTAGE } from '../config/constants.js';
import { getMinimumDepositForBalance } from '../utils/depositRules.js';
import { expireWithdrawalGracePeriod, getWithdrawalEligibility } from '../utils/withdrawalRules.js';
import { getEffectivePlan, getPlanMinimumInvestment, getPlanWithdrawalTarget } from '../utils/investmentPlanRules.js';

// @desc    Get live user wallet details & audit stats
// @route   GET /api/wallet/me
// @access  Private
export const getMyWallet = async (req, res, next) => {
  try {
    const wallet = await Wallet.findOne({ user: req.user._id });
    if (!wallet) {
      return res.status(404).json({ success: false, error: 'Wallet not found' });
    }

    res.status(200).json({
      success: true,
      data: wallet,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get full list of user transactions with filtering
// @route   GET /api/wallet/transactions
// @access  Private
export const getTransactions = async (req, res, next) => {
  try {
    const { type } = req.query;
    const filter = { user: req.user._id };

    if (type && type !== 'ALL') {
      filter.type = type;
    }

    const transactions = await Transaction.find(filter).sort('-createdAt');

    res.status(200).json({
      success: true,
      count: transactions.length,
      data: transactions,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Return minimum deposit and current yield threshold status
// @route   GET /api/wallet/topup-info
// @access  Private
export const getTopUpInfo = async (req, res, next) => {
  try {
    const [wallet, user] = await Promise.all([
      Wallet.findOne({ user: req.user._id }), User.findById(req.user._id),
    ]);
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
    if (!wallet) return res.status(404).json({ success: false, error: 'Wallet not found.' });
    const plan = getEffectivePlan(user);
    if (plan === 'PENDING') return res.status(409).json({ success: false, error: 'Select an investment plan first.' });
    const currentBalance = wallet.mainBalance;
    const threshold = getPlanMinimumInvestment(plan);
    const hasPendingDeposit = plan === 'MICRO' && Boolean(await Transaction.exists({
      user: req.user._id, type: 'DEPOSIT', status: 'PENDING',
    }));

    res.status(200).json({
      success: true,
      data: {
        investmentPlan: plan,
        currentMainBalance: currentBalance,
        minimumRequiredThreshold: threshold,
        minRequiredDeposit: getMinimumDepositForBalance(currentBalance, plan),
        maxInitialDeposit: plan === 'MICRO' && !user.firstDepositAt ? Math.max(0, 200 - currentBalance) : null,
        hasPendingDeposit,
        isThresholdMet: currentBalance >= threshold,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get withdrawal eligibility status, grace period state, and fee breakdown
// @route   GET /api/wallet/withdraw-info
// @access  Private
export const getWithdrawalInfo = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const wallet = await Wallet.findOne({ user: req.user._id });

    if (!wallet) {
      return res.status(404).json({ success: false, error: 'Wallet not found' });
    }
    if (!user) return res.status(404).json({ success: false, error: 'User not found.' });
    const plan = getEffectivePlan(user);

    const [priorWithdrawalCount, unlockedCount] = await Promise.all([
      Transaction.countDocuments({ user: req.user._id, type: 'WITHDRAWAL_REQUEST', status: { $in: ['PENDING', 'COMPLETED'] } }),
      Transaction.countDocuments({ user: req.user._id, type: 'WITHDRAWAL_REQUEST', status: 'COMPLETED', profitUnlockQualified: true }),
    ]);
    await expireWithdrawalGracePeriod(user);
    const eligibility = getWithdrawalEligibility({ user, wallet, priorWithdrawalCount, permanentlyUnlocked: unlockedCount > 0 });

    res.status(200).json({
      success: true,
      data: {
        mainBalance: wallet.mainBalance,
        profitBalance: wallet.profitBalance,
        investmentPlan: plan,
        minimumInvestment: plan === 'PENDING' ? null : getPlanMinimumInvestment(plan),
        unwithdrawnProfitCounter: plan === 'MICRO' ? wallet.microInvestmentProfitEarned : wallet.unwithdrawnProfitCounter,
        referralBalance: wallet.referralBalance,
        trc20Address: wallet.trc20Address,
        withdrawalRules: {
          minimumWithdrawalAmount: MINIMUM_WITHDRAWAL_AMOUNT,
          hasUsedGracePeriod: user.hasUsedGracePeriod || priorWithdrawalCount > 0,
          profitLockTarget: plan === 'PENDING' ? null : getPlanWithdrawalTarget(plan),
          ...eligibility,
          platformFeePercentage: WITHDRAWAL_FEE_PERCENTAGE * 100,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};