import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Equipment from '../../models/Equipment.js';
import EquipmentEmbedding from '../../models/EquipmentEmbedding.js';
import AgentConfiguration from '../../models/AgentConfiguration.js';

const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';
const DEFAULT_EMBEDDING_DIMENSIONS = 768;
const MAX_EMBEDDING_DIMENSIONS = 3072;
const EMBEDDING_TIMEOUT_MS = 8000;
const REINDEX_LOCK_KEY = 'equipment_embedding_reindex';
const DEFAULT_REINDEX_LOCK_TTL_MS = 5 * 60 * 1000;

export function getEmbeddingConfig() {
  const model = (process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL).trim() || DEFAULT_EMBEDDING_MODEL;
  const rawDim = Number(process.env.EMBEDDING_DIMENSIONS);
  const dimensions =
    Number.isInteger(rawDim) && rawDim > 0 && rawDim <= MAX_EMBEDDING_DIMENSIONS
      ? rawDim
      : DEFAULT_EMBEDDING_DIMENSIONS;
  return { model, dimensions };
}

export function isGeminiConfigured() {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim() && key.trim() !== 'your_gemini_api_key_here');
}

export function normalizeVector(values) {
  if (!Array.isArray(values) || values.length === 0) return [];
  let sumSquares = 0;
  for (const val of values) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return [];
    sumSquares += val * val;
  }
  const magnitude = Math.sqrt(sumSquares);
  if (magnitude === 0) return values.map(() => 0);
  return values.map((val) => val / magnitude);
}

export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Normalizes public-safe equipment attributes into searchable RAG document text.
 * Never reads or includes private lender rules (minimumPrice, maxDiscountPercent, internalNotes).
 */
export function buildEquipmentSearchableText(equipment, publicRentalOptions = null) {
  if (!equipment || typeof equipment !== 'object') return '';

  const specs = Array.isArray(equipment.specs)
    ? equipment.specs
        .filter((s) => s && (s.label || s.value))
        .map((s) => `${String(s.label || '').trim()}: ${String(s.value || '').trim()}`)
        .filter(Boolean)
    : [];

  const accessories = Array.isArray(equipment.includedAccessories)
    ? equipment.includedAccessories.map((item) => String(item || '').trim()).filter(Boolean)
    : [];

  const tags = Array.isArray(equipment.tags)
    ? equipment.tags.map((item) => String(item || '').trim()).filter(Boolean)
    : [];

  const loc = equipment.locationDetails || {};
  const locationParts = [
    equipment.location,
    loc.city,
    loc.state,
    loc.country,
    loc.postalCode
  ]
    .map((part) => String(part || '').trim())
    .filter(Boolean);

  const lines = [
    `Title: ${String(equipment.title || '').trim()}`,
    `Category: ${String(equipment.category || '').trim()}`,
    `Condition: ${String(equipment.condition || 'Like New').trim()}`,
    `Listed Daily Price: ₹${Number(equipment.pricePerDay || 0)}`,
    Number(equipment.deposit || 0) > 0 ? `Security Deposit: ₹${Number(equipment.deposit)}` : '',
    `Booking Mode: ${equipment.instantBook ? 'Instant Book Available' : 'Lender Approval Required'}`,
    locationParts.length > 0 ? `Location: ${[...new Set(locationParts)].join(', ')}` : '',
    equipment.description ? `Description: ${String(equipment.description).trim()}` : '',
    specs.length > 0 ? `Specifications: ${specs.join('; ')}` : '',
    accessories.length > 0 ? `Included Accessories: ${accessories.join(', ')}` : '',
    tags.length > 0 ? `Tags: ${tags.join(', ')}` : ''
  ];

  if (publicRentalOptions && typeof publicRentalOptions === 'object') {
    if (publicRentalOptions.deliveryAvailable === true) {
      lines.push(
        `Delivery Option: Available (Fee: ₹${Number(publicRentalOptions.deliveryFee || 0)})`
      );
    } else if (publicRentalOptions.pickupPreference) {
      lines.push(`Handover Preference: ${String(publicRentalOptions.pickupPreference)}`);
    }
    if (publicRentalOptions.specialConditions) {
      lines.push(`Rental Conditions: ${String(publicRentalOptions.specialConditions).trim().slice(0, 400)}`);
    }
  }

  return lines.filter(Boolean).join('\n').slice(0, 8000);
}

