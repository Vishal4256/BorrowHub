import express from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Equipment from '../models/Equipment.js';
import Message from '../models/Message.js';
import Report from '../models/Report.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import { protect } from '../middleware/auth.js';
import { notifyAdminsOfReport } from '../utils/notifications.js';

const router = express.Router();
const REPORT_TARGET_MODELS = {
  user: User,
  equipment: Equipment,
  booking: Booking,
  message: Message,
  review: Review
};

router.post('/', protect, async (req, res) => {
  const { targetType, targetId, reason, description } = req.body || {};
  if (!Object.prototype.hasOwnProperty.call(REPORT_TARGET_MODELS, targetType) ||
    !mongoose.Types.ObjectId.isValid(targetId)) {
    return res.status(400).json({ error: 'A valid report target is required.' });
  }
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 120) {
    return res.status(400).json({ error: 'A reason of at most 120 characters is required.' });
  }
  if (typeof description !== 'string' || !description.trim() || description.trim().length > 2000) {
    return res.status(400).json({ error: 'A description of at most 2000 characters is required.' });
  }
  if (targetType === 'user' && String(targetId) === String(req.user._id)) {
    return res.status(400).json({ error: 'You cannot report your own account.' });
  }

  try {
    const target = await REPORT_TARGET_MODELS[targetType].findById(targetId);
    if (!target) return res.status(404).json({ error: 'The report target could not be found.' });

    if (targetType === 'booking' &&
      String(target.borrower) !== String(req.user._id) &&
      String(target.lender) !== String(req.user._id)) {
      return res.status(403).json({ error: 'You must be a booking participant to report this booking.' });
    }
    if (targetType === 'message' &&
      String(target.sender) !== String(req.user._id) &&
      String(target.recipient) !== String(req.user._id)) {
      return res.status(403).json({ error: 'You must be a message participant to report this message.' });
    }

    const report = await Report.create({
      reporter: req.user._id,
      targetType,
      targetId,
      reason: reason.trim(),
      description: description.trim()
    });
    await notifyAdminsOfReport(report);
    res.status(201).json({ success: true, report });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit report', details: err.message });
  }
});

router.get('/mine', protect, async (req, res) => {
  try {
    const reports = await Report.find({ reporter: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ reports });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve your reports', details: err.message });
  }
});

export default router;
