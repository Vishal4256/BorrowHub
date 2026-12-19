import mongoose from 'mongoose';
import AgentConfiguration from '../../models/AgentConfiguration.js';
import Equipment from '../../models/Equipment.js';

const VALID_MODES = ['manual', 'assisted', 'autonomous'];
const VALID_PICKUP_PREFS = ['locker', 'self_pickup', 'delivery', 'both'];
const VALID_TONES = ['professional', 'friendly', 'concise'];

function policyError(message, statusCode = 400, code = 'POLICY_VALIDATION_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export function computeEffectiveFloorPrice({ listedPrice, minimumPrice, maxDiscountPercent, negotiationEnabled }) {
  const safeListed = Math.max(0, Number(listedPrice || 0));
  if (!negotiationEnabled) {
    return safeListed;
  }

  const clampedDiscount = Math.min(80, Math.max(0, Number(maxDiscountPercent || 0)));
  const discountFloor = Math.round(safeListed * (1 - clampedDiscount / 100) * 100) / 100;
  const hasExplicitMin = minimumPrice !== null && minimumPrice !== undefined && Number.isFinite(Number(minimumPrice));

  if (!hasExplicitMin) {
    return clampedDiscount > 0 ? discountFloor : safeListed;
  }

  const explicitMin = Math.min(safeListed, Math.max(0, Number(minimumPrice)));
  return Math.max(explicitMin, discountFloor);
}

/**
 * Loads effective lender agent configuration (default + equipment override).
 * Strips private fields unless includePrivate=true (for owner/policy-engine use ONLY).
 */
export async function loadEffectiveAgentConfig({ lenderId, equipmentId = null, includePrivate = false }) {
  if (!lenderId || !mongoose.Types.ObjectId.isValid(lenderId)) {
    throw policyError('A valid lenderId is required.', 400);
  }

  let equipment = null;
  if (equipmentId) {
    if (!mongoose.Types.ObjectId.isValid(equipmentId)) {
      throw policyError('Invalid equipmentId.', 400);
    }
    equipment = await Equipment.findById(equipmentId).lean();
    if (!equipment) {
      throw policyError('Equipment listing not found.', 404);
    }
    if (String(equipment.lender) !== String(lenderId)) {
      throw policyError('Equipment does not belong to the specified lender.', 403, 'FORBIDDEN');
    }
  }

  const selectFields = includePrivate ? '+minimumPrice +maxDiscountPercent +internalNotes' : '';

  const [defaultConfig, overrideConfig] = await Promise.all([
    AgentConfiguration.findOne({ user: lenderId, equipment: null }).select(selectFields).lean(),
    equipmentId
      ? AgentConfiguration.findOne({ user: lenderId, equipment: equipmentId }).select(selectFields).lean()
      : Promise.resolve(null)
  ]);

  const base = defaultConfig || {};
  const over = overrideConfig || {};

  const listedPrice =
    equipment?.pricePerDay !== undefined
      ? Number(equipment.pricePerDay)
      : over.listedPrice ?? base.listedPrice ?? null;

  const securityDeposit =
    over.securityDeposit !== null && over.securityDeposit !== undefined
      ? Number(over.securityDeposit)
      : base.securityDeposit !== null && base.securityDeposit !== undefined
        ? Number(base.securityDeposit)
        : Number(equipment?.deposit || 0);

  const merged = {
    _id: over._id || base._id || null,
    user: String(lenderId),
    equipment: equipmentId ? String(equipmentId) : null,
    isDefaultFallback: !overrideConfig,
    enabled: over.enabled ?? base.enabled ?? false,
    mode: over.mode ?? base.mode ?? 'manual',
    listedPrice,
    negotiationEnabled: over.negotiationEnabled ?? base.negotiationEnabled ?? false,
    autoResponseEnabled: over.autoResponseEnabled ?? base.autoResponseEnabled ?? false,
    autoAcceptWithinPolicy: over.autoAcceptWithinPolicy ?? base.autoAcceptWithinPolicy ?? false,
    minRentalDays: over.minRentalDays ?? base.minRentalDays ?? 1,
    maxRentalDays: over.maxRentalDays ?? base.maxRentalDays ?? 30,
    blockedDateRanges: overrideConfig?.blockedDateRanges?.length
      ? overrideConfig.blockedDateRanges
      : base.blockedDateRanges || [],
    pickupPreference: over.pickupPreference ?? base.pickupPreference ?? 'locker',
    deliveryAvailable: over.deliveryAvailable ?? base.deliveryAvailable ?? false,
    deliveryFee: Number(over.deliveryFee ?? base.deliveryFee ?? 0),
    securityDeposit,
    cancellationPolicy:
      over.cancellationPolicy ?? base.cancellationPolicy ?? 'Standard cancellation prior to pickup.',
    specialConditions: over.specialConditions ?? base.specialConditions ?? '',
    maxNegotiationRounds: over.maxNegotiationRounds ?? base.maxNegotiationRounds ?? 4,
    responsePreferences: {
      tone: over.responsePreferences?.tone ?? base.responsePreferences?.tone ?? 'professional',
      includeDeliveryInfo:
        over.responsePreferences?.includeDeliveryInfo ?? base.responsePreferences?.includeDeliveryInfo ?? true
    }
  };

  if (includePrivate) {
    const rawMin = over.minimumPrice !== undefined ? over.minimumPrice : base.minimumPrice;
    const rawDiscount = over.maxDiscountPercent !== undefined ? over.maxDiscountPercent : base.maxDiscountPercent;
    merged.minimumPrice = rawMin === undefined ? null : rawMin;
    merged.maxDiscountPercent = Number(rawDiscount ?? 0);
    merged.internalNotes = over.internalNotes ?? base.internalNotes ?? '';
    merged.effectiveFloorPrice = computeEffectiveFloorPrice({
      listedPrice: merged.listedPrice,
      minimumPrice: merged.minimumPrice,
      maxDiscountPercent: merged.maxDiscountPercent,
      negotiationEnabled: merged.negotiationEnabled
    });
    return merged;
  }

  return sanitizeConfigForBorrower(merged);
}

