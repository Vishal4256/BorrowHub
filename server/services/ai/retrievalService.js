import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import Equipment from '../../models/Equipment.js';
import EquipmentEmbedding, { getVectorIndexName } from '../../models/EquipmentEmbedding.js';
import { validateLatLng, parseCoordinate } from '../../utils/locationValidator.js';
import {
  cosineSimilarity,
  generateQueryEmbedding,
  getEmbeddingConfig,
  isGeminiConfigured
} from './embeddingService.js';

const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 20;
const MIN_VECTOR_SIMILARITY = 0.22;
const MIN_ZERO_LEXICAL_VECTOR_SIMILARITY = 0.65;

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeQuery(query) {
  return [...new Set(
    String(query || '')
      .toLowerCase()
      .split(/\W+/)
      .filter((token) => token.length > 2)
  )];
}

function lexicalScore(item, tokens) {
  if (!tokens.length) return 0;
  const specText = Array.isArray(item.specs)
    ? item.specs.map((s) => `${s.label || ''} ${s.value || ''}`).join(' ')
    : '';
  const accessories = Array.isArray(item.includedAccessories) ? item.includedAccessories.join(' ') : '';
  const tags = Array.isArray(item.tags) ? item.tags.join(' ') : '';
  const haystack = `${item.title || ''} ${item.category || ''} ${item.description || ''} ${specText} ${accessories} ${tags}`.toLowerCase();

  let hits = 0;
  for (const token of tokens) {
    if (haystack.includes(token)) {
      hits += item.title?.toLowerCase().includes(token) ? 2 : 1;
    }
  }
  return hits;
}

function isAtlasVectorUnsupportedError(err) {
  const msg = String(err?.message || '');
  return (
    err?.code === 40324 ||
    err?.code === 31082 ||
    err?.code === 115 ||
    /Unrecognized pipeline stage name.*\$vectorSearch|\$vectorSearch is only supported|vector index/i.test(msg)
  );
}

