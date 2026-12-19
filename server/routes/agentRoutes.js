import express from 'express';
import mongoose from 'mongoose';
import AgentConfiguration from '../models/AgentConfiguration.js';
import AgentExecutionLog from '../models/AgentExecutionLog.js';
import Equipment from '../models/Equipment.js';
import { protect, requireVerifiedEmail } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimiter.js';
import {
  loadEffectiveAgentConfig,
  sanitizeConfigForBorrower,
  validateAndNormalizeConfigPayload
} from '../services/ai/agentPolicyService.js';
import { evaluateLenderInquiryDraft } from '../services/ai/lenderAgentService.js';
import { listToolsForRole } from '../services/ai/agentToolRegistry.js';
import { updateEquipmentEmbedding } from '../services/ai/embeddingService.js';

const router = express.Router();
router.use(protect, requireVerifiedEmail);

function requireLenderOrAdmin(req, res, next) {
  if (req.user.role !== 'lender' && req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden: Only lender or admin accounts can manage lender AI agent settings.'
    });
  }
  return next();
}

// GET /api/agent/tools - List controlled tools authorized for caller's role
router.get('/tools', (req, res) => {
  res.json({
    role: req.user.role,
    tools: listToolsForRole(req.user.role)
  });
});

// GET /api/agent/configuration - Read lender's own default & equipment-specific agent settings
router.get('/configuration', requireLenderOrAdmin, async (req, res) => {
  try {
    const { equipmentId } = req.query;
    if (equipmentId) {
      if (!mongoose.Types.ObjectId.isValid(equipmentId)) {
        return res.status(400).json({ error: 'Invalid equipmentId format.' });
      }
      const equipment = await Equipment.findById(equipmentId).lean();
      if (!equipment) {
        return res.status(404).json({ error: 'Equipment listing not found.' });
      }
      if (String(equipment.lender) !== String(req.user._id) && req.user.role !== 'admin') {
        return res.status(403).json({
          error: 'Forbidden: You can only view AI agent configurations for your own equipment.'
        });
      }
      const effective = await loadEffectiveAgentConfig({
        lenderId: equipment.lender,
        equipmentId: equipment._id,
        includePrivate: true
      });
      return res.json({ success: true, configuration: effective });
    }

    const [defaultConfig, equipmentConfigs] = await Promise.all([
      loadEffectiveAgentConfig({ lenderId: req.user._id, equipmentId: null, includePrivate: true }),
      AgentConfiguration.find({ user: req.user._id, equipment: { $ne: null } })
        .select('+minimumPrice +maxDiscountPercent +internalNotes')
        .populate('equipment', 'title category pricePerDay deposit isAvailable location')
        .sort({ updatedAt: -1 })
        .lean()
    ]);

    res.json({
      success: true,
      defaultConfiguration: defaultConfig,
      equipmentConfigurations: equipmentConfigs
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to load agent configuration',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// PUT /api/agent/configuration - Create or update lender-wide default or equipment-specific config
router.put('/configuration', requireLenderOrAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const equipmentId = body.equipmentId || null;

    let equipment = null;
    let ownerId = req.user._id;

    if (equipmentId) {
      if (!mongoose.Types.ObjectId.isValid(equipmentId)) {
        return res.status(400).json({ error: 'Invalid equipmentId format.' });
      }
      equipment = await Equipment.findById(equipmentId);
      if (!equipment) {
        return res.status(404).json({ error: 'Equipment listing not found.' });
      }
      if (String(equipment.lender) !== String(req.user._id) && req.user.role !== 'admin') {
        return res.status(403).json({
          error: 'Forbidden: You can only configure the AI agent for your own equipment.'
        });
      }
      ownerId = equipment.lender;
    }

    const existing = await AgentConfiguration.findOne({
      user: ownerId,
      equipment: equipment ? equipment._id : null
    })
      .select('+minimumPrice +maxDiscountPercent +internalNotes')
      .lean();

    const referenceListedPrice =
      equipment?.pricePerDay !== undefined ? equipment.pricePerDay : existing?.listedPrice ?? null;

    const normalizedUpdate = validateAndNormalizeConfigPayload(body, referenceListedPrice);

    // Cross-field consistency against existing merged values
    const mergedMinDays = normalizedUpdate.minRentalDays ?? existing?.minRentalDays ?? 1;
    const mergedMaxDays = normalizedUpdate.maxRentalDays ?? existing?.maxRentalDays ?? 30;
    if (mergedMinDays > mergedMaxDays) {
      return res.status(400).json({ error: 'minRentalDays cannot exceed maxRentalDays.' });
    }

    const mergedListed =
      normalizedUpdate.listedPrice ?? equipment?.pricePerDay ?? existing?.listedPrice ?? null;
    const mergedMinPrice =
      normalizedUpdate.minimumPrice !== undefined ? normalizedUpdate.minimumPrice : existing?.minimumPrice;
    if (
      mergedListed !== null &&
      mergedMinPrice !== null &&
      mergedMinPrice !== undefined &&
      Number(mergedMinPrice) > Number(mergedListed)
    ) {
      return res.status(400).json({ error: 'minimumPrice cannot exceed listedPrice.' });
    }

    const saved = await AgentConfiguration.findOneAndUpdate(
      { user: ownerId, equipment: equipment ? equipment._id : null },
      {
        $set: {
          ...normalizedUpdate,
          ...(equipment && normalizedUpdate.listedPrice === undefined
            ? { listedPrice: equipment.pricePerDay }
            : {})
        }
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );

    const effective = await loadEffectiveAgentConfig({
      lenderId: ownerId,
      equipmentId: equipment ? equipment._id : null,
      includePrivate: true
    });

    if (equipment) {
      await updateEquipmentEmbedding(equipment, {
        publicRentalOptions: sanitizeConfigForBorrower(effective)
      }).catch(() => {});
    }

    await AgentExecutionLog.create({
      user: req.user._id,
      lender: ownerId,
      equipment: equipment ? equipment._id : null,
      agentIdentity: 'lender_agent',
      toolName: 'updateAgentConfiguration',
      actionStatus: 'executed',
      summary: `Updated ${equipment ? `equipment ${equipment._id}` : 'default'} agent configuration (mode=${saved.mode}, enabled=${saved.enabled}).`
    }).catch(() => {});

    res.json({
      success: true,
      configuration: effective
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to save agent configuration',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/agent/evaluate-offer - Dry-run policy engine + draft lender reply check
router.post('/evaluate-offer', requireLenderOrAdmin, aiLimiter, async (req, res) => {
  const {
    equipmentId,
    proposedDailyPrice,
    startDate,
    endDate,
    pickupMethod,
    roundNumber,
    borrowerMessage
  } = req.body || {};

  if (!equipmentId || !mongoose.Types.ObjectId.isValid(equipmentId)) {
    return res.status(400).json({ error: 'A valid equipmentId is required.' });
  }
  if (proposedDailyPrice === undefined || !Number.isFinite(Number(proposedDailyPrice))) {
    return res.status(400).json({ error: 'A numeric proposedDailyPrice is required.' });
  }

  try {
    const result = await evaluateLenderInquiryDraft({
      lenderUser: req.user,
      equipmentId,
      proposedDailyPrice: Number(proposedDailyPrice),
      startDate,
      endDate,
      pickupMethod,
      roundNumber: roundNumber ? Number(roundNumber) : 1,
      borrowerMessage
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to evaluate offer against lender policy',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// GET /api/agent/activity - Lender's own sanitized AI agent activity log
router.get('/activity', requireLenderOrAdmin, async (req, res) => {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    return res.status(400).json({ error: 'Pagination values must be positive integers and limit cannot exceed 50.' });
  }

  try {
    const filter = {
      $or: [{ lender: req.user._id }, { user: req.user._id }]
    };
    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      AgentExecutionLog.find(filter)
        .populate('equipment', 'title category')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AgentExecutionLog.countDocuments(filter)
    ]);

    res.json({
      success: true,
      logs,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve agent activity logs', details: err.message });
  }
});

export default router;