/**
 * Strips ALL private lender rules before returning data to borrowers, RAG, or public logs.
 */
export function sanitizeConfigForBorrower(config = {}) {
  return {
    equipment: config.equipment ? String(config.equipment) : null,
    enabled: Boolean(config.enabled),
    listedPrice: Number(config.listedPrice || 0),
    negotiationEnabled: Boolean(config.negotiationEnabled),
    minRentalDays: Number(config.minRentalDays || 1),
    maxRentalDays: Number(config.maxRentalDays || 30),
    pickupPreference: config.pickupPreference || 'locker',
    deliveryAvailable: Boolean(config.deliveryAvailable),
    deliveryFee: config.deliveryAvailable ? Number(config.deliveryFee || 0) : 0,
    securityDeposit: Number(config.securityDeposit || 0),
    cancellationPolicy: config.cancellationPolicy || '',
    specialConditions: config.specialConditions || '',
    maxNegotiationRounds: Number(config.maxNegotiationRounds || 4)
  };
}

export function validateAndNormalizeConfigPayload(payload = {}, existingListedPrice = null) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw policyError('Configuration payload must be an object.', 400);
  }

  const update = {};

  if (payload.enabled !== undefined) {
    if (typeof payload.enabled !== 'boolean') throw policyError('enabled must be a boolean.');
    update.enabled = payload.enabled;
  }

  if (payload.mode !== undefined) {
    if (!VALID_MODES.includes(payload.mode)) {
      throw policyError(`mode must be one of: ${VALID_MODES.join(', ')}.`);
    }
    update.mode = payload.mode;
  }

  if (payload.listedPrice !== undefined && payload.listedPrice !== null) {
    const val = Number(payload.listedPrice);
    if (!Number.isFinite(val) || val < 0) {
      throw policyError('listedPrice must be a non-negative finite number.');
    }
    update.listedPrice = val;
  }

  const effectiveListed =
    update.listedPrice !== undefined && update.listedPrice !== null
      ? update.listedPrice
      : existingListedPrice !== null && existingListedPrice !== undefined
        ? Number(existingListedPrice)
        : null;

  if (payload.minimumPrice !== undefined) {
    if (payload.minimumPrice === null) {
      update.minimumPrice = null;
    } else {
      const minVal = Number(payload.minimumPrice);
      if (!Number.isFinite(minVal) || minVal < 0) {
        throw policyError('minimumPrice must be a non-negative finite number.');
      }
      if (effectiveListed !== null && minVal > effectiveListed) {
        throw policyError('minimumPrice cannot exceed listedPrice.');
      }
      update.minimumPrice = minVal;
    }
  }

  if (payload.maxDiscountPercent !== undefined) {
    const disc = Number(payload.maxDiscountPercent);
    if (!Number.isFinite(disc) || disc < 0 || disc > 80) {
      throw policyError('maxDiscountPercent must be between 0 and 80.');
    }
    update.maxDiscountPercent = disc;
  }

  for (const boolField of ['negotiationEnabled', 'autoResponseEnabled', 'autoAcceptWithinPolicy', 'deliveryAvailable']) {
    if (payload[boolField] !== undefined) {
      if (typeof payload[boolField] !== 'boolean') {
        throw policyError(`${boolField} must be a boolean.`);
      }
      update[boolField] = payload[boolField];
    }
  }

  if (payload.minRentalDays !== undefined) {
    const val = Number(payload.minRentalDays);
    if (!Number.isInteger(val) || val < 1 || val > 365) {
      throw policyError('minRentalDays must be an integer between 1 and 365.');
    }
    update.minRentalDays = val;
  }

  if (payload.maxRentalDays !== undefined) {
    const val = Number(payload.maxRentalDays);
    if (!Number.isInteger(val) || val < 1 || val > 365) {
      throw policyError('maxRentalDays must be an integer between 1 and 365.');
    }
    update.maxRentalDays = val;
  }

  if (
    update.minRentalDays !== undefined &&
    update.maxRentalDays !== undefined &&
    update.minRentalDays > update.maxRentalDays
  ) {
    throw policyError('minRentalDays cannot exceed maxRentalDays.');
  }

  if (payload.blockedDateRanges !== undefined) {
    if (!Array.isArray(payload.blockedDateRanges) || payload.blockedDateRanges.length > 50) {
      throw policyError('blockedDateRanges must be an array of at most 50 ranges.');
    }
    update.blockedDateRanges = payload.blockedDateRanges.map((range) => {
      const startDate = new Date(range?.startDate);
      const endDate = new Date(range?.endDate);
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
        throw policyError('Each blocked date range requires valid startDate <= endDate.');
      }
      return {
        startDate,
        endDate,
        reason: typeof range?.reason === 'string' ? range.reason.trim().slice(0, 200) : ''
      };
    });
  }

  if (payload.pickupPreference !== undefined) {
    if (!VALID_PICKUP_PREFS.includes(payload.pickupPreference)) {
      throw policyError(`pickupPreference must be one of: ${VALID_PICKUP_PREFS.join(', ')}.`);
    }
    update.pickupPreference = payload.pickupPreference;
  }

  if (payload.deliveryFee !== undefined) {
    const fee = Number(payload.deliveryFee);
    if (!Number.isFinite(fee) || fee < 0) {
      throw policyError('deliveryFee must be a non-negative finite number.');
    }
    update.deliveryFee = fee;
  }

  if (payload.securityDeposit !== undefined) {
    if (payload.securityDeposit === null) {
      update.securityDeposit = null;
    } else {
      const dep = Number(payload.securityDeposit);
      if (!Number.isFinite(dep) || dep < 0) {
        throw policyError('securityDeposit must be a non-negative finite number.');
      }
      update.securityDeposit = dep;
    }
  }

  if (payload.cancellationPolicy !== undefined) {
    if (typeof payload.cancellationPolicy !== 'string' || payload.cancellationPolicy.trim().length > 500) {
      throw policyError('cancellationPolicy must be a string of at most 500 characters.');
    }
    update.cancellationPolicy = payload.cancellationPolicy.trim();
  }

  if (payload.specialConditions !== undefined) {
    if (typeof payload.specialConditions !== 'string' || payload.specialConditions.trim().length > 1000) {
      throw policyError('specialConditions must be a string of at most 1000 characters.');
    }
    update.specialConditions = payload.specialConditions.trim();
  }

  if (payload.internalNotes !== undefined) {
    if (typeof payload.internalNotes !== 'string' || payload.internalNotes.trim().length > 1000) {
      throw policyError('internalNotes must be a string of at most 1000 characters.');
    }
    update.internalNotes = payload.internalNotes.trim();
  }

  if (payload.maxNegotiationRounds !== undefined) {
    const rounds = Number(payload.maxNegotiationRounds);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) {
      throw policyError('maxNegotiationRounds must be an integer between 1 and 10.');
    }
    update.maxNegotiationRounds = rounds;
  }

  if (payload.responsePreferences !== undefined) {
    if (!payload.responsePreferences || typeof payload.responsePreferences !== 'object') {
      throw policyError('responsePreferences must be an object.');
    }
    const nextPrefs = {};
    if (payload.responsePreferences.tone !== undefined) {
      if (!VALID_TONES.includes(payload.responsePreferences.tone)) {
        throw policyError(`responsePreferences.tone must be one of: ${VALID_TONES.join(', ')}.`);
      }
      nextPrefs.tone = payload.responsePreferences.tone;
    }
    if (payload.responsePreferences.includeDeliveryInfo !== undefined) {
      nextPrefs.includeDeliveryInfo = Boolean(payload.responsePreferences.includeDeliveryInfo);
    }
    update.responsePreferences = nextPrefs;
  }

  return update;
}

