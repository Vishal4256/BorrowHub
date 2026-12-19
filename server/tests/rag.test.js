process.env.NODE_ENV = 'test';
process.env.ADMIN_SECRET_KEY = process.env.ADMIN_SECRET_KEY || 'test-admin-secret-key-12345';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import mongoose from 'mongoose';
import app from '../server.js';
import User from '../models/User.js';
import Equipment from '../models/Equipment.js';
import EquipmentEmbedding, { ATLAS_VECTOR_INDEX_DEFINITION, getVectorIndexName } from '../models/EquipmentEmbedding.js';
import AgentConfiguration from '../models/AgentConfiguration.js';
import Booking from '../models/Booking.js';
import { generateToken } from '../middleware/auth.js';
import {
  buildEquipmentSearchableText,
  generateEmbedding,
  generateEquipmentEmbedding,
  updateEquipmentEmbedding,
  deleteEquipmentEmbedding,
  reindexAllEquipmentEmbeddings,
  normalizeVector
} from '../services/ai/embeddingService.js';
import { searchEquipmentWithRAG } from '../services/ai/retrievalService.js';
import { explainRetrievedEquipment } from '../services/ai/ragService.js';

let server;
let baseUrl;
let lenderUser;
let borrowerUser;
let adminUser;
let unverifiedUser;
let lenderToken;
let borrowerToken;
let adminToken;
let unverifiedToken;
const createdEquipmentIds = [];
const createdBookingIds = [];
const createdUserIds = [];

function makeSyntheticVector(dimensions, weights = []) {
  const vec = new Array(dimensions).fill(0);
  weights.forEach(([idx, val]) => {
    if (idx < dimensions) vec[idx] = val;
  });
  return normalizeVector(vec);
}

test.before(async () => {
  const baseUri =
    process.env.MONGO_TEST_URI ||
    process.env.MONGO_URI ||
    'mongodb://127.0.0.1:27017/borrowhub_test';

  if (mongoose.connection.readyState === 2) {
    await new Promise((resolve, reject) => {
      mongoose.connection.once('open', resolve);
      mongoose.connection.once('error', reject);
    });
  } else if (mongoose.connection.readyState === 0) {
    await mongoose.connect(baseUri, {
      dbName: 'borrowhub_test',
      serverSelectionTimeoutMS: 8000,
      family: 4
    });
  }

  await Equipment.createIndexes();
  await EquipmentEmbedding.createIndexes();

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  await User.deleteMany({ email: { $in: ['rag.lender@test.local', 'rag.borrower@test.local', 'rag.admin@test.local', 'rag.unverified@test.local'] } });

  [lenderUser, borrowerUser, adminUser, unverifiedUser] = await User.create([
    {
      name: 'RAG Lender',
      email: 'rag.lender@test.local',
      password: 'Password123!',
      role: 'lender',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'RAG Borrower',
      email: 'rag.borrower@test.local',
      password: 'Password123!',
      role: 'borrower',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'RAG Admin',
      email: 'rag.admin@test.local',
      password: 'Password123!',
      role: 'admin',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'RAG Unverified',
      email: 'rag.unverified@test.local',
      password: 'Password123!',
      role: 'borrower',
      isEmailVerified: false
    }
  ]);

  createdUserIds.push(lenderUser._id, borrowerUser._id, adminUser._id, unverifiedUser._id);
  lenderToken = generateToken(lenderUser);
  borrowerToken = generateToken(borrowerUser);
  adminToken = generateToken(adminUser);
  unverifiedToken = generateToken(unverifiedUser);
});

test.after(async () => {
  await Booking.deleteMany({ _id: { $in: createdBookingIds } });
  await EquipmentEmbedding.deleteMany({ equipment: { $in: createdEquipmentIds } });
  await Equipment.deleteMany({ _id: { $in: createdEquipmentIds } });
  await User.deleteMany({ _id: { $in: createdUserIds } });
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.disconnect();
});

