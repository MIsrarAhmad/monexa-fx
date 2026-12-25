import mongoose from 'mongoose';
import { ProfitControl } from '../models/ProfitControl.js';
import { DEFAULT_PROFIT_PAUSE_SUBJECT, ensureProfitControl, setProfitControl } from '../services/profitControl.js';

const isRequestId = (value) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export const getProfitControl = async (req, res, next) => {
  try {
    await ensureProfitControl();
    const control = await ProfitControl.findById('global').lean();
    if (!control) throw new Error('Profit control is unavailable.');
    res.json({ success: true, data: { paused: control.paused, resumedAt: control.resumedAt } });
  } catch (error) {
    next(error);
  }
};

export const updateProfitControl = async (req, res, next) => {
  try {
    const { requestId, paused } = req.body;
    const userId = req.params.userId || null;
    const subject = req.body.subject === undefined && !userId && paused
      ? DEFAULT_PROFIT_PAUSE_SUBJECT
      : typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    if (!isRequestId(requestId) || typeof paused !== 'boolean'
      || (userId && !mongoose.isValidObjectId(userId))) {
      return res.status(400).json({ success: false, error: 'Invalid profit-control request.' });
    }
    if (!userId && paused && (message.length < 5 || message.length > 131072)) {
      return res.status(400).json({ success: false, error: 'Enter an email message of 5–131072 characters.' });
    }
    if (!userId && paused && (subject.length < 3 || subject.length > 100 || /[\r\n]/.test(subject))) {
      return res.status(400).json({ success: false, error: 'Enter an email subject of 3–100 characters on one line.' });
    }
    if ((userId || !paused) && (subject || message)) {
      return res.status(400).json({ success: false, error: 'A subject and message are only accepted when pausing all users.' });
    }
    const event = await setProfitControl({ requestId, adminId: req.user._id, userId, paused, subject, message });
    return res.status(200).json({
      success: true, data: { paused: event.paused, dispatchId: event.dispatch, userId: event.user },
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    next(error);
  }
};