function extractNaturalLanguageMaxPrice(query) {
  const match = String(query || '').match(
    /\b(?:under|below|less\s+than|max(?:imum)?(?:\s+of)?)\s*(?:₹|rs\.?|inr)?\s*(\d{1,6})\b/i
  );
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

async function inspectAtlasVectorIndexStatus(indexName) {
  try {
    if (typeof EquipmentEmbedding.collection?.listSearchIndexes !== 'function') {
      return { exists: true, ready: true, unverified: true };
    }
    const indexes = await EquipmentEmbedding.collection.listSearchIndexes(indexName).toArray();
    if (!Array.isArray(indexes) || indexes.length === 0) {
      return { exists: false, ready: false };
    }
    const matched = indexes.find((idx) => idx?.name === indexName) || indexes[0];
    const ready = matched?.status === 'READY' || matched?.queryable === true;
    return {
      exists: true,
      ready,
      status: matched?.status || 'UNKNOWN'
    };
  } catch (err) {
    if (isAtlasVectorUnsupportedError(err) || /listSearchIndexes|CommandNotFound|ns does not exist/i.test(String(err?.message || ''))) {
      return { exists: true, ready: true, unsupportedCheck: true };
    }
    return { exists: false, ready: false, error: err.message };
  }
}

/**
 * Strips any private or internal fields and guarantees safe public borrower projection.
 */
function sanitizeEquipmentResult(doc, extras = {}) {
  const plain = doc?.toObject ? doc.toObject() : { ...doc };
  delete plain.bookingVersion;
  delete plain.moderationReason;
  delete plain.moderatedAt;
  delete plain.moderatedBy;
  return {
    ...plain,
    ...extras
  };
}

export async function findBusyEquipmentIds(startDate, endDate) {
  if (!startDate && !endDate) return [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    const err = new Error('Invalid startDate or endDate range.');
    err.statusCode = 400;
    throw err;
  }
  return Booking.distinct('equipment', {
    status: { $in: ['approved', 'active'] },
    startDate: { $lte: end },
    endDate: { $gte: start }
  });
}

const CATEGORY_ALIAS_GROUPS = [
  ['Photography & Video', 'Cameras & Optics', 'Photography'],
  ['Power Tools', 'Tools & Hardware'],
  ['Camping & Outdoor', 'Camping & Outdoors'],
  ['Tech & Audio', 'Audio & PA', 'Projectors & AV'],
  ['Kitchen & Party', 'Party & Events'],
  ['Lawn & Garden', 'Gardening & Outdoor']
];

function expandCategoryAliases(rawCategory) {
  const normalized = String(rawCategory || '').trim();
  if (!normalized) return [];
  const lower = normalized.toLowerCase();
  const matchedGroup = CATEGORY_ALIAS_GROUPS.find((group) =>
    group.some((alias) => alias.toLowerCase() === lower)
  );
  return matchedGroup || [normalized];
}

/**
 * Executes hard MongoDB constraints (availability, moderation, category, budget,
 * booking conflicts, and 2dsphere radius) BEFORE semantic ranking overrides anything.
 */
async function findEligibleEquipment(constraints) {
  const {
    category,
    maxPrice,
    condition,
    instantBook,
    excludeLender,
    startDate,
    endDate,
    lat,
    lng,
    radiusKm = 50
  } = constraints;

  const matchFilter = {
    isAvailable: true,
    moderationStatus: { $ne: 'hidden' }
  };

  if (category && !['All', 'all', 'All Equipment'].includes(String(category).trim())) {
    const aliases = expandCategoryAliases(category);
    matchFilter.category =
      aliases.length > 1
        ? { $in: aliases.map((alias) => new RegExp(`^${escapeRegex(alias)}$`, 'i')) }
        : new RegExp(`^${escapeRegex(aliases[0])}$`, 'i');
  }

  if (maxPrice !== undefined && maxPrice !== null && maxPrice !== '') {
    const parsedMax = Number(maxPrice);
    if (!Number.isFinite(parsedMax) || parsedMax < 0) {
      const err = new Error('maxPrice must be a non-negative finite number.');
      err.statusCode = 400;
      throw err;
    }
    matchFilter.pricePerDay = { $lte: parsedMax };
  }

  if (condition && condition !== 'all') {
    matchFilter.condition = new RegExp(escapeRegex(String(condition).trim()), 'i');
  }

  if (instantBook === true || instantBook === 'true') {
    matchFilter.instantBook = true;
  }

  if (excludeLender) {
    if (!mongoose.Types.ObjectId.isValid(excludeLender)) {
      const err = new Error('Invalid excludeLender ID.');
      err.statusCode = 400;
      throw err;
    }
    matchFilter.lender = { $ne: new mongoose.Types.ObjectId(excludeLender) };
  }

  if (startDate || endDate) {
    if (!startDate || !endDate) {
      const err = new Error('Both startDate and endDate are required when checking date availability.');
      err.statusCode = 400;
      throw err;
    }
    const busyIds = await findBusyEquipmentIds(startDate, endDate);
    if (busyIds.length > 0) {
      matchFilter._id = { $nin: busyIds };
    }
  }

  const distanceByEquipmentId = new Map();
  let items;

  if (lat !== undefined && lng !== undefined && lat !== '' && lng !== '') {
    const coordCheck = validateLatLng(lat, lng);
    if (!coordCheck.valid) {
      const err = new Error(coordCheck.error);
      err.statusCode = 400;
      throw err;
    }
    const parsedRadius = parseCoordinate(radiusKm);
    const effectiveRadiusKm =
      Number.isFinite(parsedRadius) && parsedRadius > 0 && parsedRadius <= 500 ? parsedRadius : 50;

    await Equipment.createIndexes();
    const nearbyDocs = await Equipment.aggregate([
      {
        $geoNear: {
          near: {
            type: 'Point',
            coordinates: [coordCheck.longitude, coordCheck.latitude]
          },
          key: 'locationDetails.coordinates',
          distanceField: 'distanceMeters',
          maxDistance: effectiveRadiusKm * 1000,
          spherical: true,
          query: matchFilter
        }
      },
      {
        $addFields: {
          distanceKm: { $round: [{ $divide: ['$distanceMeters', 1000] }, 2] }
        }
      },
      {
        $lookup: {
          from: 'users',
          let: { lenderId: '$lender' },
          pipeline: [
            { $match: { $expr: { $eq: ['$_id', '$$lenderId'] }, isSuspended: { $ne: true } } },
            {
              $project: {
                _id: 1,
                name: 1,
                avatar: 1,
                trustTier: 1,
                rating: 1,
                location: 1,
                responseTime: 1
              }
            },
            { $limit: 1 }
          ],
          as: 'lenderDocs'
        }
      },
      {
        $match: { 'lenderDocs.0': { $exists: true } }
      },
      {
        $addFields: {
          lender: { $arrayElemAt: ['$lenderDocs', 0] }
        }
      },
      {
        $project: {
          lenderDocs: 0,
          distanceMeters: 0,
          bookingVersion: 0,
          moderationReason: 0,
          moderatedAt: 0,
          moderatedBy: 0
        }
      }
    ]);

    for (const doc of nearbyDocs) {
      distanceByEquipmentId.set(String(doc._id), doc.distanceKm);
    }
    items = nearbyDocs;
  } else {
    const rawItems = await Equipment.find(matchFilter)
      .populate({
        path: 'lender',
        match: { isSuspended: { $ne: true } },
        select: 'name avatar trustTier rating location responseTime'
      })
      .lean();
    items = rawItems.filter((item) => Boolean(item.lender));
  }

  return { eligibleItems: items, distanceByEquipmentId };
}

async function runAtlasVectorSearch(queryVector, eligibleIds, maxResults, options = {}) {
  const indexName = getVectorIndexName();
  const idObjects = eligibleIds.map((id) => new mongoose.Types.ObjectId(id));
  const limit = Math.min(50, Math.max(maxResults * 3, 15));

  const pipeline = [
    {
      $vectorSearch: {
        index: indexName,
        path: 'embedding',
        queryVector,
        numCandidates: Math.min(200, Math.max(limit * 5, 50)),
        limit,
        filter: {
          isAvailable: true,
          moderationStatus: 'active'
        }
      }
    },
    {
      $match: {
        equipment: { $in: idObjects }
      }
    },
    {
      $project: {
        equipment: 1,
        score: { $meta: 'vectorSearchScore' }
      }
    }
  ];

  const results = options.vectorSearchExecutor
    ? await options.vectorSearchExecutor({ indexName, pipeline, queryVector, eligibleIds, limit })
    : await EquipmentEmbedding.aggregate(pipeline);

  if (Array.isArray(results) && results.length > 0) {
    return {
      scores: new Map(results.map((r) => [String(r.equipment), Number(r.score || 0)])),
      indexName,
      zeroResults: false
    };
  }

  const indexStatus = options.indexStatusChecker
    ? await options.indexStatusChecker(indexName)
    : await inspectAtlasVectorIndexStatus(indexName);

  if (indexStatus && indexStatus.exists === false) {
    const err = new Error(`Atlas Vector Search index "${indexName}" was not found on equipmentembeddings.`);
    err.code = 'ATLAS_INDEX_NOT_FOUND';
    throw err;
  }

  if (indexStatus && indexStatus.exists === true && indexStatus.ready === false) {
    const err = new Error(
      `Atlas Vector Search index "${indexName}" is not ready (status: ${indexStatus.status || 'UNKNOWN'}).`
    );
    err.code = 'ATLAS_INDEX_NOT_READY';
    throw err;
  }

  return {
    scores: new Map(),
    indexName,
    zeroResults: true
  };
}

/**
 * Semantic + Structured RAG Retrieval for BorrowHub equipment inventory.
 * Guarantees unavailable, hidden, or date-conflicted items are NEVER returned.
 */
export async function searchEquipmentWithRAG(params = {}) {
  const {
    query = '',
    limit: rawLimit = DEFAULT_LIMIT,
    fetchImpl,
    vectorSearchExecutor,
    indexStatusChecker,
    ...constraints
  } = params;

  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.isInteger(Number(rawLimit)) ? Number(rawLimit) : DEFAULT_LIMIT));
  const normalizedQuery = typeof query === 'string' ? query.trim() : '';

  const effectiveConstraints = { ...constraints };
  if (effectiveConstraints.maxPrice === undefined || effectiveConstraints.maxPrice === null || effectiveConstraints.maxPrice === '') {
    const inferredMax = extractNaturalLanguageMaxPrice(normalizedQuery);
    if (inferredMax !== undefined) {
      effectiveConstraints.maxPrice = inferredMax;
    }
  }

  const { eligibleItems, distanceByEquipmentId } = await findEligibleEquipment(effectiveConstraints);
  if (eligibleItems.length === 0) {
    return {
      items: [],
      retrievalMode: 'empty_eligible_inventory',
      providerStatus: isGeminiConfigured() ? 'active' : 'fallback',
      totalEligible: 0,
      disclosure: 'No available equipment matches all location, budget, and schedule constraints.'
    };
  }

  const eligibleIds = eligibleItems.map((item) => String(item._id));
  const tokens = tokenizeQuery(normalizedQuery);

  let retrievalMode = 'structured_keyword';
  let providerStatus = 'fallback';
  let disclosure = '';
  let vectorScores = new Map();
  let queryVector = null;

  if (normalizedQuery && isGeminiConfigured()) {
    try {
      const embedded = await generateQueryEmbedding(normalizedQuery, { fetchImpl });
      queryVector = embedded.vector;
    } catch (err) {
      console.error('[BorrowHub Retrieval Error] Query embedding failed:', err.message);
      disclosure = `Semantic embedding fallback active: ${err.message}`;
    }
  } else if (normalizedQuery && !isGeminiConfigured()) {
    disclosure = 'AI provider fallback: Matched directly against active MongoDB equipment catalog (GEMINI_API_KEY not configured).';
  }

  if (queryVector) {
    const config = getEmbeddingConfig();
    if (process.env.MONGODB_VECTOR_SEARCH_ENABLED === 'true') {
      try {
        const atlasRes = await runAtlasVectorSearch(queryVector, eligibleIds, limit, {
          vectorSearchExecutor,
          indexStatusChecker
        });
        vectorScores = atlasRes.scores;
        retrievalMode = 'atlas_vector';
        providerStatus = 'active';
      } catch (err) {
        console.error('[BorrowHub Retrieval Error] Atlas Vector Search failed:', {
          indexName: getVectorIndexName(),
          code: err.code || 'ATLAS_VECTOR_ERROR',
          error: err.message
        });
        disclosure = `Atlas Vector Search fallback (${err.code || 'ERROR'}): ${err.message}`;
      }
    }

    if (retrievalMode !== 'atlas_vector') {
      const embeddingDocs = await EquipmentEmbedding.find({
        equipment: { $in: eligibleIds },
        isAvailable: true,
        moderationStatus: { $ne: 'hidden' },
        dimensions: config.dimensions
      })
        .select('equipment embedding dimensions')
        .lean();

      if (embeddingDocs.length > 0) {
        for (const doc of embeddingDocs) {
          if (doc.embedding?.length === queryVector.length) {
            const sim = cosineSimilarity(queryVector, doc.embedding);
            vectorScores.set(String(doc.equipment), sim);
          }
        }
        retrievalMode = 'cosine_vector';
        providerStatus = 'active';
      } else {
        disclosure = disclosure || 'No vector embeddings synced yet; ranked using structured MongoDB filters.';
      }
    }
  }

  const ranked = [];
  for (const item of eligibleItems) {
    const idStr = String(item._id);
    const lex = lexicalScore(item, tokens);
    const vecScore = vectorScores.has(idStr) ? vectorScores.get(idStr) : 0;

    if (normalizedQuery) {
      if (vectorScores.size > 0) {
        if (lex === 0 && vecScore < MIN_ZERO_LEXICAL_VECTOR_SIMILARITY) continue;
        if (lex > 0 && vecScore < MIN_VECTOR_SIMILARITY && lex < 1) continue;
      } else if (tokens.length > 0 && lex === 0) {
        continue;
      }
    }

    const distanceKm = distanceByEquipmentId.get(idStr);
    const distanceBoost = distanceKm !== undefined ? Math.max(0, 0.1 * (1 - Math.min(distanceKm, 100) / 100)) : 0;
    const combinedScore = Number((vecScore * 0.8 + Math.min(lex, 6) * 0.08 + distanceBoost).toFixed(4));

    const matchReasons = [];
    if (vecScore >= MIN_VECTOR_SIMILARITY) matchReasons.push('semantic_match');
    if (lex > 0) matchReasons.push('keyword_match');
    if (distanceKm !== undefined) matchReasons.push(`within_${distanceKm}km`);
    if (constraints.startDate && constraints.endDate) matchReasons.push('dates_available');

    ranked.push(
      sanitizeEquipmentResult(item, {
        ...(distanceKm !== undefined ? { distanceKm } : {}),
        retrievalScore: combinedScore,
        vectorScore: Number(vecScore.toFixed(4)),
        matchReasons
      })
    );
  }

  ranked.sort((a, b) => {
    if (b.retrievalScore !== a.retrievalScore) return b.retrievalScore - a.retrievalScore;
    if (a.distanceKm !== undefined && b.distanceKm !== undefined && a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    return a.pricePerDay - b.pricePerDay;
  });

  return {
    items: ranked.slice(0, limit),
    retrievalMode,
    providerStatus,
    totalEligible: eligibleItems.length,
    ...(disclosure ? { disclosure } : {})
  };
}