test('1. RAG Ingestion & Security: Equipment text normalization, embedding generation, and no private leak', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevDim = process.env.EMBEDDING_DIMENSIONS;
  process.env.GEMINI_API_KEY = 'fake-gemini-key-for-test';
  process.env.EMBEDDING_DIMENSIONS = '8';

  try {
    const sampleEq = {
      _id: new mongoose.Types.ObjectId(),
      lender: lenderUser._id,
      title: 'Sony Alpha A7 IV Mirrorless Kit',
      category: 'Cameras & Optics',
      pricePerDay: 900,
      deposit: 2000,
      location: 'Phagwara, Punjab, India',
      locationDetails: {
        address: 'Phagwara, Punjab, India',
        city: 'Phagwara',
        state: 'Punjab',
        country: 'India',
        coordinates: { type: 'Point', coordinates: [75.7708, 31.224] }
      },
      condition: 'Like New',
      description: 'Full-frame 4K60 wedding photography and cinema camera.',
      includedAccessories: ['24-70mm f/2.8 Lens', '2x NP-FZ100 Batteries'],
      specs: [{ label: 'Brand', value: 'Sony' }, { label: 'Model', value: 'ILCE-7M4' }],
      // Private rule deliberately attached to input object to prove exclusion:
      minimumPrice: 550,
      maxDiscountPercent: 35,
      internalNotes: 'SECRET_MIN_PRICE_NOTE'
    };

    const docText = buildEquipmentSearchableText(sampleEq, {
      deliveryAvailable: true,
      deliveryFee: 150,
      specialConditions: 'Bring valid campus ID at pickup.'
    });
    assert.ok(docText.includes('Sony Alpha A7 IV Mirrorless Kit'));
    assert.ok(docText.includes('Delivery Option: Available (Fee: ₹150)'));
    assert.ok(!docText.includes('550'), 'Private minimum price must never be ingested into RAG text');
    assert.ok(!docText.includes('SECRET_MIN_PRICE_NOTE'), 'Private notes must never enter searchable text');

    const mockFetch = async (url, init) => {
      assert.ok(url.includes('gemini-embedding-001:embedContent'));
      assert.equal(init.headers['x-goog-api-key'], 'fake-gemini-key-for-test');
      const parsed = JSON.parse(init.body);
      assert.equal(parsed.taskType, 'RETRIEVAL_DOCUMENT');
      assert.equal(parsed.outputDimensionality, 8);
      return new Response(
        JSON.stringify({ embedding: { values: makeSyntheticVector(8, [[0, 1], [1, 0.4]]) } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const embedded = await generateEquipmentEmbedding(sampleEq, { fetchImpl: mockFetch });
    assert.equal(embedded.dimensions, 8);
    assert.equal(embedded.vector.length, 8);
    assert.equal(embedded.model, 'gemini-embedding-001');
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDim === undefined) delete process.env.EMBEDDING_DIMENSIONS;
    else process.env.EMBEDDING_DIMENSIONS = prevDim;
  }
});


test('2. RAG Lifecycle Sync: Create, update, admin moderation/availability & delete synchronize EquipmentEmbedding', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevDim = process.env.EMBEDDING_DIMENSIONS;
  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'fake-gemini-key-for-test';
  process.env.EMBEDDING_DIMENSIONS = '8';

  globalThis.fetch = async (url, init) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(init.body);
      const isUpdated = body.content.parts[0].text.includes('Updated Studio Kit');
      return new Response(
        JSON.stringify({
          embedding: {
            values: makeSyntheticVector(8, isUpdated ? [[1, 1]] : [[0, 1]])
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(url, init);
  };

  try {
    // Create via HTTP POST /api/equipment
    const createRes = await fetch(`${baseUrl}/api/equipment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lenderToken}` },
      body: JSON.stringify({
        title: 'RAG Lifecycle Camera',
        category: 'Cameras & Optics',
        pricePerDay: 850,
        location: 'Phagwara, Punjab, India',
        locationDetails: {
          address: 'Phagwara, Punjab, India',
          city: 'Phagwara',
          coordinates: { type: 'Point', coordinates: [75.7708, 31.224] }
        },
        description: '4K camera body with cage'
      })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    createdEquipmentIds.push(created._id);

    const embAfterCreate = await EquipmentEmbedding.findOne({ equipment: created._id }).lean();
    assert.ok(embAfterCreate, 'Embedding record created automatically on equipment creation');
    assert.equal(embAfterCreate.dimensions, 8);
    assert.equal(embAfterCreate.isAvailable, true);

    // Update via HTTP PUT /api/equipment/:id
    const updateRes = await fetch(`${baseUrl}/api/equipment/${created._id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${lenderToken}` },
      body: JSON.stringify({
        title: 'Updated Studio Kit',
        pricePerDay: 950
      })
    });
    assert.equal(updateRes.status, 200);
    const embAfterUpdate = await EquipmentEmbedding.findOne({ equipment: created._id }).lean();
    assert.equal(embAfterUpdate.title, 'Updated Studio Kit');
    assert.equal(embAfterUpdate.pricePerDay, 950);
    assert.ok(embAfterUpdate.embedding[1] > embAfterUpdate.embedding[0], 'Embedding vector updated after edit');

    // Admin hide -> moderationStatus syncs immediately
    const hideRes = await fetch(`${baseUrl}/api/admin/listings/${created._id}/moderation`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'hidden', reason: 'Audit test hide' })
    });
    assert.equal(hideRes.status, 200);
    const embAfterHide = await EquipmentEmbedding.findOne({ equipment: created._id }).lean();
    assert.equal(embAfterHide.moderationStatus, 'hidden');

    // Delete via HTTP DELETE /api/equipment/:id -> embedding removed
    const delRes = await fetch(`${baseUrl}/api/equipment/${created._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${lenderToken}` }
    });
    assert.equal(delRes.status, 200);
    const embAfterDelete = await EquipmentEmbedding.findOne({ equipment: created._id }).lean();
    assert.equal(embAfterDelete, null, 'Embedding removed when listing deleted');
  } finally {
    globalThis.fetch = originalFetch;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDim === undefined) delete process.env.EMBEDDING_DIMENSIONS;
    else process.env.EMBEDDING_DIMENSIONS = prevDim;
  }
});

