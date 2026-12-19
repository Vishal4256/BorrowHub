process.env.NODE_ENV = 'test';
process.env.ADMIN_SECRET_KEY = process.env.ADMIN_SECRET_KEY || 'test-admin-secret-key-12345';

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import app from '../server.js';
import { attachSocketServer } from '../socketServer.js';
import User from '../models/User.js';
import Equipment from '../models/Equipment.js';
import EquipmentEmbedding from '../models/EquipmentEmbedding.js';
import Booking from '../models/Booking.js';
import Message from '../models/Message.js';
import Notification from '../models/Notification.js';
import AgentConfiguration from '../models/AgentConfiguration.js';
import AgentExecutionLog from '../models/AgentExecutionLog.js';
import Negotiation from '../models/Negotiation.js';
import NegotiationOffer from '../models/NegotiationOffer.js';
import { generateToken } from '../middleware/auth.js';

let httpServer;
let baseUrl;
let lenderUser;
let borrowerUser;
let secondBorrowerUser;
let thirdPartyUser;
let unverifiedUser;
let lenderToken;
let borrowerToken;
let secondBorrowerToken;
let thirdPartyToken;
let unverifiedToken;
let eqManual;
let eqAssisted;
let eqAutonomous;
const createdUserIds = [];
const createdEqIds = [];
const createdNegotiationIds = [];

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

  await Promise.all([
    Equipment.createIndexes(),
    Booking.createIndexes(),
    Negotiation.createIndexes(),
    NegotiationOffer.createIndexes(),
    Message.createIndexes()
  ]);

  httpServer = createServer(app);
  attachSocketServer(httpServer, { origin: true, credentials: true });
  httpServer.listen(0);
  await new Promise((resolve) => httpServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  await User.deleteMany({
    email: {
      $in: [
        'neg.lender@test.local',
        'neg.borrower@test.local',
        'neg.borrower2@test.local',
        'neg.third@test.local',
        'neg.unverified@test.local'
      ]
    }
  });

  [lenderUser, borrowerUser, secondBorrowerUser, thirdPartyUser, unverifiedUser] = await User.create([
    {
      name: 'Neg Lender',
      email: 'neg.lender@test.local',
      password: 'Password123!',
      role: 'lender',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'Neg Borrower',
      email: 'neg.borrower@test.local',
      password: 'Password123!',
      role: 'borrower',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'Neg Borrower Two',
      email: 'neg.borrower2@test.local',
      password: 'Password123!',
      role: 'borrower',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'Neg Eavesdropper',
      email: 'neg.third@test.local',
      password: 'Password123!',
      role: 'borrower',
      isEmailVerified: true,
      trustTier: 'Verified Member'
    },
    {
      name: 'Neg Unverified',
      email: 'neg.unverified@test.local',
      password: 'Password123!',
      role: 'borrower',
      isEmailVerified: false
    }
  ]);

  createdUserIds.push(
    lenderUser._id,
    borrowerUser._id,
    secondBorrowerUser._id,
    thirdPartyUser._id,
    unverifiedUser._id
  );
  lenderToken = generateToken(lenderUser);
  borrowerToken = generateToken(borrowerUser);
  secondBorrowerToken = generateToken(secondBorrowerUser);
  thirdPartyToken = generateToken(thirdPartyUser);
  unverifiedToken = generateToken(unverifiedUser);

  [eqManual, eqAssisted, eqAutonomous] = await Equipment.create([
    {
      title: 'Sony FX3 Manual Policy Kit',
      category: 'Cameras & Optics',
      pricePerDay: 1000,
      deposit: 1500,
      location: 'Phagwara, Punjab, India',
      lender: lenderUser._id,
      isAvailable: true
    },
    {
      title: 'Canon C70 Assisted Kit',
      category: 'Cameras & Optics',
      pricePerDay: 1000,
      deposit: 1200,
      location: 'Phagwara, Punjab, India',
      lender: lenderUser._id,
      isAvailable: true
    },
    {
      title: 'DJI Ronin RS4 Autonomous Kit',
      category: 'Cameras & Optics',
      pricePerDay: 1000,
      deposit: 1000,
      location: 'Phagwara, Punjab, India',
      lender: lenderUser._id,
      isAvailable: true
    }
  ]);
  createdEqIds.push(eqManual._id, eqAssisted._id, eqAutonomous._id);

  await AgentConfiguration.create([
    {
      user: lenderUser._id,
      equipment: eqManual._id,
      enabled: true,
      mode: 'manual',
      listedPrice: 1000,
      minimumPrice: 760,
      maxDiscountPercent: 25,
      negotiationEnabled: true,
      autoResponseEnabled: false,
      deliveryAvailable: true,
      deliveryFee: 100,
      securityDeposit: 1500,
      maxNegotiationRounds: 4
    },
    {
      user: lenderUser._id,
      equipment: eqAssisted._id,
      enabled: true,
      mode: 'assisted',
      listedPrice: 1000,
      minimumPrice: 760,
      maxDiscountPercent: 25,
      negotiationEnabled: true,
      autoResponseEnabled: true,
      autoAcceptWithinPolicy: false,
      deliveryAvailable: false,
      securityDeposit: 1200,
      maxNegotiationRounds: 4
    },
    {
      user: lenderUser._id,
      equipment: eqAutonomous._id,
      enabled: true,
      mode: 'autonomous',
      listedPrice: 1000,
      minimumPrice: 760,
      maxDiscountPercent: 25,
      negotiationEnabled: true,
      autoResponseEnabled: true,
      autoAcceptWithinPolicy: true,
      deliveryAvailable: false,
      securityDeposit: 1000,
      maxNegotiationRounds: 3
    }
  ]);
});

