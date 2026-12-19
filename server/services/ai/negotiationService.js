import mongoose from 'mongoose';
import Negotiation, { TERMINAL_NEGOTIATION_STATUSES } from '../../models/Negotiation.js';
import NegotiationOffer from '../../models/NegotiationOffer.js';
import { emitUserEvent } from '../../utils/realtime.js';

export function negotiationError(message, statusCode = 400, code = 'NEGOTIATION_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export function isParticipant(negotiation, userId) {
  if (!negotiation || !userId) return false;
  const uid = String(userId);
  const borrowerId = String(negotiation.borrower?._id || negotiation.borrower || '');
  const lenderId = String(negotiation.lender?._id || negotiation.lender || '');
  return uid === borrowerId || uid === lenderId;
}

/**
 * Projects a negotiation safely for the requesting participant.
 * Never exposes private lender configuration; pendingLenderDraft is visible ONLY to the lender.
 */
export function sanitizeNegotiationForViewer(negotiationDoc, offers = [], viewerUserId = '') {
  const n = negotiationDoc?.toObject ? negotiationDoc.toObject() : { ...negotiationDoc };
  const viewerId = String(viewerUserId || '');
  const lenderId = String(n.lender?._id || n.lender || '');
  const isViewerLender = viewerId && viewerId === lenderId;

  const sanitized = {
    _id: String(n._id),
    borrower: n.borrower,
    lender: n.lender,
    equipment: n.equipment,
    startDate: n.startDate,
    endDate: n.endDate,
    rentalDays: n.rentalDays,
    pickupMethod: n.pickupMethod,
    borrowerBudgetPerDay: n.borrowerBudgetPerDay,
    requirementsSummary: n.requirementsSummary,
    status: n.status,
    currentOffer: n.currentOffer,
    roundCount: n.roundCount,
    maxRounds: n.maxRounds,
    borrowerApproved: Boolean(n.borrowerApproved),
    borrowerApprovedAt: n.borrowerApprovedAt || null,
    lenderApproved: Boolean(n.lenderApproved),
    lenderApprovedAt: n.lenderApprovedAt || null,
    booking: n.booking || null,
    expiresAt: n.expiresAt,
    lastActivityAt: n.lastActivityAt,
    stoppedBy: n.stoppedBy || null,
    stopReason: n.stopReason || '',
    failureReason: n.failureReason || '',
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    offers
  };

  if (isViewerLender && n.pendingLenderDraft) {
    sanitized.pendingLenderDraft = n.pendingLenderDraft;
  }

  return sanitized;
}

export async function expireNegotiationIfStale(negotiation) {
  if (!negotiation || TERMINAL_NEGOTIATION_STATUSES.includes(negotiation.status)) {
    return { expired: negotiation?.status === 'EXPIRED', negotiation };
  }

  if (negotiation.expiresAt && new Date(negotiation.expiresAt).getTime() <= Date.now()) {
    const updated = await Negotiation.findOneAndUpdate(
      { _id: negotiation._id, status: { $nin: TERMINAL_NEGOTIATION_STATUSES } },
      {
        $set: {
          status: 'EXPIRED',
          pendingLenderDraft: null,
          lastActivityAt: new Date()
        }
      },
      { new: true }
    );

    if (updated) {
      await NegotiationOffer.updateMany(
        { negotiation: negotiation._id, approvalStatus: 'pending' },
        { $set: { approvalStatus: 'expired' } }
      );
      const eventPayload = {
        negotiationId: String(updated._id),
        status: 'EXPIRED',
        expiredAt: new Date().toISOString()
      };
      emitUserEvent(updated.borrower, 'agent:negotiation_expired', eventPayload);
      emitUserEvent(updated.lender, 'agent:negotiation_expired', eventPayload);
      return { expired: true, negotiation: updated };
    }
  }

  return { expired: false, negotiation };
}

export async function getNegotiationForParticipant({ negotiationId, userId }) {
  if (!negotiationId || !mongoose.Types.ObjectId.isValid(negotiationId)) {
    throw negotiationError('Invalid negotiation ID.', 400);
  }

  const raw = await Negotiation.findById(negotiationId)
    .populate('borrower', 'name avatar role trustTier')
    .populate('lender', 'name avatar role trustTier')
    .populate('equipment', 'title category pricePerDay deposit images location isAvailable moderationStatus')
    .populate('currentOffer')
    .populate('booking', 'bookingCode status totalPaid lockerPin startDate endDate');

  if (!raw) {
    throw negotiationError('Negotiation not found.', 404);
  }
  if (!isParticipant(raw, userId)) {
    throw negotiationError('Forbidden: You are not a participant in this negotiation.', 403, 'FORBIDDEN');
  }

  const { expired, negotiation } = await expireNegotiationIfStale(raw);
  const reloaded = expired
    ? await Negotiation.findById(negotiation._id)
        .populate('borrower', 'name avatar role trustTier')
        .populate('lender', 'name avatar role trustTier')
        .populate('equipment', 'title category pricePerDay deposit images location isAvailable moderationStatus')
        .populate('currentOffer')
        .populate('booking', 'bookingCode status totalPaid lockerPin startDate endDate')
    : negotiation;

  const offers = await NegotiationOffer.find({ negotiation: reloaded._id })
    .sort({ roundNumber: 1, createdAt: 1 })
    .lean();

  return {
    negotiation: reloaded,
    offers,
    sanitized: sanitizeNegotiationForViewer(reloaded, offers, userId)
  };
}

export async function listNegotiationsForUser({ userId, status = '', page = 1, limit = 20 }) {
  const skip = (page - 1) * limit;
  const filter = {
    $or: [{ borrower: userId }, { lender: userId }]
  };
  if (status) {
    filter.status = status;
  }

  const [docs, total] = await Promise.all([
    Negotiation.find(filter)
      .populate('borrower', 'name avatar role trustTier')
      .populate('lender', 'name avatar role trustTier')
      .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
      .populate('currentOffer')
      .populate('booking', 'bookingCode status totalPaid')
      .sort({ updatedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
    Negotiation.countDocuments(filter)
  ]);

  const negotiations = [];
  for (const doc of docs) {
    const { negotiation } = await expireNegotiationIfStale(doc);
    negotiations.push(sanitizeNegotiationForViewer(negotiation, [], userId));
  }

  return {
    negotiations,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1
    }
  };
}
