import express from 'express';
import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();
const MAX_LIMIT = 50;
const NOTIFICATION_TYPES = [
  'booking_request',
  'booking_update',
  'message',
  'negotiation',
  'review',
  'email_verified',
  'moderation',
  'report'
];

router.use(protect);

router.get('/', async (req, res) => {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
  }

  try {
    const filter = { user: req.user._id };
    if (req.query.type) {
      if (!NOTIFICATION_TYPES.includes(req.query.type)) {
        return res.status(400).json({ error: 'Invalid notification type filter.' });
      }
      filter.type = req.query.type;
    }
    if (req.query.unread !== undefined) {
      if (!['true', 'false'].includes(req.query.unread)) {
        return res.status(400).json({ error: 'unread must be true or false.' });
      }
      filter.readAt = req.query.unread === 'true' ? null : { $ne: null };
    }
    const skip = (page - 1) * limit;
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ user: req.user._id, readAt: null })
    ]);

    res.json({
      notifications,
      unreadCount,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve notifications', details: err.message });
  }
});

router.get('/unread-count', async (req, res) => {
  try {
    const unreadCount = await Notification.countDocuments({ user: req.user._id, readAt: null });
    res.json({ unreadCount });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve unread notification count', details: err.message });
  }
});

router.patch('/read-all', async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { user: req.user._id, readAt: null },
      { $set: { readAt: new Date() } }
    );
    res.json({ success: true, modifiedCount: result.modifiedCount });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notifications as read', details: err.message });
  }
});

router.patch('/:notificationId/read', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.notificationId)) {
    return res.status(400).json({ error: 'Invalid notification ID format.' });
  }

  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.notificationId, user: req.user._id },
      { $set: { readAt: new Date() } },
      { new: true }
    );
    if (!notification) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    res.json({ success: true, notification });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notification as read', details: err.message });
  }
});

router.delete('/:notificationId', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.notificationId)) {
    return res.status(400).json({ error: 'Invalid notification ID format.' });
  }
  try {
    const notification = await Notification.findOneAndDelete({
      _id: req.params.notificationId,
      user: req.user._id
    });
    if (!notification) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete notification', details: err.message });
  }
});

export default router;
