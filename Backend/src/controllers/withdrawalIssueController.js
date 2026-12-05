import mongoose from 'mongoose';
import { WithdrawalIssueNotice } from '../models/WithdrawalIssueNotice.js';
import { getWithdrawalIssueNoticeStatus, queueWithdrawalIssueNotice } from '../services/withdrawalIssueNotices.js';

export const createWithdrawalIssueNotice = async (req, res, next) => {
  try {
    const { requestId, withdrawalId } = req.body;
    if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return res.status(400).json({ success: false, error: 'A valid request ID is required.' });
    }
    if (withdrawalId !== undefined && (typeof withdrawalId !== 'string' || !mongoose.isValidObjectId(withdrawalId))) {
      return res.status(400).json({ success: false, error: 'A valid withdrawal request ID is required.' });
    }
    const notice = await queueWithdrawalIssueNotice({ requestId, adminId: req.user._id, withdrawalId });
    return res.status(202).json({ success: true, data: { id: notice._id, ...(await getWithdrawalIssueNoticeStatus(notice)) } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    next(error);
  }
};

export const getWithdrawalIssueNotice = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, error: 'Invalid notice ID.' });
    const notice = await WithdrawalIssueNotice.findById(req.params.id);
    if (!notice) return res.status(404).json({ success: false, error: 'Notice not found.' });
    return res.json({ success: true, data: { id: notice._id, ...(await getWithdrawalIssueNoticeStatus(notice)) } });
  } catch (error) {
    next(error);
  }
};

export const listWithdrawalIssueNotices = async (req, res, next) => {
  try {
    const notices = await WithdrawalIssueNotice.find().sort({ createdAt: -1 }).limit(10).lean();
    const data = await Promise.all(notices.map(async (notice) => ({
      id: notice._id, scope: notice.scope, withdrawal: notice.withdrawal,
      createdAt: notice.createdAt, ...(await getWithdrawalIssueNoticeStatus(notice)),
    })));
    return res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