function buildLocationPoint(equipment) {
  const coords = equipment?.locationDetails?.coordinates?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  ) {
    return { type: 'Point', coordinates: [coords[0], coords[1]] };
  }
  return undefined;
}

function buildEmbeddingError(message, code, statusCode = 503) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

export async function generateEmbedding(text, options = {}) {
  const normalizedText = typeof text === 'string' ? text.trim() : '';
  if (!normalizedText) {
    throw buildEmbeddingError('Embedding input text must be a non-empty string.', 'INVALID_EMBEDDING_INPUT', 400);
  }

  if (!isGeminiConfigured()) {
    throw buildEmbeddingError(
      'GEMINI_API_KEY is not configured for embedding generation.',
      'EMBEDDING_UNAVAILABLE',
      503
    );
  }

  const config = getEmbeddingConfig();
  const model = (options.model || config.model).trim();
  const dimensions = Number(options.dimensions) || config.dimensions;
  const taskType = options.taskType || 'RETRIEVAL_DOCUMENT';
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (typeof fetchImpl !== 'function') {
    throw buildEmbeddingError('Fetch implementation is unavailable for Gemini embeddings.', 'EMBEDDING_UNAVAILABLE', 503);
  }

  const body = {
    content: {
      parts: [{ text: normalizedText.slice(0, 8000) }]
    },
    taskType,
    outputDimensionality: dimensions
  };
  if (taskType === 'RETRIEVAL_DOCUMENT' && options.title) {
    body.title = String(options.title).trim().slice(0, 200);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || EMBEDDING_TIMEOUT_MS);

  let response;
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent`;
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY.trim()
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (err) {
    const wrapped = buildEmbeddingError(
      `Embedding provider request failed: ${err?.name === 'AbortError' ? 'timeout' : 'network error'}`,
      'EMBEDDING_API_ERROR',
      502
    );
    wrapped.retryable = true;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const rawMsg = payload?.error?.message || `HTTP ${response.status}`;
    const err = buildEmbeddingError(
      `Gemini embedding endpoint rejected request: ${String(rawMsg).slice(0, 200)}`,
      response.status === 429 ? 'EMBEDDING_RATE_LIMITED' : 'EMBEDDING_API_ERROR',
      response.status === 429 ? 429 : 502
    );
    err.httpStatus = response.status;
    err.retryable = response.status === 429 || response.status === 408 || response.status >= 500;
    const retryAfterHdr = response.headers?.get?.('retry-after');
    const retryAfterSec = retryAfterHdr ? Number(retryAfterHdr) : NaN;
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
      err.retryAfterMs = Math.min(retryAfterSec * 1000, 30000);
    }
    throw err;
  }

  const data = await response.json().catch(() => null);
  const rawValues = data?.embedding?.values;
  if (!Array.isArray(rawValues) || rawValues.length === 0) {
    throw buildEmbeddingError('Gemini embedding response omitted vector values.', 'EMBEDDING_API_ERROR', 502);
  }
  if (rawValues.length < dimensions) {
    throw buildEmbeddingError(
      `Embedding dimension mismatch: expected ${dimensions}, received ${rawValues.length}.`,
      'EMBEDDING_DIMENSION_MISMATCH',
      502
    );
  }

  const resized = rawValues.length > dimensions ? rawValues.slice(0, dimensions) : rawValues;
  const vector = normalizeVector(resized);
  if (vector.length !== dimensions) {
    throw buildEmbeddingError('Embedding response contained non-numeric values.', 'EMBEDDING_API_ERROR', 502);
  }

  return {
    vector,
    model,
    dimensions
  };
}

export async function generateQueryEmbedding(queryText, options = {}) {
  return generateEmbedding(queryText, {
    ...options,
    taskType: 'RETRIEVAL_QUERY'
  });
}

export async function generateEquipmentEmbedding(equipment, options = {}) {
  if (!equipment || typeof equipment !== 'object') {
    throw buildEmbeddingError('Valid equipment document is required.', 'INVALID_EMBEDDING_INPUT', 400);
  }
  const searchableText = buildEquipmentSearchableText(equipment, options.publicRentalOptions);
  const generated = await generateEmbedding(searchableText, {
    ...options,
    taskType: 'RETRIEVAL_DOCUMENT',
    title: equipment.title
  });
  return {
    ...generated,
    searchableText
  };
}

function buildMetadataPayload(equipment, searchableText) {
  const locationPoint = buildLocationPoint(equipment);
  return {
    lender: equipment.lender?._id || equipment.lender,
    searchableText,
    title: String(equipment.title || '').trim(),
    category: String(equipment.category || '').trim(),
    condition: String(equipment.condition || '').trim(),
    pricePerDay: Number(equipment.pricePerDay || 0),
    isAvailable: equipment.isAvailable !== false,
    moderationStatus: equipment.moderationStatus === 'hidden' ? 'hidden' : 'active',
    locationLabel: String(equipment.location || '').trim(),
    ...(locationPoint ? { locationPoint } : {}),
    lastSyncedAt: new Date()
  };
}

export async function updateEquipmentEmbedding(equipmentOrId, options = {}) {
  const equipment =
    typeof equipmentOrId === 'string' || equipmentOrId instanceof mongoose.Types.ObjectId
      ? await Equipment.findById(equipmentOrId).lean()
      : equipmentOrId?.toObject
        ? equipmentOrId.toObject()
        : equipmentOrId;

  if (!equipment || !equipment._id) {
    return { synced: false, metadataUpdated: false, reason: 'equipment_not_found' };
  }

  let publicRentalOptions = options.publicRentalOptions || null;
  if (!publicRentalOptions) {
    // Public delivery/handover options only; NEVER query or read minimumPrice / maxDiscountPercent / internalNotes here
    const cfg = await AgentConfiguration.findOne({
      user: equipment.lender?._id || equipment.lender,
      equipment: equipment._id
    })
      .select('pickupPreference deliveryAvailable deliveryFee specialConditions')
      .lean();
    if (cfg) {
      publicRentalOptions = cfg;
    }
  }

  const searchableText = buildEquipmentSearchableText(equipment, publicRentalOptions);
  const metadata = buildMetadataPayload(equipment, searchableText);

  try {
    const generated = await generateEquipmentEmbedding(equipment, {
      ...options,
      publicRentalOptions
    });
    const updateDoc = {
      ...metadata,
      embedding: generated.vector,
      dimensions: generated.dimensions,
      embeddingModel: generated.model,
      embeddingVersion: Number(equipment.bookingVersion || 0) + 1
    };

    const setUpdate = { $set: updateDoc };
    if (!metadata.locationPoint) {
      setUpdate.$unset = { locationPoint: '' };
    }

    const record = await EquipmentEmbedding.findOneAndUpdate(
      { equipment: equipment._id },
      setUpdate,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return {
      synced: true,
      metadataUpdated: true,
      record
    };
  } catch (err) {
    // Even if Gemini embeddings are unavailable offline/transiently, keep any existing embedding
    // metadata (availability, moderation, price, location) in sync so ineligible gear stays filtered.
    const existing = await EquipmentEmbedding.findOne({ equipment: equipment._id }).select('_id').lean();
    let metadataUpdated = false;
    if (existing) {
      const patch = { $set: metadata };
      if (!metadata.locationPoint) {
        patch.$unset = { locationPoint: '' };
      }
      await EquipmentEmbedding.updateOne({ _id: existing._id }, patch);
      metadataUpdated = true;
    }

    if (!options.suppressErrorLog) {
      console.error('[BorrowHub Embedding Sync]', {
        equipmentId: String(equipment._id),
        reason: err.code || 'EMBEDDING_SYNC_FAILED',
        metadataUpdated,
        error: err.message
      });
    }

    if (options.strict) {
      throw err;
    }
    return {
      synced: false,
      metadataUpdated,
      reason: err.code || 'EMBEDDING_SYNC_FAILED',
      error: err.message
    };
  }
}

export async function deleteEquipmentEmbedding(equipmentId) {
  if (!equipmentId || !mongoose.Types.ObjectId.isValid(equipmentId)) {
    return { deletedCount: 0 };
  }
  return EquipmentEmbedding.deleteOne({ equipment: equipmentId });
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableEmbeddingError(err) {
  if (!err) return false;
  if (err.retryable === true) return true;
  if (err.code === 'EMBEDDING_RATE_LIMITED') return true;
  if (err.httpStatus === 429 || err.httpStatus === 408 || (err.httpStatus >= 500 && err.httpStatus <= 599)) {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('429') || msg.includes('timeout') || msg.includes('network error') || msg.includes('rate limit');
}

function readCheckpointFile(checkpointFile) {
  if (!checkpointFile) return null;
  try {
    if (!fs.existsSync(checkpointFile)) return null;
    const raw = fs.readFileSync(checkpointFile, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCheckpointFile(checkpointFile, payload) {
  if (!checkpointFile) return;
  try {
    fs.mkdirSync(path.dirname(checkpointFile), { recursive: true });
    const tmpFile = `${checkpointFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpFile, checkpointFile);
  } catch {
    // Checkpoint write failure should never abort embedding progress
  }
}

