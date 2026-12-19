import mongoose from 'mongoose';
import Equipment from '../../models/Equipment.js';
import User from '../../models/User.js';
import Negotiation, { TERMINAL_NEGOTIATION_STATUSES } from '../../models/Negotiation.js';
import NegotiationOffer from '../../models/NegotiationOffer.js';
import AgentExecutionLog from '../../models/AgentExecutionLog.js';
import { persistMessage } from '../../utils/messageService.js';
import { notifyNegotiationEvent } from '../../utils/notifications.js';
import { emitUserEvent } from '../../utils/realtime.js';
import { findBusyEquipmentIds } from './retrievalService.js';
import { loadEffectiveAgentConfig, evaluateOfferAgainstPolicy } from './agentPolicyService.js';
import { evaluateLenderInquiryDraft } from './lenderAgentService.js';
import {
  expireNegotiationIfStale,
  isParticipant,
  negotiationError,
  sanitizeNegotiationForViewer
} from './negotiationService.js';

const NEGOTIATION_TTL_MS = 48 * 60 * 60 * 1000;
const OFFER_TTL_MS = 24 * 60 * 60 * 1000;

function sanitizeOrchestratorText(text, maxLen = 800) {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildNegotiationSummaryEvent(negotiation, extra = {}) {
  return {
    negotiationId: String(negotiation._id),
    equipmentId: String(negotiation.equipment?._id || negotiation.equipment),
    borrowerId: String(negotiation.borrower?._id || negotiation.borrower),
    lenderId: String(negotiation.lender?._id || negotiation.lender),
    status: negotiation.status,
    roundCount: negotiation.roundCount,
    maxRounds: negotiation.maxRounds,
    borrowerApproved: Boolean(negotiation.borrowerApproved),
    lenderApproved: Boolean(negotiation.lenderApproved),
    bookingId: negotiation.booking ? String(negotiation.booking?._id || negotiation.booking) : null,
    expiresAt: negotiation.expiresAt,
    ...extra
  };
}

function emitToParticipants(negotiation, eventName, payload) {
  const borrowerId = String(negotiation.borrower?._id || negotiation.borrower);
  const lenderId = String(negotiation.lender?._id || negotiation.lender);
  emitUserEvent(borrowerId, eventName, payload);
  emitUserEvent(lenderId, eventName, payload);
}

/**
 * Executes the Lender AI Agent's deterministic + Gemini-drafted turn for a negotiation.
 * Enforces manual/assisted/autonomous boundaries, private pricing rules, and round caps.
 */
export async function processLenderAgentTurn({ negotiationId }) {
  const negotiation = await Negotiation.findById(negotiationId).populate('currentOffer');
  if (!negotiation || TERMINAL_NEGOTIATION_STATUSES.includes(negotiation.status) || !negotiation.currentOffer) {
    return null;
  }

  const lenderUser = await User.findById(negotiation.lender).select('_id name role isEmailVerified isSuspended trustTier');
  if (!lenderUser || lenderUser.isSuspended === true) {
    return null;
  }

  const offer = negotiation.currentOffer;
  const config = await loadEffectiveAgentConfig({
    lenderId: lenderUser._id,
    equipmentId: negotiation.equipment,
    includePrivate: true
  });

  const draftResult = await evaluateLenderInquiryDraft({
    lenderUser,
    equipmentId: negotiation.equipment,
    proposedDailyPrice: offer.dailyPrice,
    startDate: negotiation.startDate,
    endDate: negotiation.endDate,
    pickupMethod: offer.pickupMethod,
    roundNumber: negotiation.roundCount,
    borrowerMessage: negotiation.requirementsSummary
  });

  const evalDecision = draftResult.policyDecision;
  const now = new Date();

  // Disabled or Manual mode: never auto-send counter or acceptance; prepare draft for lender review
  if (!config.enabled || config.mode === 'manual' || !config.autoResponseEnabled) {
    negotiation.status = 'AWAITING_LENDER_APPROVAL';
    negotiation.pendingLenderDraft = {
      action: evalDecision.decision === 'counter_offer' ? 'counter_offer' : 'review_offer',
      decision: evalDecision.decision,
      dailyPrice: evalDecision.suggestedCounterPrice ?? evalDecision.acceptedDailyPrice ?? offer.dailyPrice,
      deliveryFee: Number(evalDecision.deliveryFee ?? offer.deliveryFee ?? 0),
      securityDeposit: Number(evalDecision.securityDeposit ?? offer.securityDeposit ?? 0),
      messageText: draftResult.draftResponse.text,
      createdAt: now
    };
    negotiation.lastActivityAt = now;
    await negotiation.save();

    emitUserEvent(lenderUser._id, 'agent:approval_required', {
      ...buildNegotiationSummaryEvent(negotiation),
      targetRole: 'lender',
      pendingLenderDraft: negotiation.pendingLenderDraft
    });
    emitToParticipants(negotiation, 'agent:negotiation_updated', buildNegotiationSummaryEvent(negotiation));
    await notifyNegotiationEvent({
      userId: lenderUser._id,
      negotiationId: negotiation._id,
      title: 'Lender review needed',
      message: `Borrower AI Agent requested ₹${offer.dailyPrice}/day for ${negotiation.rentalDays} day(s).`,
      eventSuffix: `lender-review-r${negotiation.roundCount}`,
      entityType: 'negotiation',
      entityId: negotiation._id
    });
    return negotiation;
  }

  // Assisted or Autonomous counter-offer within round limit
  if (evalDecision.decision === 'counter_offer' && evalDecision.suggestedCounterPrice !== undefined) {
    if (negotiation.roundCount >= negotiation.maxRounds) {
      negotiation.status = 'AWAITING_LENDER_APPROVAL';
      negotiation.pendingLenderDraft = {
        action: 'round_limit_reached',
        decision: 'round_limit_exceeded',
        dailyPrice: offer.dailyPrice,
        deliveryFee: Number(evalDecision.deliveryFee ?? offer.deliveryFee ?? 0),
        securityDeposit: Number(evalDecision.securityDeposit ?? offer.securityDeposit ?? 0),
        messageText: draftResult.draftResponse.text,
        createdAt: now
      };
      negotiation.lastActivityAt = now;
      await negotiation.save();
      emitUserEvent(lenderUser._id, 'agent:approval_required', {
        ...buildNegotiationSummaryEvent(negotiation),
        targetRole: 'lender'
      });
      emitToParticipants(negotiation, 'agent:negotiation_updated', buildNegotiationSummaryEvent(negotiation));
      return negotiation;
    }

    const nextRound = negotiation.roundCount + 1;
    const deliveryFee = offer.pickupMethod === 'delivery' ? Number(config.deliveryFee || 0) : 0;
    const counterPrice = Number(evalDecision.suggestedCounterPrice);
    const rentalTotal = Math.round((counterPrice * negotiation.rentalDays + deliveryFee) * 100) / 100;

    // Prevent exact duplicate identical counter
    if (Number(offer.dailyPrice) !== counterPrice || offer.proposedByRole === 'borrower_agent' || offer.proposedByRole === 'borrower') {
      await NegotiationOffer.updateOne(
        { _id: offer._id, approvalStatus: 'pending' },
        { $set: { approvalStatus: 'countered' } }
      );

      const counterOffer = await NegotiationOffer.create({
        negotiation: negotiation._id,
        roundNumber: nextRound,
        proposedByRole: 'lender_agent',
        proposedByUser: lenderUser._id,
        dispatchMode: config.mode,
        dailyPrice: counterPrice,
        rentalDays: negotiation.rentalDays,
        rentalTotal,
        securityDeposit: Number(config.securityDeposit || 0),
        deliveryFee,
        pickupMethod: offer.pickupMethod,
        conditions: config.specialConditions || '',
        rationale: evalDecision.borrowerSafeReason,
        approvalStatus: 'pending',
        expiresAt: new Date(Date.now() + OFFER_TTL_MS)
      });

      negotiation.currentOffer = counterOffer._id;
      negotiation.roundCount = nextRound;
      negotiation.pendingLenderDraft = null;
      negotiation.lenderApproved = true;
      negotiation.lenderApprovedAt = now;
      negotiation.borrowerApproved = false;
      negotiation.borrowerApprovedAt = null;
      negotiation.status = 'OFFER_RECEIVED';
      negotiation.lastActivityAt = now;
      await negotiation.save();

      await persistMessage({
        senderId: lenderUser._id,
        recipientId: negotiation.borrower,
        text: draftResult.draftResponse.text,
        negotiationId: negotiation._id,
        offerId: counterOffer._id,
        messageType: 'counter_offer',
        agentIdentity: {
          actorType: 'lender_agent',
          agentLabel: 'Lender AI Agent',
          dispatchMode: config.mode
        }
      });

      emitToParticipants(negotiation, 'agent:counter_offer', {
        ...buildNegotiationSummaryEvent(negotiation),
        offer: counterOffer
      });
      emitUserEvent(negotiation.borrower, 'agent:approval_required', {
        ...buildNegotiationSummaryEvent(negotiation),
        targetRole: 'borrower',
        offer: counterOffer
      });
      emitToParticipants(negotiation, 'agent:negotiation_updated', buildNegotiationSummaryEvent(negotiation));

      await AgentExecutionLog.create({
        user: lenderUser._id,
        lender: lenderUser._id,
        equipment: negotiation.equipment,
        negotiation: negotiation._id,
        agentIdentity: 'lender_agent',
        toolName: 'routeNegotiationCounterOffer',
        actionStatus: 'executed',
        summary: `Dispatched counter-offer at ₹${counterPrice}/day (round ${nextRound}, mode=${config.mode}).`
      }).catch(() => {});

      await notifyNegotiationEvent({
        userId: negotiation.borrower,
        negotiationId: negotiation._id,
        title: 'Counter-offer received',
        message: `Lender AI Agent proposed ₹${counterPrice}/day.`,
        eventSuffix: `counter-r${nextRound}`,
        entityType: 'offer',
        entityId: counterOffer._id
      });
      return negotiation;
    }
  }

  // Within policy floor: Assisted mode still pauses for lender approval on acceptance;
  // Autonomous mode with autoAcceptWithinPolicy marks lender-side acceptance & requests borrower approval.
  if (evalDecision.decision === 'accept_within_policy' && config.mode === 'autonomous' && config.autoAcceptWithinPolicy) {
    negotiation.lenderApproved = true;
    negotiation.lenderApprovedAt = now;
    negotiation.pendingLenderDraft = null;
    negotiation.status = 'AWAITING_BORROWER_APPROVAL';
    negotiation.lastActivityAt = now;
    await negotiation.save();

    await persistMessage({
      senderId: lenderUser._id,
      recipientId: negotiation.borrower,
      text: draftResult.draftResponse.text,
      negotiationId: negotiation._id,
      offerId: offer._id,
      messageType: 'agent_message',
      agentIdentity: {
        actorType: 'lender_agent',
        agentLabel: 'Lender AI Agent',
        dispatchMode: 'autonomous'
      }
    });

    emitToParticipants(negotiation, 'agent:offer_accepted', {
      ...buildNegotiationSummaryEvent(negotiation),
      acceptedByRole: 'lender_agent',
      offer
    });
    emitUserEvent(negotiation.borrower, 'agent:approval_required', {
      ...buildNegotiationSummaryEvent(negotiation),
      targetRole: 'borrower',
      offer
    });
    emitToParticipants(negotiation, 'agent:negotiation_updated', buildNegotiationSummaryEvent(negotiation));
    await notifyNegotiationEvent({
      userId: negotiation.borrower,
      negotiationId: negotiation._id,
      title: 'Approve agreed rental terms',
      message: `Lender AI Agent accepted ₹${offer.dailyPrice}/day. Review and approve to create the booking.`,
      eventSuffix: `borrower-final-approval-r${negotiation.roundCount}`,
      entityType: 'negotiation',
      entityId: negotiation._id
    });
    return negotiation;
  }

  // All remaining outcomes (assisted final acceptance or out-of-policy exception) require lender human review
  negotiation.status = 'AWAITING_LENDER_APPROVAL';
  negotiation.pendingLenderDraft = {
    action: evalDecision.allowed ? 'approve_offer' : 'review_exception',
    decision: evalDecision.decision,
    dailyPrice: evalDecision.acceptedDailyPrice ?? offer.dailyPrice,
    deliveryFee: Number(evalDecision.deliveryFee ?? offer.deliveryFee ?? 0),
    securityDeposit: Number(evalDecision.securityDeposit ?? offer.securityDeposit ?? 0),
    messageText: draftResult.draftResponse.text,
    createdAt: now
  };
  negotiation.lastActivityAt = now;
  await negotiation.save();

  emitUserEvent(lenderUser._id, 'agent:approval_required', {
    ...buildNegotiationSummaryEvent(negotiation),
    targetRole: 'lender',
    pendingLenderDraft: negotiation.pendingLenderDraft
  });
  emitToParticipants(negotiation, 'agent:negotiation_updated', buildNegotiationSummaryEvent(negotiation));
  await notifyNegotiationEvent({
    userId: lenderUser._id,
    negotiationId: negotiation._id,
    title: 'Lender approval required',
    message: `Offer of ₹${offer.dailyPrice}/day requires your confirmation.`,
    eventSuffix: `lender-approval-r${negotiation.roundCount}`,
    entityType: 'negotiation',
    entityId: negotiation._id
  });
  return negotiation;
}

export async function startNegotiationWithAgents({
  borrowerUser,
  equipmentId,
  startDate,
  endDate,
  proposedDailyPrice,
  pickupMethod = 'locker',
  requirementsSummary = '',
  idempotencyKey
}) {
  if (!equipmentId || !mongoose.Types.ObjectId.isValid(equipmentId)) {
    throw negotiationError('A valid equipmentId is required.', 400);
  }
  if (!startDate || !endDate) {
    throw negotiationError('startDate and endDate are required.', 400);
  }
  if (!['locker', 'self_pickup', 'delivery'].includes(pickupMethod)) {
    throw negotiationError('pickupMethod must be locker, self_pickup, or delivery.', 400);
  }

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw negotiationError('Invalid rental startDate or endDate.', 400);
  }

  if (idempotencyKey) {
    const existingByKey = await Negotiation.findOne({
      borrower: borrowerUser._id,
      idempotencyKey: String(idempotencyKey).trim()
    });
    if (existingByKey) {
      const offers = await NegotiationOffer.find({ negotiation: existingByKey._id }).sort({ roundNumber: 1 }).lean();
      return {
        negotiation: existingByKey,
        sanitized: sanitizeNegotiationForViewer(existingByKey, offers, borrowerUser._id),
        deduplicated: true
      };
    }
  }

  const equipment = await Equipment.findById(equipmentId).populate('lender', 'name isSuspended').lean();
  if (!equipment || equipment.moderationStatus === 'hidden' || !equipment.lender || equipment.lender.isSuspended) {
    throw negotiationError('Equipment listing not found or unavailable.', 404);
  }
  if (!equipment.isAvailable) {
    throw negotiationError('Equipment listing is currently marked unavailable.', 409);
  }
  if (String(equipment.lender._id) === String(borrowerUser._id)) {
    throw negotiationError('Cannot start a negotiation for your own listing.', 400);
  }

  const busyIds = await findBusyEquipmentIds(start, end);
  if (busyIds.some((id) => String(id) === String(equipment._id))) {
    throw negotiationError('Equipment already has an approved or active booking for those dates.', 409);
  }

  // Prevent duplicate active negotiations between same borrower and equipment
  const activeDuplicate = await Negotiation.findOne({
    borrower: borrowerUser._id,
    equipment: equipment._id,
    status: { $nin: TERMINAL_NEGOTIATION_STATUSES }
  }).lean();
  if (activeDuplicate) {
    throw negotiationError(
      'An active negotiation for this equipment already exists. Continue or cancel it before starting a new one.',
      409,
      'DUPLICATE_NEGOTIATION'
    );
  }

  const lenderConfig = await loadEffectiveAgentConfig({
    lenderId: equipment.lender._id,
    equipmentId: equipment._id,
    includePrivate: true
  });

  if (pickupMethod === 'delivery' && !lenderConfig.deliveryAvailable) {
    throw negotiationError('Delivery is not enabled for this listing. Choose locker or self_pickup.', 400);
  }

  const rentalDays = Math.max(1, Math.ceil(Math.max(1, end.getTime() - start.getTime()) / 86400000));
  const dailyPrice =
    proposedDailyPrice !== undefined && proposedDailyPrice !== null
      ? Number(proposedDailyPrice)
      : Number(equipment.pricePerDay);

  if (!Number.isFinite(dailyPrice) || dailyPrice <= 0) {
    throw negotiationError('proposedDailyPrice must be a positive finite number.', 400);
  }

  const deliveryFee = pickupMethod === 'delivery' ? Number(lenderConfig.deliveryFee || 0) : 0;
  const securityDeposit = Number(lenderConfig.securityDeposit ?? equipment.deposit ?? 0);
  const rentalTotal = Math.round((dailyPrice * rentalDays + deliveryFee) * 100) / 100;
  const now = new Date();

  const negotiation = await Negotiation.create({
    borrower: borrowerUser._id,
    lender: equipment.lender._id,
    equipment: equipment._id,
    startDate: start,
    endDate: end,
    rentalDays,
    pickupMethod,
    borrowerBudgetPerDay: dailyPrice,
    requirementsSummary: sanitizeOrchestratorText(requirementsSummary, 800),
    status: 'REQUEST_CREATED',
    roundCount: 1,
    maxRounds: Number(lenderConfig.maxNegotiationRounds || 4),
    borrowerApproved: false,
    lenderApproved: false,
    ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey).trim() } : {}),
    expiresAt: new Date(Date.now() + NEGOTIATION_TTL_MS),
    lastActivityAt: now
  });

  const offer = await NegotiationOffer.create({
    negotiation: negotiation._id,
    roundNumber: 1,
    proposedByRole: 'borrower_agent',
    proposedByUser: borrowerUser._id,
    dispatchMode: 'manual_approved',
    dailyPrice,
    rentalDays,
    rentalTotal,
    securityDeposit,
    deliveryFee,
    pickupMethod,
    rationale: sanitizeOrchestratorText(requirementsSummary, 400) || `Borrower proposal for ${rentalDays} day(s).`,
    approvalStatus: 'pending',
    expiresAt: new Date(Date.now() + OFFER_TTL_MS)
  });

  negotiation.currentOffer = offer._id;
  negotiation.status = 'NEGOTIATING';
  await negotiation.save();

  await persistMessage({
    senderId: borrowerUser._id,
    recipientId: equipment.lender._id,
    text: `Borrower AI Agent inquiry for "${equipment.title}" (${rentalDays} day(s), ${start.toISOString().split('T')[0]} to ${end.toISOString().split('T')[0]}): Proposed ₹${dailyPrice}/day via ${pickupMethod}.`,
    negotiationId: negotiation._id,
    offerId: offer._id,
    messageType: 'offer',
    agentIdentity: {
      actorType: 'borrower_agent',
      agentLabel: 'Borrower AI Agent',
      dispatchMode: 'manual_approved'
    }
  });

  emitToParticipants(negotiation, 'agent:request_created', buildNegotiationSummaryEvent(negotiation, { offer }));
  emitToParticipants(negotiation, 'agent:offer_created', { ...buildNegotiationSummaryEvent(negotiation), offer });

  await AgentExecutionLog.create({
    user: borrowerUser._id,
    lender: equipment.lender._id,
    equipment: equipment._id,
    negotiation: negotiation._id,
    agentIdentity: 'orchestrator',
    toolName: 'routeNegotiationStart',
    actionStatus: 'executed',
    summary: `Started negotiation ${negotiation._id} with initial offer ₹${dailyPrice}/day.`
  }).catch(() => {});

  await processLenderAgentTurn({ negotiationId: negotiation._id });

  const finalNeg = await Negotiation.findById(negotiation._id)
    .populate('borrower', 'name avatar role trustTier')
    .populate('lender', 'name avatar role trustTier')
    .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
    .populate('currentOffer');
  const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();

  return {
    negotiation: finalNeg,
    sanitized: sanitizeNegotiationForViewer(finalNeg, offers, borrowerUser._id),
    deduplicated: false
  };
}