test.after(async () => {
  await Booking.deleteMany({ equipment: { $in: createdEqIds } });
  await Message.deleteMany({ $or: [{ sender: { $in: createdUserIds } }, { recipient: { $in: createdUserIds } }] });
  await Notification.deleteMany({ user: { $in: createdUserIds } });
  await NegotiationOffer.deleteMany({ negotiation: { $in: createdNegotiationIds } });
  await Negotiation.deleteMany({ _id: { $in: createdNegotiationIds } });
  await AgentExecutionLog.deleteMany({ user: { $in: createdUserIds } });
  await AgentConfiguration.deleteMany({ user: { $in: createdUserIds } });
  await EquipmentEmbedding.deleteMany({ equipment: { $in: createdEqIds } });
  await Equipment.deleteMany({ _id: { $in: createdEqIds } });
  await User.deleteMany({ _id: { $in: createdUserIds } });
  if (httpServer) {
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await mongoose.disconnect();
});

test('1. Negotiation Manual Workflow -> Counter -> Dual Approval -> Single Transactional Booking', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const baseMs = Date.now();
    const startDate = new Date(baseMs + 86400000 * 5).toISOString();
    const endDate = new Date(baseMs + 86400000 * 7).toISOString();

    // Start negotiation with ₹700 proposal (below private ₹760 floor)
    const startRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqManual._id,
        startDate,
        endDate,
        proposedDailyPrice: 700,
        pickupMethod: 'delivery',
        requirementsSummary: '2-day wedding reception shoot',
        idempotencyKey: 'neg-start-manual-1'
      })
    });
    assert.equal(startRes.status, 201);
    const startData = await startRes.json();
    const negId = startData.negotiation._id;
    createdNegotiationIds.push(negId);

    // Manual mode waits for lender approval & never leaks pendingLenderDraft or 760 to borrower!
    assert.equal(startData.negotiation.status, 'AWAITING_LENDER_APPROVAL');
    assert.equal(startData.negotiation.pendingLenderDraft, undefined);
    assert.ok(!JSON.stringify(startData).includes('760'));

    // Duplicate active negotiation blocked (409 DUPLICATE_NEGOTIATION)
    const dupStart = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqManual._id,
        startDate,
        endDate,
        proposedDailyPrice: 750,
        pickupMethod: 'delivery'
      })
    });
    assert.equal(dupStart.status, 409);

    // Lender inspects -> sees sanitized pendingLenderDraft counter-offer (>= 760)
    const lenderViewRes = await fetch(`${baseUrl}/api/negotiations/${negId}`, {
      headers: { Authorization: `Bearer ${lenderToken}` }
    });
    assert.equal(lenderViewRes.status, 200);
    const lenderView = await lenderViewRes.json();
    assert.equal(lenderView.negotiation.pendingLenderDraft.action, 'counter_offer');
    assert.ok(lenderView.negotiation.pendingLenderDraft.dailyPrice >= 760);

    // Lender approves pending counter-offer draft -> dispatches Round 2 counter to Borrower
    const lenderApproveDraftRes = await fetch(`${baseUrl}/api/negotiations/${negId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lenderToken}` }
    });
    assert.equal(lenderApproveDraftRes.status, 200);
    const afterDraft = await lenderApproveDraftRes.json();
    assert.equal(afterDraft.negotiation.status, 'AWAITING_BORROWER_APPROVAL');
    assert.equal(afterDraft.negotiation.roundCount, 2);
    assert.equal(afterDraft.booking, undefined, 'Booking must NOT be created before Borrower approves');

    // Borrower counters at ₹800/day (Round 3) -> Manual mode awaits Lender approval
    const borrowerCounterRes = await fetch(`${baseUrl}/api/negotiations/${negId}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        dailyPrice: 800,
        pickupMethod: 'delivery',
        messageText: 'Could we agree on ₹800/day with delivery?'
      })
    });
    assert.equal(borrowerCounterRes.status, 201);
    const afterCounter = await borrowerCounterRes.json();
    assert.equal(afterCounter.negotiation.status, 'AWAITING_LENDER_APPROVAL');
    assert.equal(afterCounter.negotiation.roundCount, 3);
    assert.equal(afterCounter.negotiation.borrowerApproved, true);

    // Lender approves Round 3 ₹800 offer -> Dual approval complete -> REAL BOOKING CREATED!
    const finalApproveRes = await fetch(`${baseUrl}/api/negotiations/${negId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lenderToken}` }
    });
    assert.equal(finalApproveRes.status, 200);
    const finalPayload = await finalApproveRes.json();
    assert.equal(finalPayload.negotiation.status, 'BOOKING_CREATED');
    assert.ok(finalPayload.booking?._id, 'Booking document created');
    assert.equal(finalPayload.booking.dailyRate, 800);
    assert.equal(finalPayload.booking.deliveryFee, 100);
    assert.equal(finalPayload.booking.depositHeld, 1500);
    // Server-authoritative math: 800 * 2 days = 1600 subtotal + 100 delivery -> 8% fee = 136 + ₹5 = 1841 total
    assert.equal(finalPayload.booking.subtotal, 1600);
    assert.equal(finalPayload.booking.totalPaid, 1841);

    // Second approve call cannot duplicate booking
    const retryApprove = await fetch(`${baseUrl}/api/negotiations/${negId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${borrowerToken}` }
    });
    assert.equal(retryApprove.status, 409);
    assert.equal(await Booking.countDocuments({ negotiation: negId }), 1);

    // Unified messaging check: Borrower <-> Lender thread contains agent offer & system confirmation messages
    const threadMsgs = await (
      await fetch(`${baseUrl}/api/messages?withUser=${lenderUser._id}`, {
        headers: { Authorization: `Bearer ${borrowerToken}` }
      })
    ).json();
    assert.ok(threadMsgs.some((m) => m.negotiation === negId && m.agentIdentity?.actorType === 'borrower_agent'));
    assert.ok(threadMsgs.some((m) => m.negotiation === negId && m.agentIdentity?.actorType === 'lender_agent'));
    assert.ok(threadMsgs.some((m) => m.negotiation === negId && m.messageType === 'system_status'));
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('2. Assisted vs Autonomous Modes, Round Cap, Duplicate Offer Guard & Real-Time Socket Sync', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const startDate = new Date(Date.now() + 86400000 * 10).toISOString();
    const endDate = new Date(Date.now() + 86400000 * 12).toISOString();

    // Assisted mode: ₹650 offer triggers automatic Lender Agent counter-offer without leaking 760
    const assistedRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqAssisted._id,
        startDate,
        endDate,
        proposedDailyPrice: 650,
        pickupMethod: 'locker'
      })
    });
    assert.equal(assistedRes.status, 201);
    const assistedData = await assistedRes.json();
    const assistedId = assistedData.negotiation._id;
    createdNegotiationIds.push(assistedId);
    assert.equal(assistedData.negotiation.status, 'OFFER_RECEIVED');
    assert.equal(assistedData.negotiation.roundCount, 2);
    assert.ok(assistedData.negotiation.currentOffer.dailyPrice >= 760);

    // Assisted mode: even when borrower offers valid ₹800, final acceptance ALWAYS pauses for lender approval!
    const assistedCounter = await fetch(`${baseUrl}/api/negotiations/${assistedId}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({ dailyPrice: 800, pickupMethod: 'locker' })
    });
    assert.equal(assistedCounter.status, 201);
    const assistedAfter = await assistedCounter.json();
    assert.equal(assistedAfter.negotiation.status, 'AWAITING_LENDER_APPROVAL');
    assert.equal(assistedAfter.negotiation.lenderApproved, false);

    // Duplicate identical offer blocked (409 DUPLICATE_OFFER)
    const dupOffer = await fetch(`${baseUrl}/api/negotiations/${assistedId}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({ dailyPrice: 800, pickupMethod: 'locker' })
    });
    assert.equal(dupOffer.status, 409);

    // Autonomous mode (autoAcceptWithinPolicy: true): valid ₹820 auto-accepts on LENDER side only,
    // transitioning to AWAITING_BORROWER_APPROVAL (never creates booking until Borrower approves!)
    const autoRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqAutonomous._id,
        startDate,
        endDate,
        proposedDailyPrice: 820,
        pickupMethod: 'locker'
      })
    });
    assert.equal(autoRes.status, 201);
    const autoData = await autoRes.json();
    const autoId = autoData.negotiation._id;
    createdNegotiationIds.push(autoId);
    assert.equal(autoData.negotiation.status, 'AWAITING_BORROWER_APPROVAL');
    assert.equal(autoData.negotiation.lenderApproved, true);
    assert.equal(autoData.negotiation.borrowerApproved, false);
    assert.equal(await Booking.countDocuments({ negotiation: autoId }), 0);

    // Borrower approves autonomous offer -> BOOKING_CREATED!
    const borrowerConfirm = await fetch(`${baseUrl}/api/negotiations/${autoId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${borrowerToken}` }
    });
    assert.equal(borrowerConfirm.status, 200);
    const confirmedAuto = await borrowerConfirm.json();
    assert.equal(confirmedAuto.negotiation.status, 'BOOKING_CREATED');
    assert.equal(confirmedAuto.booking.dailyRate, 820);

    // Round limit test on autonomous kit (maxRounds = 3)
    const start2 = new Date(Date.now() + 86400000 * 15).toISOString();
    const end2 = new Date(Date.now() + 86400000 * 17).toISOString();
    const roundRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondBorrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqAutonomous._id,
        startDate: start2,
        endDate: end2,
        proposedDailyPrice: 600,
        pickupMethod: 'locker'
      })
    });
    const roundNeg = (await roundRes.json()).negotiation;
    createdNegotiationIds.push(roundNeg._id);
    assert.equal(roundNeg.roundCount, 2); // R1 borrower 600, R2 auto counter 880

    // R3 borrower counter -> hits maxRounds (3)
    const r3 = await fetch(`${baseUrl}/api/negotiations/${roundNeg._id}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondBorrowerToken}` },
      body: JSON.stringify({ dailyPrice: 700, pickupMethod: 'locker' })
    });
    assert.equal(r3.status, 201);
    assert.equal((await r3.json()).negotiation.roundCount, 3);

    // R4 blocked by maxRounds
    const r4 = await fetch(`${baseUrl}/api/negotiations/${roundNeg._id}/offers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondBorrowerToken}` },
      body: JSON.stringify({ dailyPrice: 740, pickupMethod: 'locker' })
    });
    assert.equal(r4.status, 409);
    assert.equal((await r4.json()).code, 'ROUND_LIMIT_REACHED');
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('3. Security, Privacy Isolation, Expiry, Availability Recheck Failure & Cancel/Reject', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const startDate = new Date(Date.now() + 86400000 * 20).toISOString();
    const endDate = new Date(Date.now() + 86400000 * 22).toISOString();

    // Unverified user blocked
    const unauthNeg = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unverifiedToken}` },
      body: JSON.stringify({
        equipmentId: eqManual._id,
        startDate,
        endDate,
        proposedDailyPrice: 900
      })
    });
    assert.equal(unauthNeg.status, 403);
    assert.equal((await unauthNeg.json()).code, 'EMAIL_NOT_VERIFIED');

    // Create negotiation for security/expiry/recheck checks
    const startRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondBorrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqManual._id,
        startDate,
        endDate,
        proposedDailyPrice: 850,
        pickupMethod: 'locker'
      })
    });
    assert.equal(startRes.status, 201);
    const neg = (await startRes.json()).negotiation;
    createdNegotiationIds.push(neg._id);

    // Third party CANNOT read, offer, message, approve, reject, or cancel
    for (const [method, suffix, body] of [
      ['GET', '', undefined],
      ['POST', '/offers', { dailyPrice: 800 }],
      ['POST', '/message', { text: 'Sneaking in' }],
      ['POST', '/approve', {}],
      ['POST', '/reject', {}],
      ['POST', '/cancel', {}]
    ]) {
      const attempt = await fetch(`${baseUrl}/api/negotiations/${neg._id}${suffix}`, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          Authorization: `Bearer ${thirdPartyToken}`
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      assert.equal(attempt.status, 403, `Third party must receive 403 on ${method} ${suffix}`);
    }

    // Direct Socket.IO verification: eavesdropper cannot join participant negotiation room
    const { io: ioClient } = await import('../../client/node_modules/socket.io-client/build/esm/index.js');
    const [borrowerSocket, lenderSocket, thirdSocket] = await Promise.all([
      new Promise((resolve) => {
        const s = ioClient(baseUrl, { auth: { token: secondBorrowerToken }, transports: ['websocket'] });
        s.on('connect', () => resolve(s));
      }),
      new Promise((resolve) => {
        const s = ioClient(baseUrl, { auth: { token: lenderToken }, transports: ['websocket'] });
        s.on('connect', () => resolve(s));
      }),
      new Promise((resolve) => {
        const s = ioClient(baseUrl, { auth: { token: thirdPartyToken }, transports: ['websocket'] });
        s.on('connect', () => resolve(s));
      })
    ]);

    try {
      const joinDenied = await new Promise((resolve) => {
        thirdSocket.emit('negotiation:join', { negotiationId: neg._id }, resolve);
      });
      assert.equal(joinDenied.success, false);

      const joinAllowed = await new Promise((resolve) => {
        borrowerSocket.emit('negotiation:join', { negotiationId: neg._id }, resolve);
      });
      assert.equal(joinAllowed.success, true);

      // Watch real-time event emission on lender & verify third party receives NOTHING
      let thirdGotRejected = false;
      thirdSocket.on('agent:offer_rejected', () => {
        thirdGotRejected = true;
      });
      const lenderReceivedRejected = new Promise((resolve) => {
        lenderSocket.once('agent:offer_rejected', resolve);
      });

      const rejectRes = await fetch(`${baseUrl}/api/negotiations/${neg._id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondBorrowerToken}` },
        body: JSON.stringify({ reason: 'Changed dates' })
      });
      assert.equal(rejectRes.status, 200);
      assert.equal((await rejectRes.json()).status || undefined, undefined);
      await lenderReceivedRejected;
      assert.equal(thirdGotRejected, false, 'Private negotiation events must never reach third parties');
    } finally {
      borrowerSocket.disconnect();
      lenderSocket.disconnect();
      thirdSocket.disconnect();
    }

    // Expired offer test
    const expRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqManual._id,
        startDate,
        endDate,
        proposedDailyPrice: 900,
        pickupMethod: 'locker'
      })
    });
    const expNeg = (await expRes.json()).negotiation;
    createdNegotiationIds.push(expNeg._id);
    await NegotiationOffer.updateOne({ _id: expNeg.currentOffer._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    const approveExpired = await fetch(`${baseUrl}/api/negotiations/${expNeg._id}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lenderToken}` }
    });
    assert.equal(approveExpired.status, 409);
    assert.equal((await approveExpired.json()).code, 'OFFER_EXPIRED');

    // Availability recheck failure test: another booking grabs dates before final approval
    const recheckStart = new Date(Date.now() + 86400000 * 30);
    const recheckEnd = new Date(Date.now() + 86400000 * 32);
    const raceRes = await fetch(`${baseUrl}/api/negotiations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${borrowerToken}` },
      body: JSON.stringify({
        equipmentId: eqManual._id,
        startDate: recheckStart.toISOString(),
        endDate: recheckEnd.toISOString(),
        proposedDailyPrice: 850,
        pickupMethod: 'locker'
      })
    });
    const raceNeg = (await raceRes.json()).negotiation;
    createdNegotiationIds.push(raceNeg._id);

    // Borrower pre-confirms
    await fetch(`${baseUrl}/api/negotiations/${raceNeg._id}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${borrowerToken}` }
    });

    // Simulate competing direct instant booking taking the dates
    await Booking.create({
      bookingCode: 'BH-RACE1',
      equipment: eqManual._id,
      equipmentTitle: eqManual.title,
      borrower: secondBorrowerUser._id,
      borrowerName: secondBorrowerUser.name,
      lender: lenderUser._id,
      lenderName: lenderUser.name,
      status: 'approved',
      startDate: recheckStart,
      endDate: recheckEnd,
      pickupDate: recheckStart.toDateString(),
      returnDate: recheckEnd.toDateString(),
      days: 2,
      dailyRate: 1000,
      subtotal: 2000,
      totalPaid: 2165
    });

    const conflictedFinalApprove = await fetch(`${baseUrl}/api/negotiations/${raceNeg._id}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lenderToken}` }
    });
    assert.equal(conflictedFinalApprove.status, 409);
    const failedDoc = await Negotiation.findById(raceNeg._id).lean();
    assert.equal(failedDoc.status, 'FAILED');
    assert.equal(await Booking.countDocuments({ negotiation: raceNeg._id }), 0);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});
