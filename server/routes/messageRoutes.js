import express from 'express';
import mongoose from 'mongoose';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { protect } from '../middleware/auth.js';
import { persistMessage } from '../utils/messageService.js';
import { emitUserEvent } from '../utils/realtime.js';

const router = express.Router();
const MAX_LIMIT = 100;

function validObjectId(value) {
  return mongoose.Types.ObjectId.isValid(value);
}

function paginationFromQuery(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return null;
  }
  return { page, limit, skip: (page - 1) * limit };
}

async function getSuspendedUserIds() {
  const suspended = await User.find({ isSuspended: true }).select('_id').lean();
  return suspended.map((user) => user._id);
}

async function countUnreadForUser(userId) {
  const suspendedIds = await getSuspendedUserIds();
  return Message.countDocuments({
    recipient: userId,
    readAt: null,
    ...(suspendedIds.length ? { sender: { $nin: suspendedIds } } : {})
  });
}

router.get('/unread-count', protect, async (req, res) => {
  try {
    const unreadCount = await countUnreadForUser(req.user._id);
    res.json({ unreadCount });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve unread message count', details: err.message });
  }
});

router.get('/conversations', protect, async (req, res) => {
  const pagination = paginationFromQuery(req.query);
  if (!pagination) {
    return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
  }

  try {
    const conversations = await Message.aggregate([
      { $match: { $or: [{ sender: req.user._id }, { recipient: req.user._id }] } },
      {
        $addFields: {
          peer: {
            $cond: [{ $eq: ['$sender', req.user._id] }, '$recipient', '$sender']
          }
        }
      },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $group: {
          _id: '$peer',
          lastMessageId: { $first: '$_id' },
          lastMessageAt: { $first: '$createdAt' },
          unreadCount: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$recipient', req.user._id] }, { $eq: ['$readAt', null] }] },
                1,
                0
              ]
            }
          }
        }
      },
      { $sort: { lastMessageAt: -1, _id: 1 } },
      { $skip: pagination.skip },
      { $limit: pagination.limit }
    ]);

    const messageIds = conversations.map((conversation) => conversation.lastMessageId);
    const peerIds = conversations.map((conversation) => conversation._id);
    const [lastMessages, users] = await Promise.all([
      Message.find({ _id: { $in: messageIds } })
        .populate('sender', 'name avatar role')
        .populate('recipient', 'name avatar role'),
      User.find({ _id: { $in: peerIds }, isSuspended: { $ne: true } })
        .select('name avatar role location trustTier')
        .lean()
    ]);
    const messagesById = new Map(lastMessages.map((message) => [String(message._id), message]));
    const usersById = new Map(users.map((user) => [String(user._id), user]));
    const visibleConversations = conversations.flatMap((conversation) => {
      const peer = usersById.get(String(conversation._id));
      const lastMessage = messagesById.get(String(conversation.lastMessageId));
      if (!peer || !lastMessage) return [];
      return [{
        user: peer,
        bookingId: null,
        lastMessage,
        unreadCount: conversation.unreadCount,
        updatedAt: conversation.lastMessageAt
      }];
    });

    res.json({
      conversations: visibleConversations,
      pagination: { page: pagination.page, limit: pagination.limit }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve conversations', details: err.message });
  }
});

router.get('/', protect, async (req, res) => {
  try {
    const { withUser, bookingId, after, before, beforeId } = req.query;
    if (withUser && !validObjectId(withUser)) {
      return res.status(400).json({ error: 'Invalid withUser ID.' });
    }
    if (bookingId && !validObjectId(bookingId)) {
      return res.status(400).json({ error: 'Invalid bookingId.' });
    }
    if (after && Number.isNaN(Date.parse(after))) {
      return res.status(400).json({ error: 'Invalid after cursor.' });
    }
    if (before && Number.isNaN(Date.parse(before))) {
      return res.status(400).json({ error: 'Invalid before cursor.' });
    }
    if (beforeId && !validObjectId(beforeId)) {
      return res.status(400).json({ error: 'Invalid beforeId cursor.' });
    }
    const pagination = paginationFromQuery(req.query);
    if (!pagination) {
      return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
    }

    const baseParticipantFilter = withUser
      ? {
          $or: [
            { sender: req.user._id, recipient: withUser },
            { sender: withUser, recipient: req.user._id }
          ]
        }
      : { $or: [{ sender: req.user._id }, { recipient: req.user._id }] };

    const conditions = [baseParticipantFilter];
    if (bookingId) conditions.push({ booking: bookingId });
    if (after) {
      conditions.push({ createdAt: { $gt: new Date(after) } });
    }
    if (before) {
      const beforeDate = new Date(before);
      if (beforeId) {
        const cursorId = new mongoose.Types.ObjectId(beforeId);
        conditions.push({
          $or: [
            { createdAt: { $lt: beforeDate } },
            { createdAt: beforeDate, _id: { $lt: cursorId } }
          ]
        });
      } else {
        conditions.push({ createdAt: { $lt: beforeDate } });
      }
    }

    const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };

    const [messages, total] = await Promise.all([
      Message.find(filter)
        .populate('sender', 'name avatar role')
        .populate('recipient', 'name avatar role')
        .populate('offer', 'roundNumber proposedByRole dispatchMode dailyPrice rentalDays rentalTotal securityDeposit deliveryFee pickupMethod approvalStatus expiresAt')
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Message.countDocuments(filter)
    ]);
    res.setHeader('X-Total-Count', total);
    res.setHeader('X-Page', pagination.page);
    res.setHeader('X-Total-Pages', Math.ceil(total / pagination.limit) || 1);
    res.json(messages.reverse());
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve messages', details: err.message });
  }
});

router.patch('/read', protect, async (req, res) => {
  const { recipientId, bookingId } = req.body || {};
  if (!recipientId || !validObjectId(recipientId) || String(recipientId) === String(req.user._id)) {
    return res.status(400).json({ error: 'A valid conversation participant is required.' });
  }
  if (bookingId && !validObjectId(bookingId)) {
    return res.status(400).json({ error: 'Invalid bookingId.' });
  }
  try {
    const participantExists = await User.exists({ _id: recipientId });
    if (!participantExists) {
      return res.status(404).json({ error: 'Conversation participant not found.' });
    }

    const readAt = new Date();
    const result = await Message.updateMany(
      {
        sender: recipientId,
        recipient: req.user._id,
        readAt: null,
        ...(bookingId ? { booking: bookingId } : {})
      },
      { $set: { readAt } }
    );
    const unreadCount = await countUnreadForUser(req.user._id);
    const receipt = {
      readerId: String(req.user._id),
      senderId: String(recipientId),
      bookingId: bookingId ? String(bookingId) : null,
      readAt,
      modifiedCount: result.modifiedCount,
      unreadCount
    };
    if (result.modifiedCount > 0) {
      emitUserEvent(recipientId, 'message:read', receipt);
      emitUserEvent(req.user._id, 'message:read', receipt);
    }
    res.json({ success: true, readAt, modifiedCount: result.modifiedCount, unreadCount });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark messages as read', details: err.message });
  }
});

router.post('/', protect, async (req, res) => {
  try {
    const message = await persistMessage({
      senderId: req.user._id,
      recipientId: req.body?.recipientId,
      text: req.body?.text,
      bookingId: req.body?.bookingId,
      clientMessageId: req.body?.clientMessageId
    });
    res.status(201).json(message);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to send message',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

export default router;