function clearCheckpointFile(checkpointFile) {
  if (!checkpointFile) return;
  try {
    if (fs.existsSync(checkpointFile)) {
      fs.unlinkSync(checkpointFile);
    }
  } catch {
    // Ignore cleanup errors
  }
}

async function acquireReindexLock({ lockKey = REINDEX_LOCK_KEY, ownerId, ttlMs = DEFAULT_REINDEX_LOCK_TTL_MS }) {
  const collection = mongoose.connection.collection('reindex_locks');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  try {
    const result = await collection.findOneAndUpdate(
      {
        _id: lockKey,
        $or: [{ expiresAt: { $lte: now } }, { expiresAt: { $exists: false } }, { ownerId }]
      },
      {
        $set: {
          ownerId,
          acquiredAt: now,
          expiresAt,
          pid: process.pid
        }
      },
      { upsert: true, returnDocument: 'after' }
    );
    const lockDoc = result?.value || result;
    if (!lockDoc || lockDoc.ownerId !== ownerId) {
      throw buildEmbeddingError(
        'Another RAG embedding reindex run is currently active.',
        'REINDEX_ALREADY_RUNNING',
        409
      );
    }
    return lockDoc;
  } catch (err) {
    if (err.code === 11000) {
      throw buildEmbeddingError(
        'Another RAG embedding reindex run is currently active.',
        'REINDEX_ALREADY_RUNNING',
        409
      );
    }
    throw err;
  }
}