test('3. RAG Retrieval & Constraints: Semantic ranking, budget, 2dsphere location, availability, grounding & unverified block', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevDim = process.env.EMBEDDING_DIMENSIONS;
  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'fake-gemini-key-for-test';
  process.env.EMBEDDING_DIMENSIONS = '8';

  try {
    // Seed 4 listings:
    // A: Wedding DSLR in Phagwara, ₹800/day, available -> SHOULD MATCH
    // B: Cinema Drone in Phagwara, ₹1500/day, available -> Filtered by maxPrice=900
    // C: Wedding DSLR in Delhi (~350km away), ₹700/day -> Filtered by 2dsphere 25km radius
    // D: Wedding DSLR in Phagwara, ₹750/day, BUT booked on target dates -> Filtered by date conflict!
    const [eqA, eqB, eqC, eqD] = await Equipment.create([
      {
        title: 'Canon EOS R6 Wedding Mirrorless',
        category: 'Cameras & Optics',
        pricePerDay: 800,
        deposit: 1000,
        location: 'Phagwara, Punjab, India',
        locationDetails: { address: 'Phagwara', city: 'Phagwara', coordinates: { type: 'Point', coordinates: [75.7708, 31.224] } },
        description: 'Ideal low-light wedding photography camera.',
        includedAccessories: ['50mm f/1.8', 'Extra Battery'],
        lender: lenderUser._id,
        isAvailable: true
      },
      {
        title: 'DJI Mavic 3 Cine Drone',
        category: 'Cameras & Optics',
        pricePerDay: 1500,
        location: 'Phagwara, Punjab, India',
        locationDetails: { address: 'Phagwara', city: 'Phagwara', coordinates: { type: 'Point', coordinates: [75.775, 31.225] } },
        description: 'Aerial wedding cinema footage drone.',
        lender: lenderUser._id,
        isAvailable: true
      },
      {
        title: 'Sony A7 III Delhi DSLR',
        category: 'Cameras & Optics',
        pricePerDay: 700,
        location: 'New Delhi, India',
        locationDetails: { address: 'New Delhi', city: 'New Delhi', coordinates: { type: 'Point', coordinates: [77.209, 28.6139] } },
        description: 'Wedding DSLR in Delhi.',
        lender: lenderUser._id,
        isAvailable: true
      },
      {
        title: 'Nikon Z6 Booked Wedding Kit',
        category: 'Cameras & Optics',
        pricePerDay: 750,
        location: 'Phagwara, Punjab, India',
        locationDetails: { address: 'Phagwara', city: 'Phagwara', coordinates: { type: 'Point', coordinates: [75.771, 31.2245] } },
        description: 'Wedding camera already booked.',
        lender: lenderUser._id,
        isAvailable: true
      }
    ]);
    createdEquipmentIds.push(eqA._id, eqB._id, eqC._id, eqD._id);

    const start = new Date(Date.now() + 86400000 * 5);
    const end = new Date(Date.now() + 86400000 * 7);
    const booked = await Booking.create({
      bookingCode: 'BH-RAG01',
      equipment: eqD._id,
      equipmentTitle: eqD.title,
      borrower: borrowerUser._id,
      borrowerName: borrowerUser.name,
      lender: lenderUser._id,
      lenderName: lenderUser.name,
      status: 'approved',
      startDate: start,
      endDate: end,
      pickupDate: start.toDateString(),
      returnDate: end.toDateString(),
      days: 2,
      dailyRate: 750,
      subtotal: 1500,
      totalPaid: 1625
    });
    createdBookingIds.push(booked._id);

    // Sync embeddings via deterministic vector map
    const cameraVector = makeSyntheticVector(8, [[0, 1], [1, 0.5]]);
    const droneVector = makeSyntheticVector(8, [[2, 1]]);
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        const body = JSON.parse(init.body);
        const text = body.content.parts[0].text;
        const vec = text.includes('Drone') ? droneVector : cameraVector;
        return new Response(
          JSON.stringify({ embedding: { values: vec } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    };

    for (const eq of [eqA, eqB, eqC, eqD]) {
      const syncRes = await updateEquipmentEmbedding(eq);
      assert.equal(syncRes.synced, true);
    }

    // Search via retrievalService with ALL hard constraints: budget<=900, Phagwara 25km radius, busy dates excluded
    const constrained = await searchEquipmentWithRAG({
      query: 'DSLR camera for wedding photography',
      maxPrice: 900,
      lat: 31.224,
      lng: 75.7708,
      radiusKm: 25,
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      limit: 5
    });

    assert.equal(constrained.retrievalMode, 'cosine_vector');
    assert.equal(constrained.providerStatus, 'active');
    assert.equal(constrained.items.length, 1);
    assert.equal(String(constrained.items[0]._id), String(eqA._id));
    assert.ok(constrained.items[0].distanceKm <= 25);

    // Semantic ranking without budget filter ranks camera ahead of drone
    const semanticAll = await searchEquipmentWithRAG({
      query: 'DSLR camera for wedding photography',
      lat: 31.224,
      lng: 75.7708,
      radiusKm: 25,
      limit: 5
    });
    assert.equal(String(semanticAll.items[0]._id), String(eqA._id));

    // Auth & mandatory email verification enforcement on POST /api/ai/rag/search
    const unverifiedRes = await fetch(`${baseUrl}/api/ai/rag/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unverifiedToken}` },
      body: JSON.stringify({ query: 'wedding camera' })
    });
    assert.equal(unverifiedRes.status, 403);
    assert.equal((await unverifiedRes.json()).code, 'EMAIL_NOT_VERIFIED');

    // API route end-to-end check + Gemini hallucination guard in explainRetrievedEquipment
    globalThis.fetch = async (url, init) => {
      if (String(url).includes(':embedContent')) {
        return new Response(
          JSON.stringify({ embedding: { values: cameraVector } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).includes(':generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary: 'Canon EOS R6 fits your wedding shoot.',
                        highlights: [
                          { equipmentId: String(eqA._id), reason: 'Fast prime lens & spare battery.' },
                          { equipmentId: '000000000000000000000000', reason: 'Hallucinated item must be stripped!' }
                        ],
                        tradeoffs: 'Single match within budget.',
                        suggestedAccessories: ['50mm f/1.8']
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    };

    const apiSearchRes = await fetch(`${baseUrl}/api/ai/rag/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        query: 'wedding DSLR camera',
        maxPrice: 900,
        lat: 31.224,
        lng: 75.7708,
        radiusKm: 25,
        startDate: start.toISOString(),
        endDate: end.toISOString()
      })
    });
    assert.equal(apiSearchRes.status, 200);
    const ragPayload = await apiSearchRes.json();
    assert.equal(ragPayload.items.length, 1);
    assert.equal(ragPayload.explanation.highlights.length, 1);
    assert.equal(ragPayload.explanation.highlights[0].equipmentId, String(eqA._id));

    // Fallback when Gemini API key is removed
    delete process.env.GEMINI_API_KEY;
    const fallbackExp = await explainRetrievedEquipment({
      query: 'wedding DSLR camera',
      items: constrained.items,
      retrievalResult: constrained
    });
    assert.equal(fallbackExp.providerStatus, 'fallback');
    assert.equal(fallbackExp.groundedInDatabase, true);

    await deleteEquipmentEmbedding(eqA._id);
    assert.equal(await EquipmentEmbedding.findOne({ equipment: eqA._id }), null);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDim === undefined) delete process.env.EMBEDDING_DIMENSIONS;
    else process.env.EMBEDDING_DIMENSIONS = prevDim;
  }
});

test('4. Reindex Production Safety: Batching, 429 exponential retry, failure isolation, version skip, checkpoint resume & lock guard', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevDim = process.env.EMBEDDING_DIMENSIONS;
  process.env.GEMINI_API_KEY = 'fake-gemini-key-for-reindex-test';
  process.env.EMBEDDING_DIMENSIONS = '8';

  const checkpointPath = path.join(os.tmpdir(), `borrowhub-test-checkpoint-${Date.now()}.json`);
  const createdCfgIds = [];
  const reindexIds = [];

  try {
    const createdItems = await Equipment.create(
      [1, 2, 3, 4, 5].map((n) => ({
        title: `Reindex Gear Item ${n}`,
        category: 'Cameras & Optics',
        pricePerDay: 500 + n * 50,
        location: 'Phagwara',
        lender: lenderUser._id,
        description: `Camera item ${n} for batched reindexing.`,
        isAvailable: true
      }))
    );
    const sortedItems = [...createdItems].sort((a, b) => String(a._id).localeCompare(String(b._id)));
    for (const doc of sortedItems) {
      createdEquipmentIds.push(doc._id);
      reindexIds.push(doc._id);
    }

    const privCfg = await AgentConfiguration.create({
      user: lenderUser._id,
      equipment: sortedItems[0]._id,
      enabled: true,
      minimumPrice: 444,
      maxDiscountPercent: 40,
      internalNotes: 'ULTRA_SECRET_STRATEGY',
      deliveryAvailable: true,
      deliveryFee: 75
    });
    createdCfgIds.push(privCfg._id);

    const attemptsByTitle = new Map();
    const sleepDelays = [];
    const batchSnapshots = [];

    const firstPassFetch = async (url, init) => {
      const body = JSON.parse(init.body);
      const title = body.title || '';
      const count = (attemptsByTitle.get(title) || 0) + 1;
      attemptsByTitle.set(title, count);

      // Item 2 hits 429 twice before succeeding -> tests exponential backoff & retry count
      if (title === 'Reindex Gear Item 2' && count <= 2) {
        return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429 });
      }
      // Item 4 always fails with 400 -> tests individual failure isolation without losing batch
      if (title === 'Reindex Gear Item 4') {
        return new Response(JSON.stringify({ error: { message: 'Bad text input' } }), { status: 400 });
      }
      return new Response(
        JSON.stringify({ embedding: { values: makeSyntheticVector(8, [[0, 1]]) } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const summary1 = await reindexAllEquipmentEmbeddings({
      filter: { _id: { $in: reindexIds } },
      batchSize: 2,
      maxRetries: 3,
      retryBaseDelayMs: 10,
      sleepFn: async (ms) => {
        sleepDelays.push(ms);
      },
      fetchImpl: firstPassFetch,
      checkpointFile: checkpointPath,
      onBatchProgress: (snap) => {
        batchSnapshots.push(snap);
      }
    });

    assert.equal(summary1.total, 5);
    assert.equal(summary1.processed, 5);
    assert.equal(summary1.synced, 4);
    assert.equal(summary1.skipped, 0);
    assert.equal(summary1.failed, 1);
    assert.equal(summary1.retried, 2);
    assert.equal(summary1.batches, 3);
    assert.ok(typeof summary1.elapsedMs === 'number' && summary1.elapsedMs >= 0);
    assert.ok(typeof summary1.elapsedSeconds === 'number' && summary1.elapsedSeconds >= 0);
    assert.equal(batchSnapshots.length, 3, 'Progress reported after every batch');
    assert.deepEqual(sleepDelays, [10, 20], 'Exponential backoff delays doubled on consecutive 429 retries');
    assert.equal(fs.existsSync(checkpointPath), false, 'Checkpoint cleared on loop completion');

    // Verify private lender rules never leaked into indexed embedding text
    const embItem1 = await EquipmentEmbedding.findOne({ equipment: sortedItems[0]._id }).lean();
    assert.ok(embItem1);
    assert.ok(!embItem1.searchableText.includes('444'));
    assert.ok(!embItem1.searchableText.includes('ULTRA_SECRET_STRATEGY'));
    assert.ok(embItem1.searchableText.includes('Delivery Option: Available (Fee: ₹75)'));

    // Second pass: 4 current-version records skipped, failing record fixed & synced cleanly
    let fetchCallsOnSecondPass = 0;
    const summary2 = await reindexAllEquipmentEmbeddings({
      filter: { _id: { $in: reindexIds } },
      batchSize: 2,
      fetchImpl: async () => {
        fetchCallsOnSecondPass += 1;
        return new Response(
          JSON.stringify({ embedding: { values: makeSyntheticVector(8, [[0, 1]]) } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    });

    assert.equal(summary2.skipped, 4, 'Current model/dimensions/version embeddings skipped');
    assert.equal(summary2.synced, 1, 'Previously failed item synced cleanly');
    assert.equal(summary2.failed, 0);
    assert.equal(fetchCallsOnSecondPass, 1, 'Gemini fetch not called for skipped items');

    // Resumability test: seed checkpoint after batch 1 (items[1]._id) with --resume + --force semantics
    fs.writeFileSync(
      checkpointPath,
      JSON.stringify({ lastProcessedId: String(sortedItems[1]._id) }),
      'utf8'
    );
    const summaryResume = await reindexAllEquipmentEmbeddings({
      filter: { _id: { $in: reindexIds } },
      batchSize: 2,
      resume: true,
      force: true,
      checkpointFile: checkpointPath,
      fetchImpl: async () =>
        new Response(JSON.stringify({ embedding: { values: makeSyntheticVector(8, [[1, 1]]) } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    });
    assert.equal(summaryResume.resumedFromId, String(sortedItems[1]._id));
    assert.equal(summaryResume.processed, 3, 'Resumed after batch 1 without re-processing first 2 items');
    assert.equal(summaryResume.synced, 3);

    // Concurrent lock protection: active lock prevents overlapping execution
    const lockCol = mongoose.connection.collection('reindex_locks');
    await lockCol.updateOne(
      { _id: 'equipment_embedding_reindex' },
      {
        $set: {
          ownerId: 'other-worker-id',
          expiresAt: new Date(Date.now() + 60000)
        }
      },
      { upsert: true }
    );
    await assert.rejects(
      () => reindexAllEquipmentEmbeddings({ filter: { _id: { $in: reindexIds } } }),
      (err) => err.code === 'REINDEX_ALREADY_RUNNING' && err.statusCode === 409
    );
    await lockCol.deleteMany({ _id: 'equipment_embedding_reindex' });
  } finally {
    await AgentConfiguration.deleteMany({ _id: { $in: createdCfgIds } });
    await mongoose.connection.collection('reindex_locks').deleteMany({ _id: 'equipment_embedding_reindex' }).catch(() => {});
    try { fs.unlinkSync(checkpointPath); } catch {}
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDim === undefined) delete process.env.EMBEDDING_DIMENSIONS;
    else process.env.EMBEDDING_DIMENSIONS = prevDim;
  }
});

test('5. Gemini Embedding Contract: 768 dims, empty text, 401/403 auth error, 429 rate limit, timeout, invalid payload & mismatch', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevDim = process.env.EMBEDDING_DIMENSIONS;
  process.env.GEMINI_API_KEY = 'fake-gemini-key-contract';
  process.env.EMBEDDING_DIMENSIONS = '768';

  try {
    // 5.1 Valid description -> 768-dim normalized vector
    const okVec = makeSyntheticVector(768, [[0, 1], [10, 0.5]]);
    const validRes = await generateEmbedding('Camera Canon EOS R6 Kapurthala', {
      taskType: 'RETRIEVAL_DOCUMENT',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(init.body);
        assert.equal(body.outputDimensionality, 768);
        assert.equal(body.taskType, 'RETRIEVAL_DOCUMENT');
        return new Response(JSON.stringify({ embedding: { values: okVec } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    });
    assert.equal(validRes.model, 'gemini-embedding-001');
    assert.equal(validRes.dimensions, 768);
    assert.equal(validRes.vector.length, 768);

    // 5.2 Empty description
    await assert.rejects(
      () => generateEmbedding('   '),
      (err) => err.code === 'INVALID_EMBEDDING_INPUT' && err.statusCode === 400
    );

    // 5.3 Gemini auth failure (401/403 -> non-retryable)
    await assert.rejects(
      () =>
        generateEmbedding('Camera rental', {
          fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'API key invalid' } }), { status: 403 })
        }),
      (err) => err.code === 'EMBEDDING_API_ERROR' && err.httpStatus === 403 && err.retryable === false
    );

    // 5.4 HTTP 429 rate limit -> retryable with retryAfterMs
    await assert.rejects(
      () =>
        generateEmbedding('Camera rental', {
          fetchImpl: async () =>
            new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
              status: 429,
              headers: { 'Retry-After': '2' }
            })
        }),
      (err) => err.code === 'EMBEDDING_RATE_LIMITED' && err.retryable === true && err.retryAfterMs === 2000
    );

    // 5.5 Network timeout (AbortError) -> retryable
    await assert.rejects(
      () =>
        generateEmbedding('Camera rental', {
          fetchImpl: async () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
        }),
      (err) => err.code === 'EMBEDDING_API_ERROR' && err.retryable === true && err.message.includes('timeout')
    );

    // 5.6 Invalid embedding response (missing values)
    await assert.rejects(
      () =>
        generateEmbedding('Camera rental', {
          fetchImpl: async () => new Response(JSON.stringify({ embedding: {} }), { status: 200 })
        }),
      (err) => err.code === 'EMBEDDING_API_ERROR'
    );

    // 5.7 Unexpected vector dimensions (received 4 < 768)
    await assert.rejects(
      () =>
        generateEmbedding('Camera rental', {
          fetchImpl: async () => new Response(JSON.stringify({ embedding: { values: [0.1, 0.2, 0.3, 0.4] } }), { status: 200 })
        }),
      (err) => err.code === 'EMBEDDING_DIMENSION_MISMATCH'
    );
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDim === undefined) delete process.env.EMBEDDING_DIMENSIONS;
    else process.env.EMBEDDING_DIMENSIONS = prevDim;
  }
});

test('6. Atlas Index Name, Error vs Zero-Result Distinction, Fallback Safety & Natural Language Budget Search', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevDim = process.env.EMBEDDING_DIMENSIONS;
  const prevAtlasEnabled = process.env.MONGODB_VECTOR_SEARCH_ENABLED;
  const prevIndexName = process.env.MONGODB_VECTOR_INDEX_NAME;
  const originalFetch = globalThis.fetch;

  process.env.GEMINI_API_KEY = 'fake-gemini-key-atlas-test';
  process.env.EMBEDDING_DIMENSIONS = '8';

  try {
    // 6.1 Dynamic index resolution respects runtime env updates after module import
    process.env.MONGODB_VECTOR_INDEX_NAME = 'autoembed_index';
    assert.equal(getVectorIndexName(), 'autoembed_index');
    assert.equal(ATLAS_VECTOR_INDEX_DEFINITION.name, 'autoembed_index');

    const [kapurCam, priceyCam, unavailableCam] = await Equipment.create([
      {
        title: 'Camera',
        category: 'Photography & Video',
        pricePerDay: 10,
        location: 'Kapurthala, Punjab',
        lender: lenderUser._id,
        description: 'Photography camera in Kapurthala for daily rent.',
        isAvailable: true,
        moderationStatus: 'active'
      },
      {
        title: 'Cinema Camera Pro',
        category: 'Photography & Video',
        pricePerDay: 250,
        location: 'Kapurthala, Punjab',
        lender: lenderUser._id,
        description: 'High-end photography camera above budget.',
        isAvailable: true,
        moderationStatus: 'active'
      },
      {
        title: 'Unavailable Camera',
        category: 'Photography & Video',
        pricePerDay: 10,
        location: 'Kapurthala, Punjab',
        lender: lenderUser._id,
        description: 'Photography camera currently unavailable.',
        isAvailable: false,
        moderationStatus: 'active'
      }
    ]);
    createdEquipmentIds.push(kapurCam._id, priceyCam._id, unavailableCam._id);

    const mockVectorFetch = async () =>
      new Response(JSON.stringify({ embedding: { values: makeSyntheticVector(8, [[0, 1]]) } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    await updateEquipmentEmbedding(kapurCam, { fetchImpl: mockVectorFetch });
    await updateEquipmentEmbedding(priceyCam, { fetchImpl: mockVectorFetch });

    // 6.2 Atlas query with missing/mismatched index falls back safely & NEVER reports atlas_vector
    process.env.MONGODB_VECTOR_SEARCH_ENABLED = 'true';
    const mismatchRes = await searchEquipmentWithRAG({
      query: 'I need a camera for photography in Kapurthala under ₹100 per day.',
      fetchImpl: mockVectorFetch,
      vectorSearchExecutor: async () => [],
      indexStatusChecker: async () => ({ exists: false, ready: false })
    });
    assert.equal(mismatchRes.retrievalMode, 'cosine_vector');
    assert.ok(mismatchRes.disclosure.includes('ATLAS_INDEX_NOT_FOUND'));
    assert.equal(mismatchRes.items.length, 1);
    assert.equal(String(mismatchRes.items[0]._id), String(kapurCam._id));
    assert.equal(mismatchRes.items[0].pricePerDay, 10);

    // 6.3 Atlas query throwing DB/network error falls back cleanly without returning unavailable/over-budget items
    const dbErrRes = await searchEquipmentWithRAG({
      query: 'I need a camera for photography in Kapurthala under ₹100 per day.',
      fetchImpl: mockVectorFetch,
      vectorSearchExecutor: async () => {
        throw new Error('Atlas network timeout');
      }
    });
    assert.equal(dbErrRes.retrievalMode, 'cosine_vector');
    assert.ok(dbErrRes.disclosure.includes('Atlas network timeout'));
    assert.equal(dbErrRes.items.length, 1);
    assert.equal(String(dbErrRes.items[0]._id), String(kapurCam._id));

    // 6.4 Valid Atlas zero-result query (index READY, 0 hits for unrelated item) stays atlas_vector (not error)
    const validZeroRes = await searchEquipmentWithRAG({
      query: 'quantum spectroscope microscope',
      fetchImpl: mockVectorFetch,
      vectorSearchExecutor: async ({ indexName }) => {
        assert.equal(indexName, 'autoembed_index');
        return [];
      },
      indexStatusChecker: async () => ({ exists: true, ready: true })
    });
    assert.equal(validZeroRes.retrievalMode, 'atlas_vector');
    assert.equal(validZeroRes.providerStatus, 'active');
    assert.equal(validZeroRes.items.length, 0);
    assert.equal(validZeroRes.disclosure, undefined);

    // 6.5 Valid Atlas query returning hit reports atlas_vector cleanly
    const validAtlasHit = await searchEquipmentWithRAG({
      query: 'I need a camera for photography in Kapurthala under ₹100 per day.',
      fetchImpl: mockVectorFetch,
      vectorSearchExecutor: async () => [{ equipment: kapurCam._id, score: 0.94 }]
    });
    assert.equal(validAtlasHit.retrievalMode, 'atlas_vector');
    assert.equal(validAtlasHit.items.length, 1);
    assert.equal(String(validAtlasHit.items[0]._id), String(kapurCam._id));

    // 6.6 End-to-End POST /api/ai/rag/search with local cosine mode
    process.env.MONGODB_VECTOR_SEARCH_ENABLED = 'false';
    globalThis.fetch = async (url, init) => {
      if (String(url).includes(':embedContent')) return mockVectorFetch();
      if (String(url).includes(':generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary: 'Matched the Kapurthala ₹10/day Camera within your ₹100 budget.',
                        highlights: [{ equipmentId: String(kapurCam._id), reason: 'Matches Photography in Kapurthala.' }],
                        tradeoffs: 'None',
                        suggestedAccessories: []
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(url, init);
    };

    const httpSearchRes = await fetch(`${baseUrl}/api/ai/rag/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        query: 'I need a camera for photography in Kapurthala under ₹100 per day.'
      })
    });
    assert.equal(httpSearchRes.status, 200);
    const body = await httpSearchRes.json();
    assert.equal(body.retrievalMode, 'cosine_vector');
    assert.equal(body.items.length, 1);
    assert.equal(String(body.items[0]._id), String(kapurCam._id));
    assert.equal(body.items[0].pricePerDay, 10);
    assert.equal(body.items[0].location, 'Kapurthala, Punjab');
  } finally {
    globalThis.fetch = originalFetch;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDim === undefined) delete process.env.EMBEDDING_DIMENSIONS;
    else process.env.EMBEDDING_DIMENSIONS = prevDim;
    if (prevAtlasEnabled === undefined) delete process.env.MONGODB_VECTOR_SEARCH_ENABLED;
    else process.env.MONGODB_VECTOR_SEARCH_ENABLED = prevAtlasEnabled;
    if (prevIndexName === undefined) delete process.env.MONGODB_VECTOR_INDEX_NAME;
    else process.env.MONGODB_VECTOR_INDEX_NAME = prevIndexName;
  }
});
