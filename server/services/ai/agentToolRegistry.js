import mongoose from 'mongoose';
import Equipment from '../../models/Equipment.js';
import AgentExecutionLog from '../../models/AgentExecutionLog.js';
import Negotiation from '../../models/Negotiation.js';
import { searchEquipmentWithRAG, findBusyEquipmentIds } from './retrievalService.js';
import {
  evaluateOfferAgainstPolicy,
  loadEffectiveAgentConfig,
  sanitizeConfigForBorrower
} from './agentPolicyService.js';
import { getNegotiationForParticipant } from './negotiationService.js';
import { persistMessage } from '../../utils/messageService.js';
import { emitUserEvent } from '../../utils/realtime.js';

function toolError(message, statusCode = 400, code = 'TOOL_VALIDATION_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function assertObjectId(value, fieldName) {
  if (!value || !mongoose.Types.ObjectId.isValid(value)) {
    throw toolError(`Valid ${fieldName} is required.`, 400);
  }
  return String(value);
}

function assertVerifiedActor(actorUser) {
  if (!actorUser || !actorUser._id) {
    throw toolError('Authentication required for tool execution.', 401, 'UNAUTHORIZED');
  }
  if (actorUser.isSuspended === true || actorUser.trustTier === 'Suspended') {
    throw toolError('Suspended users cannot execute agent tools.', 403, 'ACCOUNT_SUSPENDED');
  }
  if (actorUser.isEmailVerified !== true) {
    throw toolError('Email verification is required to use AI agent tools.', 403, 'EMAIL_NOT_VERIFIED');
  }
}

function sanitizeSummaryText(text) {
  return String(text || '')
    .replace(/\b(?:minimumPrice|maxDiscountPercent|effectiveFloorPrice|internalNotes|api[-_ ]?key|secret)\b[^,.;]*/gi, '[REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 480);
}

async function checkEquipmentDateAvailability(equipment, effectivePublicConfig, startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw toolError('startDate and endDate must be valid dates with endDate >= startDate.', 400);
  }

  if (!equipment.isAvailable || equipment.moderationStatus === 'hidden') {
    return {
      available: false,
      reason: 'Listing is currently marked unavailable or hidden.',
      days: 0
    };
  }

  const days = Math.max(1, Math.ceil(Math.max(1, end.getTime() - start.getTime()) / 86400000));
  if (days < effectivePublicConfig.minRentalDays || days > effectivePublicConfig.maxRentalDays) {
    return {
      available: false,
      reason: `Rental duration (${days} days) is outside allowed range (${effectivePublicConfig.minRentalDays}–${effectivePublicConfig.maxRentalDays} days).`,
      days
    };
  }

  const busyIds = await findBusyEquipmentIds(start, end);
  if (busyIds.some((id) => String(id) === String(equipment._id))) {
    return {
      available: false,
      reason: 'Selected dates conflict with an approved or active booking.',
      days
    };
  }

  return {
    available: true,
    reason: 'Equipment is available for the requested dates.',
    days
  };
}