export async function submitNegotiationOffer({
  actorUser,
  negotiationId,
  dailyPrice,
  pickupMethod,
  conditions = '',
  messageText = '',
  idempotencyKey
}) {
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
    throw negotiationError(`Cannot submit offers when negotiation status is "${negotiation.status}".`, 409);
  }
  if (negotiation.status === 'READY_FOR_BOOKING' || negotiation.status === 'BACKEND_AVAILABILITY_RECHECK') {
    throw negotiationError('Negotiation is already locked for booking creation.', 409);
  }

  const parsedPrice = Number(dailyPrice);
  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    throw negotiationError('dailyPrice must be a positive finite number.', 400);
  }

  if (idempotencyKey) {
    const existingOffer = await NegotiationOffer.findOne({
      negotiation: negotiation._id,
      idempotencyKey: String(idempotencyKey).trim()
    });
    if (existingOffer) {
      const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();
      return {
        negotiation,
        offer: existingOffer,
        sanitized: sanitizeNegotiationForViewer(negotiation, offers, actorUser._id),
        deduplicated: true
      };
    }
  }

  if (negotiation.roundCount >= negotiation.maxRounds) {
    throw negotiationError(
      `Maximum negotiation rounds (${negotiation.maxRounds}) reached. Approve, reject, or cancel the current terms.`,
      409,
      'ROUND_LIMIT_REACHED'
    );
  }

  const actorIsBorrower = String(negotiation.borrower) === String(actorUser._id);
  const chosenPickup = pickupMethod || negotiation.pickupMethod;
  if (!['locker', 'self_pickup', 'delivery'].includes(chosenPickup)) {
    throw negotiationError('Invalid pickupMethod.', 400);
  }

  const lenderConfig = await loadEffectiveAgentConfig({
    lenderId: negotiation.lender,
    equipmentId: negotiation.equipment,
    includePrivate: true
  });

  if (chosenPickup === 'delivery' && !lenderConfig.deliveryAvailable) {
    throw negotiationError('Delivery is not available for this equipment.', 400);
  }

  // Lender countering via API still cannot violate equipment availability/pickup rules,
  // and if lender lowers price manually, allow explicit human lender pricing above 0.
  const currentOffer = negotiation.currentOffer;
  const actorRole = actorIsBorrower ? 'borrower' : 'lender';
  if (
    currentOffer &&
    Number(currentOffer.dailyPrice) === parsedPrice &&
    currentOffer.pickupMethod === chosenPickup &&
    (currentOffer.proposedByRole === actorRole || currentOffer.proposedByRole === `${actorRole}_agent`)
  ) {
    throw negotiationError('Duplicate identical offer already pending.', 409, 'DUPLICATE_OFFER');
  }

  // If lender uses lender_agent draft or manual counter, check policy when appropriate
  if (!actorIsBorrower) {
    evaluateOfferAgainstPolicy({
      effectiveConfig: { ...lenderConfig, enabled: true, negotiationEnabled: true },
      proposedDailyPrice: Math.max(parsedPrice, lenderConfig.effectiveFloorPrice || 0),
      startDate: negotiation.startDate,
      endDate: negotiation.endDate,
      pickupMethod: chosenPickup,
      roundNumber: negotiation.roundCount + 1
    });
  }

  if (currentOffer && currentOffer.approvalStatus === 'pending') {
    await NegotiationOffer.updateOne({ _id: currentOffer._id }, { $set: { approvalStatus: 'countered' } });
  }

  const nextRound = negotiation.roundCount + 1;
  const deliveryFee = chosenPickup === 'delivery' ? Number(lenderConfig.deliveryFee || 0) : 0;
  const securityDeposit = Number(lenderConfig.securityDeposit ?? currentOffer?.securityDeposit ?? 0);
  const rentalTotal = Math.round((parsedPrice * negotiation.rentalDays + deliveryFee) * 100) / 100;
  const now = new Date();

  const newOffer = await NegotiationOffer.create({
    negotiation: negotiation._id,
    roundNumber: nextRound,
    proposedByRole: actorRole,
    proposedByUser: actorUser._id,
    dispatchMode: 'human',
    dailyPrice: parsedPrice,
    rentalDays: negotiation.rentalDays,
    rentalTotal,
    securityDeposit,
    deliveryFee,
    pickupMethod: chosenPickup,
    conditions: sanitizeOrchestratorText(conditions, 500),
    rationale: sanitizeOrchestratorText(messageText, 500) || `Round ${nextRound} offer at ₹${parsedPrice}/day.`,
    approvalStatus: 'pending',
    ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey).trim() } : {}),
    expiresAt: new Date(Date.now() + OFFER_TTL_MS)
  });

  negotiation.currentOffer = newOffer._id;
  negotiation.roundCount = nextRound;
  negotiation.pickupMethod = chosenPickup;
  negotiation.pendingLenderDraft = null;
  negotiation.borrowerApproved = actorIsBorrower;
  negotiation.borrowerApprovedAt = actorIsBorrower ? now : null;
  negotiation.lenderApproved = !actorIsBorrower;
  negotiation.lenderApprovedAt = !actorIsBorrower ? now : null;
  negotiation.status = actorIsBorrower ? 'NEGOTIATING' : 'AWAITING_BORROWER_APPROVAL';
  negotiation.lastActivityAt = now;
  await negotiation.save();

  const recipientId = actorIsBorrower ? negotiation.lender : negotiation.borrower;
  await persistMessage({
    senderId: actorUser._id,
    recipientId,
    text: sanitizeOrchestratorText(messageText, 600) || `Counter-offer (Round ${nextRound}): ₹${parsedPrice}/day (${chosenPickup}).`,
    negotiationId: negotiation._id,
    offerId: newOffer._id,
    messageType: 'counter_offer',
    agentIdentity: {
      actorType: 'human',
      agentLabel: actorIsBorrower ? 'Borrower' : 'Lender',
      dispatchMode: 'human'
    }
  });

  emitToParticipants(negotiation, 'agent:counter_offer', {
    ...buildNegotiationSummaryEvent(negotiation),
    offer: newOffer
  });
  emitToParticipants(negotiation, 'agent:negotiation_updated', buildNegotiationSummaryEvent(negotiation));

  if (actorIsBorrower) {
    await processLenderAgentTurn({ negotiationId: negotiation._id });
  } else {
    emitUserEvent(negotiation.borrower, 'agent:approval_required', {
      ...buildNegotiationSummaryEvent(negotiation),
      targetRole: 'borrower',
      offer: newOffer
    });
  }

  const refreshed = await Negotiation.findById(negotiation._id)
    .populate('borrower', 'name avatar role trustTier')
    .populate('lender', 'name avatar role trustTier')
    .populate('equipment', 'title category pricePerDay deposit images location isAvailable')
    .populate('currentOffer');
  const offers = await NegotiationOffer.find({ negotiation: negotiation._id }).sort({ roundNumber: 1 }).lean();

  return {
    negotiation: refreshed,
    offer: newOffer,
    sanitized: sanitizeNegotiationForViewer(refreshed, offers, actorUser._id),
    deduplicated: false
  };
}

export async function postNegotiationHumanMessage({ actorUser, negotiationId, text, clientMessageId }) {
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
    throw negotiationError(`Negotiation is closed (${negotiation.status}).`, 409);
  }

  const recipientId =
    String(negotiation.borrower) === String(actorUser._id) ? negotiation.lender : negotiation.borrower;

  const savedMessage = await persistMessage({
    senderId: actorUser._id,
    recipientId,
    text,
    clientMessageId,
    negotiationId: negotiation._id,
    offerId: negotiation.currentOffer || null,
    messageType: 'human',
    agentIdentity: {
      actorType: 'human',
      agentLabel: String(negotiation.borrower) === String(actorUser._id) ? 'Borrower' : 'Lender',
      dispatchMode: 'human'
    }
  });

  negotiation.lastActivityAt = new Date();
  await negotiation.save();

  return savedMessage;
}
