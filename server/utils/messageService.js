import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { notifyMessageRecipient } from './notifications.js';
import { emitUserEvent } from './realtime.js';

export async function persistMessage({
  senderId,
  recipientId,
  text,
  bookingId,
  clientMessageId,
  negotiationId = null,
  offerId = null,
  messageType = 'human',
  agentIdentity = undefined,
  isSystem = false
}) {
  if (!recipientId || !mongoose.Types.ObjectId.isValid(recipientId)) {
    const error = new Error('A valid recipientId is required.');
    error.statusCode = 400;
    throw error;
  }
  if (String(recipientId) === String(senderId)) {
    const error = new Error('Cannot send messages to yourself.');
    error.statusCode = 400;
    throw error;
  }
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) {
    const error = new Error('Message text must be between 1 and 2000 characters.');
    error.statusCode = 400;
    throw error;
  }
  if (bookingId && !mongoose.Types.ObjectId.isValid(bookingId)) {
    const error = new Error('Invalid bookingId.');
    error.statusCode = 400;
    throw error;
  }
  if (negotiationId && !mongoose.Types.ObjectId.isValid(negotiationId)) {
    const error = new Error('Invalid negotiationId.');
    error.statusCode = 400;
    throw error;
  }
  if (offerId && !mongoose.Types.ObjectId.isValid(offerId)) {
    const error = new Error('Invalid offerId.');
    error.statusCode = 400;
    throw error;
  }

  if (clientMessageId !== undefined && (
    typeof clientMessageId !== 'string' ||
    !clientMessageId.trim() ||
    clientMessageId.length > 128
  )) {
    const error = new Error('clientMessageId must be a non-empty string of at most 128 characters.');
    error.statusCode = 400;
    throw error;
  }

  const recipient = await User.findOne({ _id: recipientId, isSuspended: { $ne: true } })
    .select('_id');
  if (!recipient) {
    const error = new Error('Recipient user does not exist.');
    error.statusCode = 404;
    throw error;
  }

  if (bookingId) {
    const bookingExists = await Booking.exists({
      _id: bookingId,
      $or: [
        { borrower: senderId, lender: recipientId },
        { borrower: recipientId, lender: senderId }
      ]
    });
    if (!bookingExists) {
      const error = new Error('Booking conversation not found.');
      error.statusCode = 403;
      throw error;
    }
  }

  let saved;
  if (clientMessageId) {
    saved = await Message.findOne({ sender: senderId, clientMessageId: clientMessageId.trim() });
    if (saved) {
      const samePayload = String(saved.recipient) === String(recipientId) &&
        String(saved.booking || '') === String(bookingId || '') &&
        saved.text === text.trim();
      if (!samePayload) {
        const error = new Error('clientMessageId was already used for a different message.');
        error.statusCode = 409;
        throw error;
      }
      return saved.populate([
        { path: 'sender', select: 'name avatar role' },
        { path: 'recipient', select: 'name avatar role' },
        { path: 'offer', select: 'roundNumber proposedByRole dispatchMode dailyPrice rentalDays rentalTotal securityDeposit deliveryFee pickupMethod approvalStatus expiresAt' }
      ]);
    }
  }

  try {
    saved = await Message.create({
      sender: senderId,
      recipient: recipientId,
      booking: bookingId || null,
      negotiation: negotiationId || null,
      offer: offerId || null,
      messageType,
      ...(agentIdentity ? { agentIdentity } : {}),
      isSystem: Boolean(isSystem),
      text: text.trim(),
      ...(clientMessageId ? { clientMessageId: clientMessageId.trim() } : {})
    });
  } catch (err) {
    if (err.code !== 11000 || !clientMessageId) throw err;
    saved = await Message.findOne({ sender: senderId, clientMessageId: clientMessageId.trim() });
    if (!saved) throw err;
    const samePayload = String(saved.recipient) === String(recipientId) &&
      String(saved.booking || '') === String(bookingId || '') &&
      saved.text === text.trim();
    if (!samePayload) {
      const conflict = new Error('clientMessageId was already used for a different message.');
      conflict.statusCode = 409;
      throw conflict;
    }
    return saved.populate([
      { path: 'sender', select: 'name avatar role' },
      { path: 'recipient', select: 'name avatar role' },
      { path: 'offer', select: 'roundNumber proposedByRole dispatchMode dailyPrice rentalDays rentalTotal securityDeposit deliveryFee pickupMethod approvalStatus expiresAt' }
    ]);
  }

  const message = await Message.findById(saved._id)
    .populate('sender', 'name avatar role')
    .populate('recipient', 'name avatar role')
    .populate('offer', 'roundNumber proposedByRole dispatchMode dailyPrice rentalDays rentalTotal securityDeposit deliveryFee pickupMethod approvalStatus expiresAt');
  emitUserEvent(recipientId, 'message:new', message);
  emitUserEvent(senderId, 'message:new', message);
  if (negotiationId) {
    emitUserEvent(recipientId, 'agent:message', message);
    emitUserEvent(senderId, 'agent:message', message);
  }
  await notifyMessageRecipient(message);
  return message;
}
