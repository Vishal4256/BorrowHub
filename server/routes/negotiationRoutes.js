import express from 'express';
import { protect, requireVerifiedEmail } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimiter.js';
import { NEGOTIATION_STATUSES } from '../models/Negotiation.js';
import {
  postNegotiationHumanMessage,
  startNegotiationWithAgents,
  submitNegotiationOffer
} from '../services/ai/agentOrchestrator.js';
import {
  approveNegotiation,
  cancelNegotiation,
  rejectNegotiation
} from '../services/ai/agentApprovalService.js';
import {
  getNegotiationForParticipant,
  listNegotiationsForUser
} from '../services/ai/negotiationService.js';

const router = express.Router();
router.use(protect, requireVerifiedEmail);

// POST /api/negotiations - Initiate authorized negotiation (Borrower or Admin)
router.post('/', aiLimiter, async (req, res) => {
  if (req.user.role !== 'borrower' && req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden: Only borrower or admin accounts can initiate rental negotiations.'
    });
  }

  try {
    const {
      equipmentId,
      startDate,
      endDate,
      proposedDailyPrice,
      pickupMethod,
      requirementsSummary,
      idempotencyKey
    } = req.body || {};

    const result = await startNegotiationWithAgents({
      borrowerUser: req.user,
      equipmentId,
      startDate,
      endDate,
      proposedDailyPrice,
      pickupMethod,
      requirementsSummary,
      idempotencyKey
    });

    res.status(result.deduplicated ? 200 : 201).json({
      success: true,
      negotiation: result.sanitized
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to create negotiation',
      ...(err.code ? { code: err.code } : {}),
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// GET /api/negotiations - List negotiations owned/participated by authenticated user
router.get('/', async (req, res) => {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    return res.status(400).json({ error: 'Pagination values must be positive integers and limit cannot exceed 50.' });
  }
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  if (status && !NEGOTIATION_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Invalid negotiation status filter.' });
  }

  try {
    const data = await listNegotiationsForUser({
      userId: req.user._id,
      status,
      page,
      limit
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load negotiations', details: err.message });
  }
});

// GET /api/negotiations/:id - Inspect specific negotiation (participants only)
router.get('/:id', async (req, res) => {
  try {
    const { sanitized } = await getNegotiationForParticipant({
      negotiationId: req.params.id,
      userId: req.user._id
    });
    res.json({ success: true, negotiation: sanitized });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to load negotiation',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/negotiations/:id/message - Send participant human message inside negotiation thread
router.post('/:id/message', aiLimiter, async (req, res) => {
  try {
    const message = await postNegotiationHumanMessage({
      actorUser: req.user,
      negotiationId: req.params.id,
      text: req.body?.text,
      clientMessageId: req.body?.clientMessageId
    });
    res.status(201).json({ success: true, message });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to post negotiation message',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/negotiations/:id/offers - Submit counter-offer in active negotiation
router.post('/:id/offers', aiLimiter, async (req, res) => {
  try {
    const { dailyPrice, pickupMethod, conditions, messageText, idempotencyKey } = req.body || {};
    const result = await submitNegotiationOffer({
      actorUser: req.user,
      negotiationId: req.params.id,
      dailyPrice,
      pickupMethod,
      conditions,
      messageText,
      idempotencyKey
    });
    res.status(result.deduplicated ? 200 : 201).json({
      success: true,
      negotiation: result.sanitized,
      offer: result.offer
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to submit counter-offer',
      ...(err.code ? { code: err.code } : {}),
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/negotiations/:id/approve - Explicitly approve draft/offer & create Booking once dual-approved
router.post('/:id/approve', aiLimiter, async (req, res) => {
  try {
    const result = await approveNegotiation({
      actorUser: req.user,
      negotiationId: req.params.id
    });
    res.json({
      success: true,
      negotiation: result.sanitized,
      ...(result.booking ? { booking: result.booking } : {})
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to approve negotiation',
      ...(err.code ? { code: err.code } : {}),
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/negotiations/:id/reject - Reject current offer cleanly
router.post('/:id/reject', async (req, res) => {
  try {
    const sanitized = await rejectNegotiation({
      actorUser: req.user,
      negotiationId: req.params.id,
      reason: req.body?.reason
    });
    res.json({ success: true, negotiation: sanitized });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to reject negotiation',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/negotiations/:id/cancel - Stop or cancel active negotiation
router.post('/:id/cancel', async (req, res) => {
  try {
    const sanitized = await cancelNegotiation({
      actorUser: req.user,
      negotiationId: req.params.id,
      reason: req.body?.reason
    });
    res.json({ success: true, negotiation: sanitized });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to cancel negotiation',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

export default router;