/**
 * Deterministic backend authority for mode permissions.
 */
export function evaluateModePermission(effectiveConfig, actionType = 'accept_offer') {
  if (!effectiveConfig?.enabled) {
    return {
      allowed: false,
      canAutoSend: false,
      canAutoAccept: false,
      requiresLenderApproval: true,
      mode: effectiveConfig?.mode || 'manual',
      reason: 'Lender AI agent is disabled.'
    };
  }

  const mode = effectiveConfig.mode || 'manual';

  if (mode === 'manual') {
    return {
      allowed: true,
      canAutoSend: false,
      canAutoAccept: false,
      requiresLenderApproval: true,
      mode,
      reason: 'Manual mode requires explicit lender approval for every agent response.'
    };
  }

  if (mode === 'assisted') {
    const isRoutine = actionType === 'routine_reply' || actionType === 'counter_offer';
    return {
      allowed: true,
      canAutoSend: isRoutine && Boolean(effectiveConfig.autoResponseEnabled),
      canAutoAccept: false,
      requiresLenderApproval: actionType === 'accept_offer' || !effectiveConfig.autoResponseEnabled,
      mode,
      reason:
        actionType === 'accept_offer'
          ? 'Assisted mode requires lender approval before final offer acceptance.'
          : 'Assisted mode permits routine/counter responses within policy bounds.'
    };
  }

  // Autonomous mode: strictly gated by explicit opt-in flags + backend policy check
  const canAutoSend = Boolean(effectiveConfig.autoResponseEnabled);
  const canAutoAccept = Boolean(effectiveConfig.autoResponseEnabled && effectiveConfig.autoAcceptWithinPolicy);

  return {
    allowed: true,
    canAutoSend,
    canAutoAccept,
    requiresLenderApproval: actionType === 'accept_offer' ? !canAutoAccept : !canAutoSend,
    mode: 'autonomous',
    reason: canAutoAccept
      ? 'Autonomous mode explicitly enabled within verified policy bounds.'
      : 'Autonomous mode requires lender approval when auto-accept or auto-response is off.'
  };
}

