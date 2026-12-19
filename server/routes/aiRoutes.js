import express from 'express';
import dotenv from 'dotenv';
import { protect, requireVerifiedEmail } from '../middleware/auth.js';
import { aiLimiter } from '../middleware/rateLimiter.js';
import {
  generateGroundedEquipmentPlan,
  runRagEquipmentSearch
} from '../services/ai/ragService.js';
import { runBorrowerAgentChat } from '../services/ai/borrowerAgentService.js';

dotenv.config();

const router = express.Router();
router.use(protect, requireVerifiedEmail);

// POST /api/ai/rag/search - Semantic + geospatial + availability-filtered RAG search
router.post('/rag/search', aiLimiter, async (req, res) => {
  const {
    query,
    category,
    maxPrice,
    condition,
    instantBook,
    startDate,
    endDate,
    lat,
    lng,
    radiusKm,
    limit,
    includeExplanation = true
  } = req.body || {};

  if (query !== undefined && typeof query !== 'string') {
    return res.status(400).json({ error: 'query must be a string.' });
  }
  const normalizedQuery = typeof query === 'string' ? query.trim() : '';
  if (!normalizedQuery && !category) {
    return res.status(400).json({ error: 'Provide a search query or category.' });
  }
  if (normalizedQuery.length > 1000) {
    return res.status(400).json({ error: 'query exceeds maximum length of 1000 characters.' });
  }
  if (limit !== undefined && (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 20)) {
    return res.status(400).json({ error: 'limit must be an integer between 1 and 20.' });
  }

  try {
    const result = await runRagEquipmentSearch({
      query: normalizedQuery,
      category,
      maxPrice,
      condition,
      instantBook,
      startDate,
      endDate,
      lat,
      lng,
      radiusKm,
      limit: limit ? Number(limit) : 8,
      includeExplanation: includeExplanation !== false
    });
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'RAG equipment search failed',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/ai/agent/chat - Borrower AI Agent assistant (controlled RAG + lender discovery)
router.post('/agent/chat', aiLimiter, async (req, res) => {
  if (req.user.role !== 'borrower' && req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Forbidden: Only borrower or admin accounts can invoke the Borrower AI Agent.'
    });
  }

  const { message, context, authorizeInquiry, selectedEquipmentIds } = req.body || {};
  try {
    const response = await runBorrowerAgentChat({
      user: req.user,
      message,
      context: context && typeof context === 'object' ? context : {},
      authorizeInquiry: authorizeInquiry === true,
      selectedEquipmentIds: Array.isArray(selectedEquipmentIds) ? selectedEquipmentIds : []
    });
    res.json(response);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Borrower AI Agent request failed',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/ai/plan - AI Equipment Rig Planner grounded via RAG retrieval & MongoDB
router.post('/plan', aiLimiter, async (req, res) => {
  const { projectDescription, budget, startDate, endDate, lat, lng, radiusKm } = req.body || {};

  if (!projectDescription || typeof projectDescription !== 'string' || projectDescription.trim().length < 5) {
    return res.status(400).json({
      error: 'Invalid projectDescription. Must be a descriptive string of at least 5 characters.'
    });
  }

  if (projectDescription.length > 1000) {
    return res.status(400).json({
      error: 'projectDescription exceeds maximum allowed length of 1000 characters.'
    });
  }

  try {
    const response = await generateGroundedEquipmentPlan({
      projectDescription: projectDescription.trim(),
      budget,
      startDate,
      endDate,
      lat,
      lng,
      radiusKm
    });
    res.json(response);
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'AI Planning failed',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// POST /api/ai/smart-price - Smart price suggester for lenders listing new gear
router.post('/smart-price', async (req, res) => {
  const { retailValue } = req.body || {};
  const rv = Number(retailValue) || 100;

  // Statistical calculation: 1.5% to 3% of retail value per day
  const baseRate = Math.max(10, Math.round(rv * 0.02));
  const suggestedMin = Math.max(8, Math.round(baseRate * 0.85));
  const suggestedMax = Math.round(baseRate * 1.3);

  res.json({
    suggestedDailyRate: baseRate,
    suggestedRange: { min: suggestedMin, max: suggestedMax },
    suggestedDeposit: Math.round(rv * 0.1),
    marketDemand: 'High in your campus radius',
    simulated: true,
    methodology: 'Heuristic calculation based on equipment retail value and local campus demand curve.'
  });
});

export default router;
