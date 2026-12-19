import mongoose from 'mongoose';
import Equipment from '../../models/Equipment.js';
import Negotiation, { TERMINAL_NEGOTIATION_STATUSES } from '../../models/Negotiation.js';
import NegotiationOffer from '../../models/NegotiationOffer.js';
import User from '../../models/User.js';
import AgentExecutionLog from '../../models/AgentExecutionLog.js';
import { persistMessage } from '../../utils/messageService.js';
import { notifyNegotiationEvent } from '../../utils/notifications.js';
import { emitUserEvent } from '../../utils/realtime.js';
import { createBookingTransactional } from '../bookingService.js';
import {
  expireNegotiationIfStale,
  isParticipant,
  negotiationError,
  sanitizeNegotiationForViewer
} from './negotiationService.js';

function emitSummary(negotiation, eventName, extra = {}) {
  const payload = {
    negotiationId: String(negotiation._id),
    equipmentId: String(negotiation.equipment?._id || negotiation.equipment),
    borrowerId: String(negotiation.borrower?._id || negotiation.borrower),
    lenderId: String(negotiation.lender?._id || negotiation.lender),
    status: negotiation.status,
    borrowerApproved: Boolean(negotiation.borrowerApproved),
    lenderApproved: Boolean(negotiation.lenderApproved),
    bookingId: negotiation.booking ? String(negotiation.booking?._id || negotiation.booking) : null,
    ...extra
  };
  emitUserEvent(negotiation.borrower?._id || negotiation.borrower, eventName, payload);
  emitUserEvent(negotiation.lender?._id || negotiation.lender, eventName, payload);
}

/**
 * Explicit dual-approval state machine:
 * OFFER_RECEIVED / AWAITING_* -> READY_FOR_BOOKING -> BACKEND_AVAILABILITY_RECHECK -> BOOKING_CREATED
 */