/**
 * Deterministic Lender Policy Engine.
 * Evaluates a proposed rental offer against pricing floors, discounts, duration,
 * blocked dates, pickup/delivery rules, round limits, and agent mode.
 * Never leaks private minimumPrice or maxDiscountPercent in borrowerSafeDecision.
 */
export function evaluateOfferAgainstPolicy({
  effectiveConfig,
  proposedDailyPrice,
  startDate,
  endDate,
  pickupMethod = 'locker',
  roundNumber = 1
}) {
  if (!effectiveConfig) {
    throw policyError('Effective lender agent configuration is required.', 500);
  }

  if (!effectiveConfig.enabled) {
    return {
      allowed: false,
      decision: 'agent_disabled',
      requiresLenderApproval: true,
      canAutoExecute: false,
      borrowerSafeReason: 'The lender AI agent is not enabled for this listing. Manual lender review is required.',
      ownerPrivateReason: 'Lender agent is currently disabled.'
    };
  }

  const parsedPrice = Number(proposedDailyPrice);
  if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    throw policyError('proposedDailyPrice must be a non-negative finite number.', 400);
  }

  if (roundNumber > Number(effectiveConfig.maxNegotiationRounds || 4)) {
    return {
      allowed: false,
      decision: 'round_limit_exceeded',
      requiresLenderApproval: true,
      canAutoExecute: false,
      borrowerSafeReason: 'Maximum negotiation rounds reached. Human approval or closure is required.',
      ownerPrivateReason: `Round ${roundNumber} exceeds maxNegotiationRounds (${effectiveConfig.maxNegotiationRounds}).`
    };
  }

  // Validate pickup / delivery constraint
  if (pickupMethod === 'delivery' && !effectiveConfig.deliveryAvailable) {
    return {
      allowed: false,
      decision: 'delivery_unavailable',
      requiresLenderApproval: true,
      canAutoExecute: false,
      borrowerSafeReason: 'Delivery is not offered for this listing. Please select locker or self pickup.',
      ownerPrivateReason: 'Borrower requested delivery, which is disabled in lender config.'
    };
  }

  if (
    pickupMethod &&
    effectiveConfig.pickupPreference &&
    effectiveConfig.pickupPreference !== 'both' &&
    effectiveConfig.pickupPreference !== pickupMethod &&
    !(pickupMethod === 'delivery' && effectiveConfig.deliveryAvailable)
  ) {
    return {
      allowed: false,
      decision: 'pickup_method_mismatch',
      requiresLenderApproval: true,
      canAutoExecute: false,
      borrowerSafeReason: `This listing prefers ${effectiveConfig.pickupPreference} handover.`,
      ownerPrivateReason: `Requested pickupMethod "${pickupMethod}" conflicts with "${effectiveConfig.pickupPreference}".`
    };
  }

  // Validate duration & blocked dates if dates provided
  let rentalDays = null;
  if (startDate && endDate) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      throw policyError('Invalid rental startDate or endDate.', 400);
    }
    rentalDays = Math.max(1, Math.ceil(Math.max(1, end.getTime() - start.getTime()) / 86400000));

    if (rentalDays < effectiveConfig.minRentalDays || rentalDays > effectiveConfig.maxRentalDays) {
      return {
        allowed: false,
        decision: 'duration_out_of_policy',
        requiresLenderApproval: true,
        canAutoExecute: false,
        rentalDays,
        borrowerSafeReason: `Rental duration (${rentalDays} days) must be between ${effectiveConfig.minRentalDays} and ${effectiveConfig.maxRentalDays} days.`,
        ownerPrivateReason: `Duration ${rentalDays}d outside [${effectiveConfig.minRentalDays}, ${effectiveConfig.maxRentalDays}].`
      };
    }

    const blockedOverlap = (effectiveConfig.blockedDateRanges || []).find((range) => {
      const bStart = new Date(range.startDate);
      const bEnd = new Date(range.endDate);
      return start <= bEnd && end >= bStart;
    });

    if (blockedOverlap) {
      return {
        allowed: false,
        decision: 'blocked_dates',
        requiresLenderApproval: true,
        canAutoExecute: false,
        rentalDays,
        borrowerSafeReason: 'Requested rental dates overlap with dates blocked by the lender.',
        ownerPrivateReason: `Dates overlap blocked range (${blockedOverlap.reason || 'unavailability'}).`
      };
    }
  }

  const listedPrice = Number(effectiveConfig.listedPrice || 0);
  const floorPrice =
    effectiveConfig.effectiveFloorPrice !== undefined
      ? Number(effectiveConfig.effectiveFloorPrice)
      : computeEffectiveFloorPrice(effectiveConfig);

  // If negotiation is disabled, only >= listedPrice passes
  if (!effectiveConfig.negotiationEnabled && parsedPrice < listedPrice) {
    const modeCheck = evaluateModePermission(effectiveConfig, 'counter_offer');
    return {
      allowed: false,
      decision: 'counter_offer',
      suggestedCounterPrice: listedPrice,
      requiresLenderApproval: modeCheck.requiresLenderApproval,
      canAutoExecute: modeCheck.canAutoSend,
      rentalDays,
      deliveryFee: pickupMethod === 'delivery' ? Number(effectiveConfig.deliveryFee || 0) : 0,
      securityDeposit: Number(effectiveConfig.securityDeposit || 0),
      borrowerSafeReason: `Price negotiation is not enabled for this listing. Current listed rate is ₹${listedPrice}/day.`,
      ownerPrivateReason: `Offer ₹${parsedPrice}/day rejected because negotiationEnabled is false (listed ₹${listedPrice}).`
    };
  }

  // Enforce private floor (minimumPrice + maxDiscountPercent)
  if (parsedPrice < floorPrice) {
    const suggestedCounter = Math.min(
      listedPrice,
      Math.max(floorPrice, Math.round((listedPrice + floorPrice) / 2))
    );
    const modeCheck = evaluateModePermission(effectiveConfig, 'counter_offer');
    return {
      allowed: false,
      decision: 'counter_offer',
      suggestedCounterPrice: suggestedCounter,
      requiresLenderApproval: modeCheck.requiresLenderApproval,
      canAutoExecute: modeCheck.canAutoSend,
      rentalDays,
      deliveryFee: pickupMethod === 'delivery' ? Number(effectiveConfig.deliveryFee || 0) : 0,
      securityDeposit: Number(effectiveConfig.securityDeposit || 0),
      borrowerSafeReason: `Unable to accept ₹${parsedPrice}/day. I can propose a counter-offer of ₹${suggestedCounter}/day.`,
      ownerPrivateReason: `Offer ₹${parsedPrice}/day is below effective floor ₹${floorPrice}/day (listed ₹${listedPrice}/day).`
    };
  }

  // Within lender price floor and all constraints -> evaluate mode permission for acceptance
  const acceptMode = evaluateModePermission(effectiveConfig, 'accept_offer');
  const acceptedRate = listedPrice > 0 ? Math.min(parsedPrice, listedPrice) : parsedPrice;

  return {
    allowed: true,
    decision: acceptMode.canAutoAccept ? 'accept_within_policy' : 'awaiting_lender_approval',
    acceptedDailyPrice: acceptedRate,
    requiresLenderApproval: acceptMode.requiresLenderApproval,
    canAutoExecute: acceptMode.canAutoAccept,
    rentalDays,
    deliveryFee: pickupMethod === 'delivery' ? Number(effectiveConfig.deliveryFee || 0) : 0,
    securityDeposit: Number(effectiveConfig.securityDeposit || 0),
    borrowerSafeReason: acceptMode.canAutoAccept
      ? `Offer of ₹${acceptedRate}/day meets rental terms and is ready for confirmation.`
      : `Offer of ₹${acceptedRate}/day meets initial criteria and awaits lender approval.`,
    ownerPrivateReason: `Offer ₹${acceptedRate}/day >= floor ₹${floorPrice}/day; mode=${effectiveConfig.mode}, autoAccept=${acceptMode.canAutoAccept}.`
  };
}
