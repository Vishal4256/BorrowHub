import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import Booking from './models/Booking.js';
import Message from './models/Message.js';
import Negotiation from './models/Negotiation.js';
import User from './models/User.js';
import { getJwtSecret } from './middleware/auth.js';
import { persistMessage } from './utils/messageService.js';
import { emitUserEvent, setSocketServer, userRoom } from './utils/realtime.js';

function acknowledge(callback, response) {
  if (typeof callback === 'function') callback(response);
}

function conversationRoom(firstUserId, secondUserId, bookingId) {
  const participants = [String(firstUserId), String(secondUserId)].sort();
  return `conversation:${participants.join(':')}:${bookingId || 'general'}`;
}

function socketFailure(socket, callback, message = 'Session expired. Please sign in again.') {
  acknowledge(callback, { success: false, error: message });
  socket.emit('session:revoked', { reason: 'session_revoked' });
  socket.disconnect(true);
}

export function attachSocketServer(httpServer, corsOptions) {
  const io = new Server(httpServer, { cors: corsOptions });
  const onlineCounts = new Map();
  setSocketServer(io);

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Unauthorized'));

      const decoded = jwt.verify(token, getJwtSecret());
      const user = await User.findById(decoded.id).select('_id role isSuspended trustTier isEmailVerified +tokenVersion');
      if (
        !user ||
        user.isSuspended === true ||
        user.trustTier === 'Suspended' ||
        user.isEmailVerified !== true ||
        (decoded.tokenVersion || 0) !== (user.tokenVersion || 0)
      ) {
        return next(new Error('Unauthorized'));
      }

      socket.data.userId = String(user._id);
      socket.data.token = token;
      socket.data.tokenExpiresAt = decoded.exp;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  async function authorizeSocket(socket, callback) {
    try {
      const decoded = jwt.verify(socket.data.token, getJwtSecret());
      if (String(decoded.id) !== socket.data.userId) {
        socketFailure(socket, callback);
        return null;
      }
      const user = await User.findById(socket.data.userId).select('_id role isSuspended trustTier isEmailVerified +tokenVersion');
      if (
        !user ||
        user.isSuspended === true ||
        user.trustTier === 'Suspended' ||
        user.isEmailVerified !== true ||
        (decoded.tokenVersion || 0) !== (user.tokenVersion || 0)
      ) {
        socketFailure(socket, callback, 'Session revoked. Please sign in again.');
        return null;
      }
      return user;
    } catch {
      socketFailure(socket, callback);
      return null;
    }
  }

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    const currentCount = onlineCounts.get(userId) || 0;
    onlineCounts.set(userId, currentCount + 1);
    socket.join(userRoom(userId));
    if (currentCount === 0) io.emit('presence:update', { userId, online: true });

    const expiryDelay = Math.max(0, socket.data.tokenExpiresAt * 1000 - Date.now());
    socket.data.expiryTimer = setTimeout(() => {
      socketFailure(socket, null);
    }, expiryDelay);

    socket.on('presence:sync', async (callback) => {
      if (!await authorizeSocket(socket, callback)) return;
      acknowledge(callback, {
        success: true,
        onlineUserIds: [...onlineCounts.keys()]
      });
    });

    socket.on('conversation:join', async (data = {}, callback) => {
      if (!await authorizeSocket(socket, callback)) return;
      const { recipientId, bookingId } = data && typeof data === 'object' ? data : {};
      if (!recipientId || !mongoose.Types.ObjectId.isValid(recipientId)) {
        return acknowledge(callback, { success: false, error: 'A valid recipient is required.' });
      }
      if (String(recipientId) === userId) {
        return acknowledge(callback, { success: false, error: 'A different recipient is required.' });
      }
      if (bookingId && !mongoose.Types.ObjectId.isValid(bookingId)) {
        return acknowledge(callback, { success: false, error: 'Invalid booking ID.' });
      }

      try {
        const recipient = await User.findById(recipientId).select('_id isSuspended');
        if (!recipient || recipient.isSuspended === true) {
          return acknowledge(callback, { success: false, error: 'Recipient user does not exist.' });
        }

        if (bookingId) {
          const booking = await Booking.exists({
            _id: bookingId,
            $or: [
              { borrower: userId, lender: recipientId },
              { borrower: recipientId, lender: userId }
            ]
          });
          if (!booking) {
            return acknowledge(callback, { success: false, error: 'Booking conversation not found.' });
          }
        }

        if (socket.data.conversationRoom) {
          socket.to(socket.data.conversationRoom).emit('typing:update', { userId, isTyping: false });
          await socket.leave(socket.data.conversationRoom);
        }
        const room = conversationRoom(userId, recipientId, bookingId);
        await socket.join(room);
        socket.data.conversationRoom = room;
        socket.data.conversation = {
          recipientId: String(recipientId),
          bookingId: bookingId ? String(bookingId) : null
        };
        acknowledge(callback, { success: true });
      } catch {
        acknowledge(callback, { success: false, error: 'Could not join this conversation.' });
      }
    });

    socket.on('conversation:leave', async (callback) => {
      if (socket.data.conversationRoom) {
        socket.to(socket.data.conversationRoom).emit('typing:update', { userId, isTyping: false });
        await socket.leave(socket.data.conversationRoom);
      }
      socket.data.conversationRoom = null;
      socket.data.conversation = null;
      acknowledge(callback, { success: true });
    });

    socket.on('negotiation:join', async (data = {}, callback) => {
      if (!await authorizeSocket(socket, callback)) return;
      const { negotiationId } = data && typeof data === 'object' ? data : {};
      if (!negotiationId || !mongoose.Types.ObjectId.isValid(negotiationId)) {
        return acknowledge(callback, { success: false, error: 'A valid negotiationId is required.' });
      }
      try {
        const neg = await Negotiation.findById(negotiationId).select('borrower lender').lean();
        if (!neg || (String(neg.borrower) !== userId && String(neg.lender) !== userId)) {
          return acknowledge(callback, { success: false, error: 'Forbidden: Not a participant in this negotiation.' });
        }
        await socket.join(`negotiation:${String(neg._id)}`);
        acknowledge(callback, { success: true, negotiationId: String(neg._id) });
      } catch {
        acknowledge(callback, { success: false, error: 'Could not join negotiation room.' });
      }
    });

    socket.on('negotiation:leave', async (data = {}, callback) => {
      const { negotiationId } = data && typeof data === 'object' ? data : {};
      if (negotiationId && mongoose.Types.ObjectId.isValid(negotiationId)) {
        await socket.leave(`negotiation:${String(negotiationId)}`);
      }
      acknowledge(callback, { success: true });
    });

    socket.on('typing:set', async (data = {}) => {
      if (!await authorizeSocket(socket)) return;
      const conversation = socket.data.conversation;
      if (!conversation || String(data.recipientId) !== conversation.recipientId) return;
      io.to(socket.data.conversationRoom).emit('typing:update', {
        userId,
        isTyping: data.isTyping === true
      });
    });

    socket.on('message:read', async (dataOrCallback, maybeCallback) => {
      const hasPayload = typeof dataOrCallback !== 'function';
      const data = hasPayload && dataOrCallback && typeof dataOrCallback === 'object' ? dataOrCallback : {};
      const callback = typeof dataOrCallback === 'function' ? dataOrCallback : maybeCallback;

      if (!await authorizeSocket(socket, callback)) return;
      const conversation = socket.data.conversation;
      const targetSenderId = data.recipientId || conversation?.recipientId;
      const targetBookingId = data.bookingId !== undefined ? (data.bookingId || null) : (conversation?.bookingId || null);

      if (!targetSenderId || !mongoose.Types.ObjectId.isValid(targetSenderId) || String(targetSenderId) === userId) {
        return acknowledge(callback, { success: false, error: 'Join a valid conversation first.' });
      }
      if (targetBookingId && !mongoose.Types.ObjectId.isValid(targetBookingId)) {
        return acknowledge(callback, { success: false, error: 'Invalid booking ID.' });
      }

      try {
        const readAt = new Date();
        const result = await Message.updateMany(
          {
            sender: targetSenderId,
            recipient: userId,
            readAt: null,
            ...(targetBookingId ? { booking: targetBookingId } : {})
          },
          { $set: { readAt } }
        );
        const suspendedIds = (await User.find({ isSuspended: true }).select('_id').lean()).map((u) => u._id);
        const unreadCount = await Message.countDocuments({
          recipient: userId,
          readAt: null,
          ...(suspendedIds.length ? { sender: { $nin: suspendedIds } } : {})
        });
        const receipt = {
          readerId: userId,
          senderId: String(targetSenderId),
          bookingId: targetBookingId ? String(targetBookingId) : null,
          readAt,
          modifiedCount: result.modifiedCount,
          unreadCount
        };
        if (result.modifiedCount > 0) {
          emitUserEvent(targetSenderId, 'message:read', receipt);
          emitUserEvent(userId, 'message:read', receipt);
        }
        acknowledge(callback, { success: true, readAt, modifiedCount: result.modifiedCount, unreadCount });
      } catch {
        acknowledge(callback, { success: false, error: 'Could not mark messages as read.' });
      }
    });

    socket.on('message:send', async (data = {}, callback) => {
      if (!await authorizeSocket(socket, callback)) return;
      data = data && typeof data === 'object' ? data : {};
      const conversation = socket.data.conversation;
      if (!conversation || String(data.recipientId) !== conversation.recipientId) {
        return acknowledge(callback, { success: false, error: 'Join the conversation before sending a message.' });
      }
      if ((data.bookingId ? String(data.bookingId) : null) !== conversation.bookingId) {
        return acknowledge(callback, { success: false, error: 'Message does not match the active conversation.' });
      }

      try {
        const message = await persistMessage({
          senderId: userId,
          recipientId: conversation.recipientId,
          text: data.text,
          bookingId: conversation.bookingId,
          clientMessageId: data.clientMessageId
        });
        acknowledge(callback, { success: true, message });
      } catch (err) {
        acknowledge(callback, {
          success: false,
          error: err.statusCode ? err.message : 'Failed to send message.'
        });
      }
    });

    socket.on('disconnect', () => {
      clearTimeout(socket.data.expiryTimer);
      if (socket.data.conversationRoom) {
        socket.to(socket.data.conversationRoom).emit('typing:update', { userId, isTyping: false });
      }
      const remaining = Math.max(0, (onlineCounts.get(userId) || 1) - 1);
      if (remaining === 0) {
        onlineCounts.delete(userId);
        io.emit('presence:update', { userId, online: false });
      } else {
        onlineCounts.set(userId, remaining);
      }
    });
  });

  return io;
}