export async function approveNegotiation({ actorUser, negotiationId }) {
  if (!negotiationId || !mongoose.Types.ObjectId.isValid(negotiationId)) {
    throw negotiationError('Invalid negotiationId.', 400);
  }

  const raw = await Negotiation.findById(negotiationId).populate('currentOffer');
  if (!raw) throw negotiationError('Negotiation not found.', 404);
  if (!isParticipant(raw, actorUser._id)) {
    throw negotiationError('Forbidden: You are not a participant in this negotiation.', 403, 'FORBIDDEN');
  }

  const { expired, negotiation } = await expireNegotiationIfStale(raw);
  if (expired || TERMINAL_NEGOTIATION_STATUSES.includes(negotiation.status)) {
    throw negotiationError(`Cannot approve negotiation in "${negotiation.status}" state.`, 409, 'NEGOTIATION_CLOSED');
  }

  const currentOffer = negotiation.currentOffer;
  if (!currentOffer) {
    throw negotiationError('No offer exists on this negotiation to approve.', 400);
  }
  if (currentOffer.expiresAt && new Date(currentOffer.expiresAt).getTime() <= Date.now()) {
    await NegotiationOffer.updateOne({ _id: currentOffer._id }, { $set: { approvalStatus: 'expired' } });
    negotiation.status = 'EXPIRED';
    await negotiation.save();
    emitSummary(negotiation, 'agent:negotiation_expired');
    throw negotiationError('This offer has expired and can no longer be approved.', 409, 'OFFER_EXPIRED');
  }

  const actorIsLender = String(negotiation.lender) === String(actorUser._id);
  const actorIsBorrower = String(negotiation.borrower) === String(actorUser._id);
  const now = new Date();

  // If Lender is approving a prepared pending counter-offer draft in manual mode,
  // dispatch that counter-offer cleanly as manual_approved rather than jumping to booking without borrower consent!
  if (
    actorIsLender &&
    negotiation.pendingLenderDraft &&
    negotiation.pendingLenderDraft.action === 'counter_offer' &&
    Number.isFinite(negotiation.pendingLenderDraft.dailyPrice) &&
    Number(negotiation.pendingLenderDraft.dailyPrice) !== Number(currentOffer.dailyPrice)
  ) {
    const draft = negotiation.pendingLenderDraft;
    if (negotiation.roundCount >= negotiation.maxRounds) {
      throw negotiationError('Maximum negotiation rounds reached; cannot dispatch another counter-offer.', 409);
    }

    const nextRound = negotiation.roundCount + 1;
    const deliveryFee = negotiation.pickupMethod === 'delivery' ? Number(draft.deliveryFee || 0) : 0;
    const rentalTotal = Math.round((draft.dailyPrice * negotiation.rentalDays + deliveryFee) * 100) / 100;

    await NegotiationOffer.updateOne({ _id: currentOffer._id }, { $set: { approvalStatus: 'countered' } });
    const dispatchedCounter = await NegotiationOffer.create({
      negotiation: negotiation._id,
      roundNumber: nextRound,
      proposedByRole: 'lender_agent',
      proposedByUser: actorUser._id,
      dispatchMode: 'manual_approved',
      dailyPrice: draft.dailyPrice,
      rentalDays: negotiation.rentalDays,
      rentalTotal,
      securityDeposit: Number(draft.securityDeposit ?? currentOffer.securityDeposit ?? 0),
      deliveryFee,
      pickupMethod: negotiation.pickupMethod,
      rationale: draft.messageText || `Lender approved counter-offer of ₹${draft.dailyPrice}/day.`,
      approvalStatus: 'pending',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    });

    negotiation.currentOffer = dispatchedCounter._id;
    negotiation.roundCount = nextRound;
    negotiation.pendingLenderDraft = null;
    negotiation.lenderApproved = true;
    negotiation.lenderApprovedAt = now;
    negotiation.borrowerApproved = false;
    negotiation.borrowerApprovedAt = null;
    negotiation.status = 'AWAITING_BORROWER_APPROVAL';
    negotiation.lastActivityAt = now;
    await negotiation.save();

    await persistMessage({
      senderId: actorUser._id,
      recipientId: negotiation.borrower,
      text: draft.messageText || `Lender approved AI draft counter-offer: ₹${draft.dailyPrice}/day.`,
      negotiationId: negotiation._id,
      offerId: dispatchedCounter._id,
      messageType: 'counter_offer',
      agentIdentity: {
        actorType: 'lender_agent',
        agentLabel: 'Lender AI Agent (Owner Approved)',
        dispatchMode: 'manual_approved'
      }
    });

    emitSummary(negotiation, 'agent:counter_offer', { offer: dispatchedCounter });
    emitUserEvent(negotiation.borrower, 'agent:approval_required', {
      negotiationId: String(negotiation._id),
      status: negotiation.status,
      targetRole: 'borrower',
      offer: dispatchedCounter
    });
    emitSummary(negotiation, 'agent:negotiation_updated');

    const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();
    const populated = await Negotiation.findById(negotiation._id)
      .populate('borrower lender', 'name avatar role trustTier')
      .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
      .populate('currentOffer');

    return {
      negotiation: populated,
      booking: null,
      sanitized: sanitizeNegotiationForViewer(populated, offers, actorUser._id)
    };
  }

  // Record human approval
  if (actorIsBorrower) {
    if (negotiation.pendingLenderDraft?.action === 'counter_offer') {
      throw negotiationError('Waiting for lender to review or dispatch their pending response.', 409);
    }
    negotiation.borrowerApproved = true;
    negotiation.borrowerApprovedAt = now;
  }
  if (actorIsLender) {
    negotiation.lenderApproved = true;
    negotiation.lenderApprovedAt = now;
    negotiation.pendingLenderDraft = null;
  }

  negotiation.lastActivityAt = now;

  // Check if the other party still needs to approve
  if (!negotiation.borrowerApproved || !negotiation.lenderApproved) {
    negotiation.status = negotiation.lenderApproved ? 'AWAITING_BORROWER_APPROVAL' : 'AWAITING_LENDER_APPROVAL';
    await negotiation.save();

    const otherPartyId = actorIsBorrower ? negotiation.lender : negotiation.borrower;
    emitSummary(negotiation, 'agent:offer_accepted', {
      acceptedByRole: actorIsBorrower ? 'borrower' : 'lender',
      offer: currentOffer
    });
    emitUserEvent(otherPartyId, 'agent:approval_required', {
      negotiationId: String(negotiation._id),
      status: negotiation.status,
      targetRole: actorIsBorrower ? 'lender' : 'borrower',
      offer: currentOffer
    });
    emitSummary(negotiation, 'agent:negotiation_updated');

    await notifyNegotiationEvent({
      userId: otherPartyId,
      negotiationId: negotiation._id,
      title: 'Rental agreement awaits your approval',
      message: `${actorUser.name} approved ₹${currentOffer.dailyPrice}/day. Your approval confirms the booking.`,
      eventSuffix: `awaiting-${actorIsBorrower ? 'lender' : 'borrower'}-${negotiation.roundCount}`,
      entityType: 'negotiation',
      entityId: negotiation._id
    });

    const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();
    const populated = await Negotiation.findById(negotiation._id)
      .populate('borrower lender', 'name avatar role trustTier')
      .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
      .populate('currentOffer');

    return {
      negotiation: populated,
      booking: null,
      sanitized: sanitizeNegotiationForViewer(populated, offers, actorUser._id)
    };
  }

  // BOTH approvals received -> atomic claim READY_FOR_BOOKING -> BACKEND_AVAILABILITY_RECHECK
  negotiation.status = 'READY_FOR_BOOKING';
  await negotiation.save();

  const claimed = await Negotiation.findOneAndUpdate(
    {
      _id: negotiation._id,
      status: 'READY_FOR_BOOKING',
      borrowerApproved: true,
      lenderApproved: true,
      booking: null
    },
    {
      $set: {
        status: 'BACKEND_AVAILABILITY_RECHECK',
        lastActivityAt: new Date()
      }
    },
    { new: true }
  );

  if (!claimed) {
    // Another concurrent approval request already handled booking creation
    const existingNeg = await Negotiation.findById(negotiation._id)
      .populate('borrower lender', 'name avatar role trustTier')
      .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
      .populate('currentOffer')
      .populate('booking');
    const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();
    return {
      negotiation: existingNeg,
      booking: existingNeg?.booking || null,
      sanitized: sanitizeNegotiationForViewer(existingNeg, offers, actorUser._id)
    };
  }

  try {
    const [borrowerDoc, lenderDoc, eqDoc] = await Promise.all([
      User.findById(claimed.borrower).select('_id name isEmailVerified isSuspended trustTier'),
      User.findById(claimed.lender).select('_id name isEmailVerified isSuspended trustTier'),
      Equipment.findById(claimed.equipment).select('isAvailable moderationStatus')
    ]);

    if (
      !borrowerDoc ||
      borrowerDoc.isSuspended === true ||
      borrowerDoc.isEmailVerified !== true ||
      !lenderDoc ||
      lenderDoc.isSuspended === true
    ) {
      const err = new Error('Booking participants are no longer eligible.');
      err.statusCode = 409;
      throw err;
    }
    if (!eqDoc || !eqDoc.isAvailable || eqDoc.moderationStatus === 'hidden') {
      const err = new Error('Equipment is no longer available or was removed during negotiation.');
      err.statusCode = 409;
      throw err;
    }

    const handoverMethod = claimed.pickupMethod === 'delivery' ? 'delivery' : 'locker';
    const booking = await createBookingTransactional({
      borrowerUser: borrowerDoc,
      equipmentId: claimed.equipment,
      startDate: claimed.startDate,
      endDate: claimed.endDate,
      handoverMethod,
      negotiatedOffer: currentOffer,
      negotiationId: claimed._id,
      forceApproved: true
    });

    await NegotiationOffer.updateOne(
      { _id: currentOffer._id },
      { $set: { approvalStatus: 'accepted' } }
    );

    claimed.booking = booking._id;
    claimed.status = 'BOOKING_CREATED';
    claimed.lastActivityAt = new Date();
    await claimed.save();

    await persistMessage({
      senderId: claimed.lender,
      recipientId: claimed.borrower,
      bookingId: booking._id,
      negotiationId: claimed._id,
      offerId: currentOffer._id,
      messageType: 'system_status',
      isSystem: true,
      agentIdentity: {
        actorType: 'orchestrator',
        agentLabel: 'BorrowHub Orchestrator',
        dispatchMode: 'human'
      },
      text: `Both parties approved! Booking ${booking.bookingCode} confirmed at ₹${booking.dailyRate}/day (Total: ₹${booking.totalPaid}, Deposit Held: ₹${booking.depositHeld}).`
    });

    emitSummary(claimed, 'agent:negotiation_updated', { bookingId: String(booking._id), bookingCode: booking.bookingCode });

    await Promise.all([
      notifyNegotiationEvent({
        userId: claimed.borrower,
        negotiationId: claimed._id,
        title: 'Negotiated booking confirmed',
        message: `Booking ${booking.bookingCode} is confirmed for ${booking.equipmentTitle}.`,
        eventSuffix: 'booking-created',
        link: `/booking/${booking._id}`,
        entityType: 'booking',
        entityId: booking._id
      }),
      notifyNegotiationEvent({
        userId: claimed.lender,
        negotiationId: claimed._id,
        title: 'Negotiated booking confirmed',
        message: `Booking ${booking.bookingCode} is confirmed for ${booking.equipmentTitle}.`,
        eventSuffix: 'booking-created',
        link: `/booking/${booking._id}`,
        entityType: 'booking',
        entityId: booking._id
      })
    ]);

    await AgentExecutionLog.create({
      user: actorUser._id,
      lender: claimed.lender,
      equipment: claimed.equipment,
      negotiation: claimed._id,
      agentIdentity: 'orchestrator',
      toolName: 'initiateApprovedBooking',
      actionStatus: 'executed',
      summary: `Created booking ${booking.bookingCode} after dual approval.`
    }).catch(() => {});

    const offers = await NegotiationOffer.find({ negotiation: claimed._id }).sort({ roundNumber: 1 }).lean();
    const populated = await Negotiation.findById(claimed._id)
      .populate('borrower lender', 'name avatar role trustTier')
      .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
      .populate('currentOffer')
      .populate('booking');

    return {
      negotiation: populated,
      booking,
      sanitized: sanitizeNegotiationForViewer(populated, offers, actorUser._id)
    };
  } catch (err) {
    claimed.status = 'FAILED';
    claimed.failureReason = String(err.message || 'Booking creation failed').slice(0, 480);
    await claimed.save();
    emitSummary(claimed, 'agent:negotiation_updated', { failureReason: claimed.failureReason });

    await AgentExecutionLog.create({
      user: actorUser._id,
      lender: claimed.lender,
      equipment: claimed.equipment,
      negotiation: claimed._id,
      agentIdentity: 'orchestrator',
      toolName: 'initiateApprovedBooking',
      actionStatus: 'failed',
      errorCode: err.code || 'BOOKING_FAILED',
      summary: claimed.failureReason
    }).catch(() => {});

    throw negotiationError(claimed.failureReason, err.statusCode || 409, 'BOOKING_FAILED');
  }
}

