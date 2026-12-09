import mongoose from 'mongoose';
import { AnnouncementDispatch } from '../models/AnnouncementDispatch.js';
import { getAnnouncementDispatchStatus, queueAnnouncement } from '../services/announcementDispatches.js';

const isRequestId = (value) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export const createAnnouncement = async (req, res, next) => {
  try {
    const { requestId } = req.body;
    const audience = req.body.audience;
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    if (!isRequestId(requestId)) {
      return res.status(400).json({ success: false, error: 'A valid request ID is required.' });
    }
    if (!['all', 'kyc_approved'].includes(audience)) {
      return res.status(400).json({ success: false, error: 'Choose all registered users or KYC-approved users.' });
    }
    if (title.length < 3 || title.length > 100 || message.length < 5 || message.length > 300) {
      return res.status(400).json({
        success: false,
        error: 'Announcement title must be 3–100 characters and message must be 5–300 characters.',
      });
    }
    const dispatch = await queueAnnouncement({
      requestId, adminId: req.user._id, audience, title, message,
    });
    return res.status(202).json({
      success: true,
      message: `Announcement queued for ${dispatch.recipientCount} users.`,
      data: { id: dispatch._id, ...(await getAnnouncementDispatchStatus(dispatch)) },
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, error: error.message });
    next(error);
  }
};

export const getAnnouncementDispatch = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, error: 'Invalid announcement ID.' });
    }
    const dispatch = await AnnouncementDispatch.findById(req.params.id);
    if (!dispatch) return res.status(404).json({ success: false, error: 'Announcement not found.' });
    return res.json({
      success: true,
      data: { id: dispatch._id, ...(await getAnnouncementDispatchStatus(dispatch)) },
    });
  } catch (error) {
    next(error);
  }
};

export const listAnnouncementDispatches = async (req, res, next) => {
  try {
    const dispatches = await AnnouncementDispatch.find()
      .sort({ createdAt: -1 }).limit(10).lean();
    const data = await Promise.all(dispatches.map(async (dispatch) => ({
      id: dispatch._id,
      title: dispatch.title,
      audience: dispatch.audience,
      createdAt: dispatch.createdAt,
      ...(await getAnnouncementDispatchStatus(dispatch)),
    })));
    return res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