async function renewReindexLock({ lockKey = REINDEX_LOCK_KEY, ownerId, ttlMs = DEFAULT_REINDEX_LOCK_TTL_MS }) {
  const collection = mongoose.connection.collection('reindex_locks');
  const expiresAt = new Date(Date.now() + ttlMs);
  await collection.updateOne({ _id: lockKey, ownerId }, { $set: { expiresAt, updatedAt: new Date() } }).catch(() => {});
}

async function releaseReindexLock({ lockKey = REINDEX_LOCK_KEY, ownerId }) {
  const collection = mongoose.connection.collection('reindex_locks');
  await collection.deleteOne({ _id: lockKey, ownerId }).catch(() => {});
}

function isExistingEmbeddingCurrent(item, existingEmb, publicRentalOptions, config) {
  if (!existingEmb) return false;
  const expectedVersion = Number(item.bookingVersion || 0) + 1;
  const expectedText = buildEquipmentSearchableText(item, publicRentalOptions);

  return (
    existingEmb.embeddingModel === config.model &&
    Number(existingEmb.dimensions) === Number(config.dimensions) &&
    Array.isArray(existingEmb.embedding) &&
    existingEmb.embedding.length === Number(config.dimensions) &&
    Number(existingEmb.embeddingVersion || 0) === expectedVersion &&
    existingEmb.searchableText === expectedText
  );
}