export async function rejectNegotiation({ actorUser, negotiationId, reason = '' }) {
  if (!negotiationId || !mongoose.Types.ObjectId.isValid(negotiationId)) {
    throw negotiationError('Invalid negotiationId.', 400);
  }
  const raw = await Negotiation.findById(negotiationId);
  if (!raw) throw negotiationError('Negotiation not found.', 404);
  if (!isParticipant(raw, actorUser._id)) {
    throw negotiationError('Forbidden: You are not a participant in this negotiation.', 403, 'FORBIDDEN');
  }

  const { expired, negotiation } = await expireNegotiationIfStale(raw);
  if (expired || TERMINAL_NEGOTIATION_STATUSES.includes(negotiation.status)) {
    throw negotiationError(`Negotiation is already closed (${negotiation.status}).`, 409);
  }

  if (negotiation.currentOffer) {
    await NegotiationOffer.updateOne({ _id: negotiation.currentOffer }, { $set: { approvalStatus: 'rejected' } });
  }
  negotiation.status = 'REJECTED';
  negotiation.pendingLenderDraft = null;
  negotiation.stoppedBy = actorUser._id;
  negotiation.stopReason = String(reason || '').trim().slice(0, 500);
  negotiation.lastActivityAt = new Date();
  await negotiation.save();

  const recipientId =
    String(negotiation.borrower) === String(actorUser._id) ? negotiation.lender : negotiation.borrower;

  await persistMessage({
    senderId: actorUser._id,
    recipientId,
    negotiationId: negotiation._id,
    offerId: negotiation.currentOffer || null,
    messageType: 'system_status',
    isSystem: true,
    agentIdentity: {
      actorType: 'orchestrator',
      agentLabel: 'BorrowHub Orchestrator',
      dispatchMode: 'human'
    },
    text: `${actorUser.name} declined the current offer.${negotiation.stopReason ? ` Reason: ${negotiation.stopReason}` : ''}`
  });

  emitSummary(negotiation, 'agent:offer_rejected', { rejectedBy: String(actorUser._id), reason: negotiation.stopReason });
  emitSummary(negotiation, 'agent:negotiation_updated');

  const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();
  return sanitizeNegotiationForViewer(negotiation, offers, actorUser._id);
}