export const TOOL_DEFINITIONS = {
  // ---------------- BORROWER TOOLS ----------------
  searchEquipment: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Search available equipment via RAG semantic + geospatial + budget + date filters.',
    async handler({ actorUser, args = {} }) {
      const result = await searchEquipmentWithRAG({
        query: typeof args.query === 'string' ? args.query.slice(0, 500) : '',
        category: typeof args.category === 'string' ? args.category.slice(0, 80) : undefined,
        maxPrice: args.maxPrice,
        condition: typeof args.condition === 'string' ? args.condition.slice(0, 40) : undefined,
        startDate: args.startDate,
        endDate: args.endDate,
        lat: args.lat,
        lng: args.lng,
        radiusKm: args.radiusKm,
        excludeLender: actorUser._id,
        limit: args.limit ? Math.min(12, Math.max(1, Number(args.limit))) : 6
      });
      return {
        summary: `Searched inventory (${result.retrievalMode}); found ${result.items.length} eligible item(s).`,
        data: result
      };
    }
  },

  getEquipmentDetails: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Fetch public listing details and sanitized borrower-facing rental terms.',
    async handler({ args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findOne({
        _id: equipmentId,
        moderationStatus: { $ne: 'hidden' }
      })
        .populate('lender', 'name avatar trustTier rating location responseTime isSuspended')
        .lean();

      if (!equipment || equipment.lender?.isSuspended) {
        throw toolError('Equipment listing not found or unavailable.', 404);
      }

      const publicConfig = await loadEffectiveAgentConfig({
        lenderId: equipment.lender._id,
        equipmentId: equipment._id,
        includePrivate: false
      });

      return {
        summary: `Retrieved public details for equipment ${equipment._id}.`,
        data: {
          equipment: {
            _id: equipment._id,
            title: equipment.title,
            category: equipment.category,
            pricePerDay: equipment.pricePerDay,
            deposit: equipment.deposit,
            condition: equipment.condition,
            instantBook: equipment.instantBook,
            isAvailable: equipment.isAvailable,
            location: equipment.location,
            description: equipment.description,
            includedAccessories: equipment.includedAccessories || [],
            specs: equipment.specs || [],
            lender: {
              _id: equipment.lender._id,
              name: equipment.lender.name,
              trustTier: equipment.lender.trustTier,
              rating: equipment.lender.rating,
              responseTime: equipment.lender.responseTime,
              location: equipment.lender.location
            }
          },
          rentalTerms: publicConfig
        }
      };
    }
  },

  checkAvailability: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Check booking conflict and public rental duration rules for an equipment listing.',
    async handler({ args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findOne({
        _id: equipmentId,
        moderationStatus: { $ne: 'hidden' }
      }).lean();
      if (!equipment) {
        throw toolError('Equipment listing not found.', 404);
      }
      const privateConfig = await loadEffectiveAgentConfig({
        lenderId: equipment.lender,
        equipmentId: equipment._id,
        includePrivate: true
      });
      const publicConfig = sanitizeConfigForBorrower(privateConfig);
      const baseCheck = await checkEquipmentDateAvailability(equipment, publicConfig, args.startDate, args.endDate);

      if (baseCheck.available) {
        const start = new Date(args.startDate);
        const end = new Date(args.endDate);
        const blocked = (privateConfig.blockedDateRanges || []).some(
          (range) => start <= new Date(range.endDate) && end >= new Date(range.startDate)
        );
        if (blocked) {
          return {
            summary: `Checked availability for ${equipment._id}: blocked by lender calendar.`,
            data: {
              equipmentId: String(equipment._id),
              available: false,
              days: baseCheck.days,
              reason: 'Requested dates fall within lender unavailable dates.'
            }
          };
        }
      }

      return {
        summary: `Checked availability for ${equipment._id}: available=${baseCheck.available}.`,
        data: {
          equipmentId: String(equipment._id),
          ...baseCheck
        }
      };
    }
  },

  compareEquipment: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Compare up to 5 real MongoDB equipment listings across price, deposit, delivery, and specs.',
    async handler({ args = {} }) {
      if (!Array.isArray(args.equipmentIds) || args.equipmentIds.length === 0 || args.equipmentIds.length > 5) {
        throw toolError('equipmentIds must be a non-empty array of at most 5 equipment IDs.', 400);
      }
      const validIds = args.equipmentIds.map((id) => assertObjectId(id, 'equipmentId'));
      const items = await Equipment.find({
        _id: { $in: validIds },
        isAvailable: true,
        moderationStatus: { $ne: 'hidden' }
      })
        .populate('lender', 'name rating trustTier responseTime isSuspended')
        .lean();

      const rows = [];
      for (const eq of items) {
        if (!eq.lender || eq.lender.isSuspended) continue;
        const terms = await loadEffectiveAgentConfig({
          lenderId: eq.lender._id,
          equipmentId: eq._id,
          includePrivate: false
        });
        rows.push({
          equipmentId: String(eq._id),
          title: eq.title,
          category: eq.category,
          condition: eq.condition,
          pricePerDay: eq.pricePerDay,
          securityDeposit: terms.securityDeposit,
          deliveryAvailable: terms.deliveryAvailable,
          deliveryFee: terms.deliveryFee,
          negotiationEnabled: terms.negotiationEnabled,
          agentEnabled: terms.enabled,
          location: eq.location,
          lenderName: eq.lender.name,
          lenderRating: eq.lender.rating || 0,
          includedAccessoriesCount: (eq.includedAccessories || []).length
        });
      }

      rows.sort((a, b) => a.pricePerDay - b.pricePerDay);
      return {
        summary: `Compared ${rows.length} verified equipment listing(s).`,
        data: { comparison: rows }
      };
    }
  },

  findSuitableLenders: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Rank suitable lenders from retrieved real listings using distance, budget, and delivery preferences.',
    async handler({ actorUser, args = {} }) {
      const searchRes = await searchEquipmentWithRAG({
        query: typeof args.query === 'string' ? args.query.slice(0, 500) : '',
        category: args.category,
        maxPrice: args.maxPrice,
        startDate: args.startDate,
        endDate: args.endDate,
        lat: args.lat,
        lng: args.lng,
        radiusKm: args.radiusKm,
        excludeLender: actorUser._id,
        limit: 8
      });

      const candidates = [];
      for (const eq of searchRes.items) {
        const lenderId = eq.lender?._id || eq.lender;
        if (!lenderId) continue;
        const terms = await loadEffectiveAgentConfig({
          lenderId,
          equipmentId: eq._id,
          includePrivate: false
        });
        if (args.pickupMethod === 'delivery' && !terms.deliveryAvailable) continue;

        candidates.push({
          equipmentId: String(eq._id),
          equipmentTitle: eq.title,
          lenderId: String(lenderId),
          lenderName: eq.lender?.name || eq.lenderSnapshot?.name || 'Community Lender',
          lenderRating: eq.lender?.rating || eq.rating || 0,
          location: eq.location,
          ...(eq.distanceKm !== undefined ? { distanceKm: eq.distanceKm } : {}),
          listedPricePerDay: eq.pricePerDay,
          agentEnabled: terms.enabled,
          negotiationEnabled: terms.negotiationEnabled,
          pickupPreference: terms.pickupPreference,
          deliveryAvailable: terms.deliveryAvailable,
          deliveryFee: terms.deliveryFee,
          securityDeposit: terms.securityDeposit,
          retrievalScore: eq.retrievalScore
        });
      }

      return {
        summary: `Identified ${candidates.length} suitable lender option(s).`,
        data: {
          lenders: candidates,
          retrievalMode: searchRes.retrievalMode,
          ...(searchRes.disclosure ? { disclosure: searchRes.disclosure } : {})
        }
      };
    }
  },

  prepareRentalInquiry: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Build a structured, schema-validated rental inquiry preview without sending messages or creating bookings.',
    async handler({ actorUser, args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findOne({
        _id: equipmentId,
        isAvailable: true,
        moderationStatus: { $ne: 'hidden' }
      })
        .populate('lender', 'name isSuspended')
        .lean();

      if (!equipment || !equipment.lender || equipment.lender.isSuspended) {
        throw toolError('Equipment listing not found or unavailable.', 404);
      }
      if (String(equipment.lender._id) === String(actorUser._id)) {
        throw toolError('You cannot prepare a rental inquiry for your own listing.', 400);
      }

      const publicTerms = await loadEffectiveAgentConfig({
        lenderId: equipment.lender._id,
        equipmentId: equipment._id,
        includePrivate: false
      });

      const availability = await checkEquipmentDateAvailability(
        equipment,
        publicTerms,
        args.startDate,
        args.endDate
      );
      if (!availability.available) {
        throw toolError(availability.reason, 409, 'AVAILABILITY_CONFLICT');
      }

      const pickupMethod = args.pickupMethod || (publicTerms.pickupPreference === 'both' ? 'locker' : publicTerms.pickupPreference);
      if (!['locker', 'self_pickup', 'delivery'].includes(pickupMethod)) {
        throw toolError('pickupMethod must be locker, self_pickup, or delivery.', 400);
      }
      if (pickupMethod === 'delivery' && !publicTerms.deliveryAvailable) {
        throw toolError('Delivery is not enabled for this listing.', 400);
      }

      const proposedDailyPrice =
        args.proposedDailyPrice !== undefined && args.proposedDailyPrice !== null
          ? Number(args.proposedDailyPrice)
          : Number(equipment.pricePerDay);

      if (!Number.isFinite(proposedDailyPrice) || proposedDailyPrice <= 0) {
        throw toolError('proposedDailyPrice must be a positive finite number.', 400);
      }

      const deliveryFee = pickupMethod === 'delivery' ? Number(publicTerms.deliveryFee || 0) : 0;
      const estimatedRentalTotal = Math.round((proposedDailyPrice * availability.days + deliveryFee) * 100) / 100;

      return {
        summary: `Prepared structured rental inquiry preview for equipment ${equipment._id}.`,
        data: {
          inquiryPreview: {
            equipmentId: String(equipment._id),
            equipmentTitle: equipment.title,
            lenderId: String(equipment.lender._id),
            lenderName: equipment.lender.name,
            borrowerId: String(actorUser._id),
            startDate: new Date(args.startDate).toISOString(),
            endDate: new Date(args.endDate).toISOString(),
            rentalDays: availability.days,
            listedDailyPrice: equipment.pricePerDay,
            proposedDailyPrice,
            deliveryFee,
            securityDeposit: publicTerms.securityDeposit,
            estimatedRentalTotal,
            pickupMethod,
            requirementsSummary:
              typeof args.requirementsSummary === 'string'
                ? args.requirementsSummary.trim().slice(0, 500)
                : '',
            status: 'draft_ready_for_orchestration',
            messageDispatched: false
          }
        }
      };
    }
  },

  getNegotiationStatus: {
    agentScope: 'borrower_agent',
    allowedRoles: ['borrower', 'admin'],
    description: 'Inspect real MongoDB status and offers for an authorized negotiation.',
    async handler({ actorUser, args = {} }) {
      const negotiationId = assertObjectId(args.negotiationId, 'negotiationId');
      const { sanitized } = await getNegotiationForParticipant({
        negotiationId,
        userId: actorUser._id
      });
      return {
        summary: `Retrieved negotiation status for ${negotiationId}: ${sanitized.status}.`,
        data: { negotiation: sanitized }
      };
    }
  },

  // ---------------- LENDER TOOLS ----------------
  getOwnEquipmentDetails: {
    agentScope: 'lender_agent',
    allowedRoles: ['lender', 'admin'],
    description: 'Load details for an equipment listing owned by the authenticated lender.',
    async handler({ actorUser, args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findById(equipmentId).lean();
      if (!equipment) {
        throw toolError('Equipment listing not found.', 404);
      }
      if (String(equipment.lender) !== String(actorUser._id) && actorUser.role !== 'admin') {
        throw toolError('Forbidden: You can only inspect your own equipment via lender tools.', 403, 'FORBIDDEN');
      }
      return {
        summary: `Loaded owner equipment details for ${equipment._id}.`,
        data: { equipment }
      };
    }
  },

  getOwnAgentConfiguration: {
    agentScope: 'lender_agent',
    allowedRoles: ['lender', 'admin'],
    description: 'Load effective lender AI agent configuration (including private rules for owner only).',
    async handler({ actorUser, args = {} }) {
      const equipmentId = args.equipmentId ? assertObjectId(args.equipmentId, 'equipmentId') : null;
      const config = await loadEffectiveAgentConfig({
        lenderId: actorUser._id,
        equipmentId,
        includePrivate: true
      });
      return {
        summary: `Loaded lender agent configuration${equipmentId ? ` for equipment ${equipmentId}` : ' (default)'}.`,
        data: { configuration: config }
      };
    }
  },

  checkOwnEquipmentAvailability: {
    agentScope: 'lender_agent',
    allowedRoles: ['lender', 'admin'],
    description: 'Verify lender-owned equipment availability against Bookings and blockedDateRanges.',
    async handler({ actorUser, args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findById(equipmentId).lean();
      if (!equipment) {
        throw toolError('Equipment listing not found.', 404);
      }
      if (String(equipment.lender) !== String(actorUser._id) && actorUser.role !== 'admin') {
        throw toolError('Forbidden: You do not own this equipment listing.', 403, 'FORBIDDEN');
      }
      const config = await loadEffectiveAgentConfig({
        lenderId: equipment.lender,
        equipmentId: equipment._id,
        includePrivate: true
      });
      const check = await checkEquipmentDateAvailability(equipment, config, args.startDate, args.endDate);
      const start = new Date(args.startDate);
      const end = new Date(args.endDate);
      const blocked = (config.blockedDateRanges || []).find(
        (range) => start <= new Date(range.endDate) && end >= new Date(range.startDate)
      );
      if (blocked) {
        return {
          summary: `Availability checked for owner equipment ${equipment._id}: blocked.`,
          data: {
            equipmentId: String(equipment._id),
            available: false,
            days: check.days,
            reason: blocked.reason || 'Dates overlap blockedDateRanges.'
          }
        };
      }
      return {
        summary: `Availability checked for owner equipment ${equipment._id}: available=${check.available}.`,
        data: { equipmentId: String(equipment._id), ...check }
      };
    }
  },

  validateOfferAgainstPolicy: {
    agentScope: 'lender_agent',
    allowedRoles: ['lender', 'admin'],
    description: 'Deterministically validate an offer against lender minimum price, discount, duration & mode rules.',
    async handler({ actorUser, args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findById(equipmentId).lean();
      if (!equipment) {
        throw toolError('Equipment listing not found.', 404);
      }
      if (String(equipment.lender) !== String(actorUser._id) && actorUser.role !== 'admin') {
        throw toolError('Forbidden: Cannot evaluate policy for another lender listing.', 403, 'FORBIDDEN');
      }
      const config = await loadEffectiveAgentConfig({
        lenderId: equipment.lender,
        equipmentId: equipment._id,
        includePrivate: true
      });
      const evaluation = evaluateOfferAgainstPolicy({
        effectiveConfig: config,
        proposedDailyPrice: args.proposedDailyPrice,
        startDate: args.startDate,
        endDate: args.endDate,
        pickupMethod: args.pickupMethod || 'locker',
        roundNumber: args.roundNumber ? Number(args.roundNumber) : 1
      });
      return {
        summary: `Evaluated offer for ${equipment._id}: decision=${evaluation.decision}.`,
        actionStatus: evaluation.allowed
          ? evaluation.requiresLenderApproval
            ? 'awaiting_approval'
            : 'executed'
          : 'blocked_by_policy',
        data: { evaluation }
      };
    }
  },

  prepareCounterOffer: {
    agentScope: 'lender_agent',
    allowedRoles: ['lender', 'admin'],
    description: 'Validate and prepare an authoritative counter-offer aligned with lender pricing rules.',
    async handler({ actorUser, args = {} }) {
      const equipmentId = assertObjectId(args.equipmentId, 'equipmentId');
      const equipment = await Equipment.findById(equipmentId).lean();
      if (!equipment) {
        throw toolError('Equipment listing not found.', 404);
      }
      if (String(equipment.lender) !== String(actorUser._id) && actorUser.role !== 'admin') {
        throw toolError('Forbidden: Cannot prepare counter-offer for another lender listing.', 403, 'FORBIDDEN');
      }
      const config = await loadEffectiveAgentConfig({
        lenderId: equipment.lender,
        equipmentId: equipment._id,
        includePrivate: true
      });
      const counterPrice = Number(args.counterDailyPrice);
      if (!Number.isFinite(counterPrice) || counterPrice <= 0) {
        throw toolError('counterDailyPrice must be a positive finite number.', 400);
      }

      const evaluation = evaluateOfferAgainstPolicy({
        effectiveConfig: config,
        proposedDailyPrice: counterPrice,
        startDate: args.startDate,
        endDate: args.endDate,
        pickupMethod: args.pickupMethod || 'locker',
        roundNumber: args.roundNumber ? Number(args.roundNumber) : 1
      });

      if (!evaluation.allowed) {
        return {
          summary: `Blocked counter-offer for ${equipment._id}: ${evaluation.decision}.`,
          actionStatus: 'blocked_by_policy',
          data: {
            acceptedByPolicy: false,
            evaluation
          }
        };
      }

      return {
        summary: `Prepared policy-compliant counter-offer for ${equipment._id} at ₹${counterPrice}/day.`,
        actionStatus: evaluation.requiresLenderApproval ? 'awaiting_approval' : 'executed',
        data: {
          acceptedByPolicy: true,
          counterOffer: {
            equipmentId: String(equipment._id),
            dailyPrice: counterPrice,
            securityDeposit: config.securityDeposit,
            deliveryFee: evaluation.deliveryFee,
            requiresLenderApproval: config.mode === 'manual',
            mode: config.mode,
            messageDispatched: false
          }
        }
      };
    }
  },

  // ---------------- ORCHESTRATOR TOOLS ----------------
  enforceNegotiationPolicy: {
    agentScope: 'orchestrator',
    allowedRoles: ['borrower', 'lender', 'admin'],
    description: 'Server-authoritative check validating a negotiation offer against lender policy.',
    async handler({ args = {} }) {
      const negotiationId = assertObjectId(args.negotiationId, 'negotiationId');
      const neg = await Negotiation.findById(negotiationId).lean();
      if (!neg) throw toolError('Negotiation not found.', 404);
      const config = await loadEffectiveAgentConfig({
        lenderId: neg.lender,
        equipmentId: neg.equipment,
        includePrivate: true
      });
      const evaluation = evaluateOfferAgainstPolicy({
        effectiveConfig: config,
        proposedDailyPrice: args.dailyPrice,
        startDate: neg.startDate,
        endDate: neg.endDate,
        pickupMethod: args.pickupMethod || neg.pickupMethod,
        roundNumber: neg.roundCount + 1
      });
      return {
        summary: `Enforced policy on negotiation ${negotiationId}: ${evaluation.decision}.`,
        actionStatus: evaluation.allowed ? 'executed' : 'blocked_by_policy',
        data: { decision: evaluation.decision, allowed: evaluation.allowed, borrowerSafeReason: evaluation.borrowerSafeReason }
      };
    }
  },

  persistAgentMessage: {
    agentScope: 'orchestrator',
    allowedRoles: ['borrower', 'lender', 'admin'],
    description: 'Persist an authorized negotiation agent message in MongoDB Message history.',
    async handler({ actorUser, args = {} }) {
      const negotiationId = assertObjectId(args.negotiationId, 'negotiationId');
      const neg = await Negotiation.findById(negotiationId).lean();
      if (!neg) throw toolError('Negotiation not found.', 404);
      if (String(neg.borrower) !== String(actorUser._id) && String(neg.lender) !== String(actorUser._id)) {
        throw toolError('Forbidden: Not a negotiation participant.', 403, 'FORBIDDEN');
      }
      const recipientId = String(neg.borrower) === String(actorUser._id) ? neg.lender : neg.borrower;
      const saved = await persistMessage({
        senderId: actorUser._id,
        recipientId,
        text: args.text,
        negotiationId: neg._id,
        messageType: args.messageType || 'agent_message',
        agentIdentity: args.agentIdentity
      });
      return {
        summary: `Persisted agent message on negotiation ${negotiationId}.`,
        data: { message: saved }
      };
    }
  },

  requestHumanApproval: {
    agentScope: 'orchestrator',
    allowedRoles: ['borrower', 'lender', 'admin'],
    description: 'Emit explicit approval request to an authorized negotiation participant.',
    async handler({ actorUser, args = {} }) {
      const negotiationId = assertObjectId(args.negotiationId, 'negotiationId');
      const neg = await Negotiation.findById(negotiationId).lean();
      if (!neg) throw toolError('Negotiation not found.', 404);
      if (String(neg.borrower) !== String(actorUser._id) && String(neg.lender) !== String(actorUser._id)) {
        throw toolError('Forbidden: Not a negotiation participant.', 403, 'FORBIDDEN');
      }
      const targetUserId = args.targetRole === 'lender' ? neg.lender : neg.borrower;
      emitUserEvent(targetUserId, 'agent:approval_required', {
        negotiationId: String(neg._id),
        status: neg.status,
        targetRole: args.targetRole || 'borrower'
      });
      return {
        summary: `Requested human approval for negotiation ${negotiationId}.`,
        actionStatus: 'awaiting_approval',
        data: { requested: true }
      };
    }
  }
};

export async function executeAgentTool({ actorUser, agentIdentity, toolName, args = {} }) {
  const startedAt = Date.now();
  assertVerifiedActor(actorUser);

  const def = TOOL_DEFINITIONS[toolName];
  if (!def) {
    throw toolError(`Unsupported or unauthorized tool: ${toolName}`, 400, 'UNKNOWN_TOOL');
  }
  if (agentIdentity && def.agentScope !== agentIdentity) {
    throw toolError(
      `Tool "${toolName}" cannot be executed by agent "${agentIdentity}".`,
      403,
      'TOOL_SCOPE_VIOLATION'
    );
  }
  if (!def.allowedRoles.includes(actorUser.role)) {
    throw toolError(
      `Role "${actorUser.role}" is not permitted to invoke tool "${toolName}".`,
      403,
      'ROLE_FORBIDDEN'
    );
  }

  const equipmentId =
    args?.equipmentId && mongoose.Types.ObjectId.isValid(args.equipmentId) ? args.equipmentId : null;
  const lenderId = def.agentScope === 'lender_agent' ? actorUser._id : null;

  try {
    const result = await def.handler({ actorUser, args });
    await AgentExecutionLog.create({
      user: actorUser._id,
      lender: lenderId,
      equipment: equipmentId,
      agentIdentity: def.agentScope,
      toolName,
      actionStatus: result.actionStatus || 'executed',
      summary: sanitizeSummaryText(result.summary),
      latencyMs: Math.max(0, Date.now() - startedAt)
    }).catch(() => {});

    return result.data;
  } catch (err) {
    await AgentExecutionLog.create({
      user: actorUser._id,
      lender: lenderId,
      equipment: equipmentId,
      agentIdentity: def.agentScope,
      toolName,
      actionStatus: err.statusCode === 403 ? 'blocked_by_policy' : 'failed',
      summary: sanitizeSummaryText(err.message),
      errorCode: err.code || 'TOOL_ERROR',
      latencyMs: Math.max(0, Date.now() - startedAt)
    }).catch(() => {});
    throw err;
  }
}

export function listToolsForRole(role) {
  return Object.entries(TOOL_DEFINITIONS)
    .filter(([, def]) => def.allowedRoles.includes(role))
    .map(([name, def]) => ({
      name,
      agentScope: def.agentScope,
      description: def.description
    }));
}
