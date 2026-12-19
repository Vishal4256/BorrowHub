import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { emitUserEvent } from './realtime.js';

export async function createNotification({
  userId,
  type,
  title,
  message,
  link = '',
  eventId,
  booking,
  relatedEntityType,
  relatedEntityId
}) {
  try {
    const notificationData = {
      user: userId,
      type,
      title,
      message,
      link,
      ...(eventId ? { eventId } : {}),
      ...(booking ? { booking } : {}),
      ...(relatedEntityType ? { relatedEntityType } : {}),
      ...(relatedEntityId ? { relatedEntityId } : {})
    };

    let notification;
    let created = true;
    if (eventId) {
      const result = await Notification.updateOne(
        { eventId },
        { $setOnInsert: notificationData },
        { upsert: true }
      );
      created = Boolean(result.upsertedCount);
      notification = await Notification.findOne({ eventId });
    } else {
      notification = await Notification.create(notificationData);
    }

    if (created && notification) {
      emitUserEvent(userId, 'notification:new', notification);
    }
    return notification;
  } catch (err) {
    console.error(`[BorrowHub Notification Error] ${type}:`, err.message);
    return null;
  }
}

export async function createBookingNotification(booking, userId, type, title, message) {
  return createNotification({
    userId,
    type,
    title,
    message,
    booking: booking._id,
    link: `/booking/${booking._id}`,
    eventId: `booking:${booking._id}:created:${userId}`,
    relatedEntityType: 'booking',
    relatedEntityId: booking._id
  });
}

export async function notifyBookingStatus(booking, actorId, actorRole, status) {
  const recipients = actorRole === 'admin'
    ? [booking.borrower, booking.lender]
    : [String(booking.borrower) === String(actorId) ? booking.lender : booking.borrower];
  const statusMessages = {
    approved: ['Booking approved', `Your request for ${booking.equipmentTitle} was approved.`],
    active: ['Rental picked up', `${booking.borrowerName} picked up ${booking.equipmentTitle}.`],
    completed: ['Rental completed', `The rental for ${booking.equipmentTitle} is complete.`],
    cancelled: ['Booking cancelled', `The booking for ${booking.equipmentTitle} was cancelled.`]
  };
  const [title, message] = statusMessages[status];

  await Promise.all(recipients
    .filter((userId) => String(userId) !== String(actorId))
    .map((userId) => createNotification({
      userId,
      type: 'booking_update',
      title,
      message,
      booking: booking._id,
      link: `/booking/${booking._id}`,
      eventId: `booking:${booking._id}:status:${status}:${userId}`,
      relatedEntityType: 'booking',
      relatedEntityId: booking._id
    })));
}

export async function notifyMessageRecipient(message) {
  const recipientId = message.recipient?._id || message.recipient;
  const messageId = message._id;
  return createNotification({
    userId: recipientId,
    type: 'message',
    title: 'New message',
    message: `${message.sender?.name || 'A member'} sent you a message.`,
    link: '/messages',
    eventId: `message:${messageId}:recipient:${recipientId}`,
    relatedEntityType: 'message',
    relatedEntityId: messageId
  });
}

export async function notifyReviewCreated(review, recipientIds) {
  const uniqueRecipients = [...new Set(recipientIds.map(String))]
    .filter((userId) => userId && userId !== String(review.reviewer));
  await Promise.all(uniqueRecipients.map((userId) => createNotification({
    userId,
    type: 'review',
    title: 'New review received',
    message: `${review.reviewerName} left you a ${review.rating}-star review.`,
    link: review.reviewType === 'equipment'
      ? `/equipment/${review.equipment}`
      : `/profile/${review.reviewedUser}`,
    eventId: `review:${review._id}:recipient:${userId}`,
    relatedEntityType: 'review',
    relatedEntityId: review._id
  })));
}

export async function notifyEmailVerified(userId) {
  return createNotification({
    userId,
    type: 'email_verified',
    title: 'Email verified',
    message: 'Your BorrowHub email address has been verified.',
    link: '/profile',
    eventId: `email-verified:${userId}`,
    relatedEntityType: 'user',
    relatedEntityId: userId
  });
}

export async function notifyModeration(userId, entityType, entityId, action, reason = '') {
  const relatedEntityType = entityType === 'listing'
    ? 'equipment'
    : ['review', 'equipment', 'booking', 'report', 'message'].includes(entityType)
      ? entityType
      : 'user';
  return createNotification({
    userId,
    type: 'moderation',
    title: 'Account or listing update',
    message: `An administrator ${action} your ${entityType}${reason ? `: ${reason}` : '.'}`,
    link: entityType === 'listing' ? `/equipment/${entityId}` : entityType === 'review' ? '/notifications' : '/profile',
    eventId: `moderation:${entityType}:${entityId}:${action}:${Date.now()}`,
    relatedEntityType,
    relatedEntityId: entityId
  });
}

export async function notifyAdminsOfReport(report) {
  try {
    const admins = await User.find({ role: 'admin', isSuspended: { $ne: true } }).select('_id').lean();
    await Promise.all(admins.map((admin) => createNotification({
      userId: admin._id,
      type: 'report',
      title: 'New report submitted',
      message: `A member submitted a ${report.targetType} report.`,
      link: '/admin?section=reports',
      eventId: `report:${report._id}:admin:${admin._id}`,
      relatedEntityType: 'report',
      relatedEntityId: report._id
    })));
  } catch (err) {
    console.error('[BorrowHub Notification Error] report:', err.message);
  }
}

export async function notifyReportStatus(report) {
  const statusLabels = {
    in_review: 'is under review',
    resolved: 'has been resolved',
    dismissed: 'has been dismissed',
    open: 'has been reopened'
  };
  return createNotification({
    userId: report.reporter,
    type: 'report',
    title: 'Report status updated',
    message: `Your report ${statusLabels[report.status] || 'was updated'}.`,
    link: '/notifications',
    eventId: `report:${report._id}:status:${report.status}:${report.updatedAt.getTime()}`,
    relatedEntityType: 'report',
    relatedEntityId: report._id
  });
}

export async function notifyNegotiationEvent({
  userId,
  negotiationId,
  title,
  message,
  eventSuffix,
  link = '/messages',
  entityType = 'negotiation',
  entityId
}) {
  return createNotification({
    userId,
    type: 'negotiation',
    title,
    message,
    link,
    eventId: `negotiation:${negotiationId}:${eventSuffix}:${userId}`,
    relatedEntityType: entityType,
    relatedEntityId: entityId || negotiationId
  });
}