async function syncSingleEquipmentWithRetry(item, options) {
  const {
    maxRetries = 3,
    retryBaseDelayMs = 500,
    sleepFn = defaultSleep,
    publicRentalOptions = null
  } = options;

  let retriesUsed = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await updateEquipmentEmbedding(item, {
        ...options,
        publicRentalOptions,
        strict: true
      });
      return {
        synced: Boolean(res.synced),
        failed: !res.synced,
        retriesUsed
      };
    } catch (err) {
      const shouldRetry = isRetryableEmbeddingError(err) && attempt < maxRetries;
      if (shouldRetry) {
        retriesUsed += 1;
        const backoff = err.retryAfterMs || Math.min(retryBaseDelayMs * 2 ** attempt, 15000);
        await sleepFn(backoff);
        continue;
      }

      // Ensure non-vector metadata (availability/moderation/price) stays synced even if vector generation fails
      const nonStrictRes = await updateEquipmentEmbedding(item, {
        ...options,
        publicRentalOptions,
        fetchImpl: async () => {
          throw err;
        },
        strict: false,
        suppressErrorLog: true
      }).catch(() => ({ reason: err.code || 'EMBEDDING_SYNC_FAILED', error: err.message }));

      return {
        synced: false,
        failed: true,
        retriesUsed,
        reason: err.code || nonStrictRes.reason || 'EMBEDDING_SYNC_FAILED',
        error: err.message || 'Embedding generation failed'
      };
    }
  }

  return { synced: false, failed: true, retriesUsed, reason: 'EMBEDDING_SYNC_FAILED' };
}