export async function cancelNegotiation({ actorUser, negotiationId, reason = '' }) {
  if (!negotiationId || !mongoose.Types.ObjectId.isValid(negotiationId)) {
    throw negotiationError('Invalid negotiationId.', 400);
  }
  const raw = await Negotiation.findById(negotiationId);
  if (!raw) throw negotiationError('Negotiation not found.', 404);
  if (!isParticipant(raw, actorUser._id)) {
    throw negotiationError('Forbidden: You are not a participant in this negotiation.', 403, 'FORBIDDEN');
  }

  const { expired, negotiation } = await expireNegotiationIfStale(raw);
  if (expired || TERMINAL_NEGOTIATION_STATUSES.includes(negotiation.status)) {
    throw negotiationError(`Negotiation is already closed (${negotiation.status}).`, 409);
  }

  if (negotiation.currentOffer) {
    await NegotiationOffer.updateOne({ _id: negotiation.currentOffer }, { $set: { approvalStatus: 'rejected' } });
  }
  negotiation.status = 'CANCELLED';
  negotiation.pendingLenderDraft = null;
  negotiation.stoppedBy = actorUser._id;
  negotiation.stopReason = String(reason || '').trim().slice(0, 500) || 'Stopped by participant';
  negotiation.lastActivityAt = new Date();
  await negotiation.save();

  const recipientId =
    String(negotiation.borrower) === String(actorUser._id) ? negotiation.lender : negotiation.borrower;

  await persistMessage({
    senderId: actorUser._id,
    recipientId,
    negotiationId: negotiation._id,
    offerId: negotiation.currentOffer || null,
    messageType: 'system_status',
    isSystem: true,
    agentIdentity: {
      actorType: 'orchestrator',
      agentLabel: 'BorrowHub Orchestrator',
      dispatchMode: 'human'
    },
    text: `${actorUser.name} cancelled the negotiation.${negotiation.stopReason ? ` Note: ${negotiation.stopReason}` : ''}`
  });

  emitSummary(negotiation, 'agent:negotiation_updated', { cancelledBy: String(actorUser._id) });

  const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();
  return sanitizeNegotiationForViewer(negotiation, offers, actorUser._id);
}
