import mongoose from 'mongoose';
import User from '../models/User.js';
import { convertMicroToMacro, PlanConversionError } from '../services/planConversion.js';

export const selectInvestmentPlan = async (req, res, next) => {
  try {
    const plan = req.body?.plan;
    if (!['MICRO', 'MACRO'].includes(plan)) {
      return res.status(400).json({ success: false, error: 'Select either MICRO or MACRO.' });
    }
    const selected = await User.findOneAndUpdate(
      { _id: req.user._id, role: 'user', investmentPlan: 'PENDING' },
      { $set: { investmentPlan: plan } },
      { returnDocument: 'after', runValidators: true },
    );
    if (selected) return res.status(200).json({ success: true, data: { investmentPlan: selected.investmentPlan } });
    const user = await User.findById(req.user._id);
    if (user?.role === 'user' && user.investmentPlan === plan) {
      return res.status(200).json({ success: true, data: { investmentPlan: plan } });
    }
    return res.status(409).json({ success: false, error: 'A plan has already been selected. Refresh your account.' });
  } catch (error) {
    next(error);
  }
};

export const upgradeInvestmentPlan = async (req, res, next) => {
  try {
    const result = await convertMicroToMacro(req.user._id);
    return res.status(200).json({
      success: true,
      message: result.alreadyConverted ? 'Your account is already Macro.' : 'Your account is now Macro. Email delivery is not guaranteed.',
      data: { investmentPlan: 'MACRO', transaction: result.transaction, alreadyConverted: result.alreadyConverted },
    });
  } catch (error) {
    if (error instanceof PlanConversionError) return res.status(error.status).json({ success: false, error: error.message });
    if (error instanceof mongoose.Error.VersionError) {
      return res.status(409).json({ success: false, error: 'Your wallet changed. Refresh and try again.' });
    }
    next(error);
  }
};