export async function reindexAllEquipmentEmbeddings(options = {}) {
  const {
    filter: rawFilter = {},
    batchSize: rawBatchSize = 20,
    maxRetries = 3,
    retryBaseDelayMs = 500,
    sleepFn = defaultSleep,
    resume = false,
    resumeAfterId = null,
    force = false,
    checkpointFile = null,
    lockKey = REINDEX_LOCK_KEY,
    lockTtlMs = DEFAULT_REINDEX_LOCK_TTL_MS,
    skipLock = false,
    onBatchProgress = null
  } = options;

  const batchSize = Math.min(100, Math.max(1, Number.parseInt(batchSizeOrDefault(rawBatchSize), 10) || 20));
  const safeMaxRetries = Math.min(8, Math.max(0, Number.parseInt(maxRetries, 10) || 0));
  const baseFilter = rawFilter && typeof rawFilter === 'object' ? rawFilter : {};
  const config = getEmbeddingConfig();
  const ownerId = `${process.pid}-${crypto.randomUUID()}`;

  if (!skipLock) {
    await acquireReindexLock({ lockKey, ownerId, ttlMs: lockTtlMs });
  }

  let checkpointCursorId = null;
  if (resumeAfterId) {
    if (!mongoose.Types.ObjectId.isValid(resumeAfterId)) {
      if (!skipLock) await releaseReindexLock({ lockKey, ownerId });
      throw buildEmbeddingError('Invalid resumeAfterId ObjectId.', 'INVALID_CURSOR', 400);
    }
    checkpointCursorId = String(resumeAfterId);
  } else if (resume && checkpointFile) {
    const saved = readCheckpointFile(checkpointFile);
    if (saved?.lastProcessedId && mongoose.Types.ObjectId.isValid(saved.lastProcessedId)) {
      checkpointCursorId = String(saved.lastProcessedId);
    }
  }

  const startedAt = Date.now();
  const total = await Equipment.countDocuments(baseFilter);
  const summary = {
    total,
    processed: 0,
    synced: 0,
    skipped: 0,
    failed: 0,
    retried: 0,
    batches: 0,
    elapsedMs: 0,
    elapsedSeconds: 0,
    resumedFromId: checkpointCursorId,
    lastProcessedId: checkpointCursorId,
    errors: []
  };

  let cursorId = checkpointCursorId;

  try {
    while (true) {
      const batchQuery = cursorId
        ? { $and: [baseFilter, { _id: { $gt: new mongoose.Types.ObjectId(cursorId) } }] }
        : baseFilter;

      const batch = await Equipment.find(batchQuery).sort({ _id: 1 }).limit(batchSize).lean();
      if (batch.length === 0) {
        break;
      }

      summary.batches += 1;
      const batchIds = batch.map((doc) => doc._id);

      const [existingDocs, publicConfigDocs] = await Promise.all([
        EquipmentEmbedding.find({ equipment: { $in: batchIds } })
          .select('equipment embedding embeddingModel dimensions embeddingVersion searchableText')
          .lean(),
        AgentConfiguration.find({ equipment: { $in: batchIds } })
          .select('equipment pickupPreference deliveryAvailable deliveryFee specialConditions')
          .lean()
      ]);

      const existingByEqId = new Map(existingDocs.map((d) => [String(d.equipment), d]));
      const publicConfigByEqId = new Map(publicConfigDocs.map((c) => [String(c.equipment), c]));

      for (const item of batch) {
        const eqIdStr = String(item._id);
        summary.processed += 1;

        try {
          const publicOpts = publicConfigByEqId.get(eqIdStr) || null;
          const existingEmb = existingByEqId.get(eqIdStr) || null;

          if (!force && isExistingEmbeddingCurrent(item, existingEmb, publicOpts, config)) {
            summary.skipped += 1;
            continue;
          }

          const res = await syncSingleEquipmentWithRetry(item, {
            ...options,
            maxRetries: safeMaxRetries,
            retryBaseDelayMs,
            sleepFn,
            publicRentalOptions: publicOpts
          });

          summary.retried += res.retriesUsed || 0;
          if (res.synced) {
            summary.synced += 1;
          } else {
            summary.failed += 1;
            summary.errors.push({
              equipmentId: eqIdStr,
              reason: res.reason || 'EMBEDDING_SYNC_FAILED',
              error: String(res.error || '').slice(0, 180)
            });
          }
        } catch (err) {
          summary.failed += 1;
          summary.errors.push({
            equipmentId: eqIdStr,
            reason: err.code || 'BATCH_ITEM_ERROR',
            error: String(err.message || 'Unknown error').slice(0, 180)
          });
        }
      }

      cursorId = String(batch[batch.length - 1]._id);
      summary.lastProcessedId = cursorId;

      if (checkpointFile) {
        writeCheckpointFile(checkpointFile, {
          lastProcessedId: cursorId,
          updatedAt: new Date().toISOString(),
          batches: summary.batches,
          synced: summary.synced,
          skipped: summary.skipped,
          failed: summary.failed
        });
      }

      if (!skipLock) {
        await renewReindexLock({ lockKey, ownerId, ttlMs: lockTtlMs });
      }

      if (typeof onBatchProgress === 'function') {
        const elapsedMs = Math.max(0, Date.now() - startedAt);
        await onBatchProgress({
          batchNumber: summary.batches,
          batchCount: batch.length,
          processed: summary.processed,
          total: summary.total,
          synced: summary.synced,
          skipped: summary.skipped,
          failed: summary.failed,
          retried: summary.retried,
          elapsedMs,
          elapsedSeconds: Number((elapsedMs / 1000).toFixed(2)),
          lastProcessedId: cursorId
        });
      }
    }

    if (checkpointFile) {
      clearCheckpointFile(checkpointFile);
    }

    summary.elapsedMs = Math.max(0, Date.now() - startedAt);
    summary.elapsedSeconds = Number((summary.elapsedMs / 1000).toFixed(2));
    return summary;
  } finally {
    if (!skipLock) {
      await releaseReindexLock({ lockKey, ownerId });
    }
  }
}

function batchSizeOrDefault(rawBatchSize) {
  return rawBatchSize === undefined || rawBatchSize === null ? 20 : rawBatchSize;
}
