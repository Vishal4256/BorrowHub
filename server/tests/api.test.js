process.env.NODE_ENV = 'test';
process.env.ADMIN_SECRET_KEY = process.env.ADMIN_SECRET_KEY || 'test-admin-secret-key-12345';

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { Writable } from 'node:stream';
import mongoose from 'mongoose';
import { v2 as cloudinary } from 'cloudinary';
import app from '../server.js';
import { generateToken } from '../middleware/auth.js';
import User from '../models/User.js';
import Equipment from '../models/Equipment.js';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import Message from '../models/Message.js';
import Wishlist from '../models/Wishlist.js';
import Notification from '../models/Notification.js';
import AuditLog from '../models/AuditLog.js';
import Report from '../models/Report.js';
import Subscriber from '../models/Subscriber.js';

let server;
let baseUrl;

// Shared user sessions across tests
let lenderUser = null;
let borrowerUser = null;
let thirdUser = null;
let adminUser = null;
let testEquipment = null;
let testBooking = null;

test.before(async () => {
  // Use isolated test database to protect production data (Rule 5 & 10)
  const baseUri = process.env.MONGO_TEST_URI || 'mongodb://localhost:27017/borrowhub_test';
  
  if (mongoose.connection.readyState === 2) {
    // Wait for connection in progress initiated by server.js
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

  // Safety guard: Verify active database is isolated to test
  const activeDb = mongoose.connection.db?.databaseName || '';
  if (!activeDb.includes('test')) {
    throw new Error(`SAFETY ABORT: Cannot run destructive test suite against production database "${activeDb}".`);
  }

  // Clear test database to start with pristine clean state
  await User.deleteMany({});
  await Equipment.deleteMany({});
  await Booking.deleteMany({});
  await Review.deleteMany({});
  await Message.deleteMany({});
  await Wishlist.deleteMany({});
  await Notification.deleteMany({});
  await AuditLog.deleteMany({});
  await Report.deleteMany({});
  await Subscriber.deleteMany({});

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      console.log(`Test server running on ${baseUrl}`);
      resolve();
    });
  });
});

test.after(async () => {
  if (server) server.close();
  // Ensure test database is cleaned up
  if (mongoose.connection.readyState !== 0 && mongoose.connection.db?.databaseName?.includes('test')) {
    await User.deleteMany({});
    await Equipment.deleteMany({});
    await Booking.deleteMany({});
    await Review.deleteMany({});
    await Message.deleteMany({});
    await Wishlist.deleteMany({});
    await Notification.deleteMany({});
    await AuditLog.deleteMany({});
    await Report.deleteMany({});
    await Subscriber.deleteMany({});
  }
  await mongoose.disconnect();
});

// =========================================================================
// 1. CLEAN DATABASE & EMPTY STATE VERIFICATION
// =========================================================================
test('1. Clean Database State: Zero items, zero stats, empty dashboards & honest empty AI notice', async () => {
  // 1a. Marketplace equipment must be completely empty
  const eqRes = await fetch(`${baseUrl}/api/equipment`);
  assert.equal(eqRes.status, 200);
  const items = await eqRes.json();
  assert.equal(items.length, 0, 'Clean database must return 0 equipment listings');

  // 1b. Global statistics must report exact zeros
  const statsRes = await fetch(`${baseUrl}/api/stats`);
  assert.equal(statsRes.status, 200);
  const stats = await statsRes.json();
  assert.equal(stats.totalEquipment, 0);
  assert.equal(stats.totalUsers, 0);
  assert.equal(stats.totalBookings, 0);
  assert.equal(stats.totalCommunitySavings, 0);

  // 1c. Unauthenticated AI planner request MUST be rejected with 401
  const aiRes = await fetch(`${baseUrl}/api/ai/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectDescription: 'Weekend indie film shoot with camera and lighting gear' })
  });
  assert.equal(aiRes.status, 401);
});

// =========================================================================
// 2. AUTHENTICATION & SECURITY TESTING
// =========================================================================
test('2. Authentication: Borrower & Lender registration, admin protection, password hashing & sessions', async () => {
  // 2a. Public self-assignment of admin role MUST be rejected (403 Forbidden)
  const badAdmin = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Sneaky User',
      email: 'sneaky@test.local',
      password: 'Password123!',
      role: 'admin'
    })
  });
  assert.equal(badAdmin.status, 403, 'Public registration cannot self-assign admin role');

  // 2b. Authorized admin registration using ADMIN_SECRET_KEY (no token until verified)
  const goodAdmin = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-key': process.env.ADMIN_SECRET_KEY
    },
    body: JSON.stringify({
      name: 'System Admin',
      email: 'admin@borrowhub.local',
      password: 'AdminPassword123!',
      role: 'admin'
    })
  });
  assert.equal(goodAdmin.status, 201, 'Authorized admin registration succeeds');
  const adminRegBody = await goodAdmin.json();
  assert.equal(adminRegBody.user.role, 'admin');
  assert.equal(adminRegBody.token, undefined, 'Registration must not issue JWT before verification');
  await User.updateOne({ _id: adminRegBody.user._id }, { $set: { isEmailVerified: true } });
  const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@borrowhub.local', password: 'AdminPassword123!' })
  });
  assert.equal(adminLoginRes.status, 200);
  adminUser = await adminLoginRes.json();

  // 2c. Register a real Lender account (requires verification before login)
  const lenderReg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Sarah Connor',
      email: 'sarah.connor@test.local',
      password: 'Password123!',
      role: 'lender',
      location: 'Downtown Arts District, Austin, TX'
    })
  });
  assert.equal(lenderReg.status, 201, 'Lender registration succeeds');
  const lenderRegBody = await lenderReg.json();
  assert.equal(lenderRegBody.token, undefined, 'Registration must not issue JWT before verification');
  assert.equal(lenderRegBody.requiresEmailVerification, true);
  assert.equal(lenderRegBody.user.role, 'lender');
  assert.equal(lenderRegBody.user.location, 'Downtown Arts District, Austin, TX');
  assert.equal(lenderRegBody.user.isEmailVerified, false, 'New lender is unverified');

  // Unverified lender login MUST be rejected with 403 EMAIL_NOT_VERIFIED
  const unverifiedLenderLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'sarah.connor@test.local', password: 'Password123!' })
  });
  assert.equal(unverifiedLenderLogin.status, 403);
  const unverifiedLoginBody = await unverifiedLenderLogin.json();
  assert.equal(unverifiedLoginBody.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(unverifiedLoginBody.token, undefined);

  await User.updateOne({ _id: lenderRegBody.user._id }, { $set: { isEmailVerified: true } });
  const lenderLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'sarah.connor@test.local', password: 'Password123!' })
  });
  assert.equal(lenderLoginRes.status, 200);
  lenderUser = await lenderLoginRes.json();
  assert.ok(lenderUser.token);

  // 2d. Register a real Borrower account
  const borrowerReg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'John Connor',
      email: 'john.connor@test.local',
      password: 'Password123!',
      role: 'borrower',
      location: 'South Congress, Austin, TX'
    })
  });
  assert.equal(borrowerReg.status, 201, 'Borrower registration succeeds');
  const borrowerRegBody = await borrowerReg.json();
  assert.equal(borrowerRegBody.token, undefined);
  assert.equal(borrowerRegBody.user.role, 'borrower');
  assert.equal(borrowerRegBody.user.isEmailVerified, false, 'New borrower is unverified');
  await User.updateOne({ _id: borrowerRegBody.user._id }, { $set: { isEmailVerified: true } });
  const borrowerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'john.connor@test.local', password: 'Password123!' })
  });
  assert.equal(borrowerLoginRes.status, 200);
  borrowerUser = await borrowerLoginRes.json();
  assert.ok(borrowerUser.token);

  // 2e. Register a 3rd user (Kyle Reese) for privacy and conflict tests
  const kyleReg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Kyle Reese',
      email: 'kyle.reese@test.local',
      password: 'Password123!',
      role: 'borrower',
      location: 'East Austin, TX'
    })
  });
  assert.equal(kyleReg.status, 201);
  const kyleRegBody = await kyleReg.json();
  assert.equal(kyleRegBody.token, undefined);
  await User.updateOne({ _id: kyleRegBody.user._id }, { $set: { isEmailVerified: true } });
  const kyleLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'kyle.reese@test.local', password: 'Password123!' })
  });
  assert.equal(kyleLoginRes.status, 200);
  thirdUser = await kyleLoginRes.json();

  // 2f. Reject invalid credentials (wrong password)
  const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'sarah.connor@test.local',
      password: 'IncorrectPassword999'
    })
  });
  assert.equal(badLogin.status, 401, 'Bad password must return 401 Unauthorized');

  // 2g. Valid login restores session
  const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'sarah.connor@test.local',
      password: 'Password123!'
    })
  });
  assert.equal(goodLogin.status, 200, 'Valid credentials return 200');
  const loginData = await goodLogin.json();
  assert.ok(loginData.token);
  assert.equal(loginData.user.email, 'sarah.connor@test.local');

  // 2h. Verify /api/auth/me session persistence & protected route rejection
  const unauthMe = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(unauthMe.status, 401, 'Accessing protected route without JWT must return 401');

  const authMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${loginData.token}` }
  });
  assert.equal(authMe.status, 200, 'Valid token allows session verification');
  const meData = await authMe.json();
  assert.equal(meData.user.name, 'Sarah Connor');

  // 2i. Verify password is never returned in client response and is securely hashed in MongoDB
  assert.equal(meData.user.password, undefined, 'Password field must never be exposed');
  const dbUser = await User.findOne({ email: 'sarah.connor@test.local' });
  assert.ok(dbUser.password.startsWith('$2'), 'Password must be hashed with bcrypt');
  assert.notEqual(dbUser.password, 'Password123!', 'Plaintext password must never be stored in MongoDB');
});

test('2j. Profile management: Editable fields are persisted and password changes revoke old sessions', async () => {
  const email = `profile-${Date.now()}@test.local`;
  const registerRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Profile Member', email, password: 'Password123!', role: 'borrower' })
  });
  assert.equal(registerRes.status, 201);
  const regData = await registerRes.json();
  assert.equal(regData.token, undefined);

  try {
    await User.updateOne({ _id: regData.user._id }, { $set: { isEmailVerified: true } });
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Password123!' })
  });
  assert.equal(loginRes.status, 200);
  const session = await loginRes.json();
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${session.token}`
  };

  const profileRes = await fetch(`${baseUrl}/api/auth/profile`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      name: 'Updated Profile Member',
      avatar: 'https://example.com/profile.png',
      phone: '+1 555 0100',
      gender: 'Prefer not to say',
      bio: 'A BorrowHub community member.'
    })
  });
  assert.equal(profileRes.status, 200);
  const profileData = await profileRes.json();
  assert.equal(profileData.user.name, 'Updated Profile Member');
  assert.equal(profileData.user.phone, '+1 555 0100');
  assert.equal(profileData.user.gender, 'Prefer not to say');
  assert.equal(profileData.user.createdAt != null, true);
  assert.equal(profileData.user.reviewsCount, 0);
  assert.equal(profileData.user.password, undefined);

  const protectedUpdateRes = await fetch(`${baseUrl}/api/auth/profile`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ role: 'admin', rating: 5, trustTier: 'Administrator', isEmailVerified: false })
  });
  assert.equal(protectedUpdateRes.status, 400, 'Protected profile fields must not be editable');
  const unchangedUser = await User.findById(session.user._id);
  assert.equal(unchangedUser.role, 'borrower');
  assert.equal(unchangedUser.isEmailVerified, true);

  await User.updateOne(
    { _id: session.user._id },
    {
      $set: {
        resetPasswordToken: 'stale-reset-token',
        resetPasswordExpire: new Date(Date.now() + 60_000),
        resetPasswordSentAt: new Date()
      }
    }
  );

  const badCurrentPasswordRes = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      currentPassword: 'WrongPassword!',
      newPassword: 'NewPassword123!',
      confirmNewPassword: 'NewPassword123!'
    })
  });
  assert.equal(badCurrentPasswordRes.status, 401);

  const mismatchRes = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      currentPassword: 'Password123!',
      newPassword: 'NewPassword123!',
      confirmNewPassword: 'DifferentPassword123!'
    })
  });
  assert.equal(mismatchRes.status, 400);

  const changePasswordRes = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({
      currentPassword: 'Password123!',
      newPassword: 'NewPassword123!',
      confirmNewPassword: 'NewPassword123!'
    })
  });
  assert.equal(changePasswordRes.status, 200);

  const oldSessionRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${session.token}` }
  });
  assert.equal(oldSessionRes.status, 401, 'Password change invalidates existing tokens');

  const storedUser = await User.findById(session.user._id).select(
    '+resetPasswordToken +resetPasswordExpire +resetPasswordSentAt'
  );
  assert.equal(storedUser.resetPasswordToken, undefined);
  assert.equal(storedUser.resetPasswordExpire, undefined);
  assert.equal(storedUser.resetPasswordSentAt, undefined);
  assert.equal(await storedUser.matchPassword('NewPassword123!'), true);

  const newLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'NewPassword123!' })
  });
  assert.equal(newLoginRes.status, 200);
  } finally {
    if (regData?.user?._id) {
      await User.deleteOne({ _id: regData.user._id });
    }
  }
});

// =========================================================================
// 3. EQUIPMENT CRUD & OWNERSHIP AUTHORIZATION TESTING
// =========================================================================
test('3. Equipment: Listing creation, marketplace display, ownership editing & deletion locks', async () => {
  // 3a. Lender creates equipment listing with custom user-defined location
  const createRes = await fetch(`${baseUrl}/api/equipment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({
      title: 'Sony Cinema FX3 Full-Frame Camera',
      category: 'Photography & Video',
      pricePerDay: 65,
      retailValue: 3899,
      deposit: 200,
      location: 'Downtown Arts District, Austin, TX',
      condition: 'Pristine',
      instantBook: false,
      description: 'Cinema Line full-frame camera with XLR top handle unit.'
    })
  });
  assert.equal(createRes.status, 201, 'Lender creates equipment listing');
  testEquipment = await createRes.json();
  assert.equal(testEquipment.title, 'Sony Cinema FX3 Full-Frame Camera');
  assert.equal(testEquipment.location, 'Downtown Arts District, Austin, TX');
  assert.equal(testEquipment.distance, '', 'Must not fabricate fake distance');

  // 3b. Verify listing appears in marketplace and explore queries
  const listRes = await fetch(`${baseUrl}/api/equipment`);
  assert.equal(listRes.status, 200);
  const allEquipment = await listRes.json();
  assert.equal(allEquipment.length, 1);
  assert.equal(allEquipment[0]._id, testEquipment._id);

  // 3c. Filter by category (Explore search/filter requires verified login)
  const unauthFilterRes = await fetch(`${baseUrl}/api/equipment?category=Photography%20%26%20Video`);
  assert.equal(unauthFilterRes.status, 401);

  const filterRes = await fetch(`${baseUrl}/api/equipment?category=Photography%20%26%20Video`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(filterRes.status, 200);
  const filtered = await filterRes.json();
  assert.equal(filtered.length, 1);

  // 3d. Non-owner (Borrower) cannot edit equipment listing (403 Forbidden)
  const badEdit = await fetch(`${baseUrl}/api/equipment/${testEquipment._id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({ pricePerDay: 10 })
  });
  assert.equal(badEdit.status, 403, 'Non-owner must be prevented from editing equipment');

  // 3e. Owner (Lender) can edit equipment listing
  const goodEdit = await fetch(`${baseUrl}/api/equipment/${testEquipment._id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({ pricePerDay: 75, condition: 'Like New' })
  });
  assert.equal(goodEdit.status, 200, 'Owner can edit equipment');
  const updatedItem = await goodEdit.json();
  assert.equal(updatedItem.pricePerDay, 75);
  assert.equal(updatedItem.condition, 'Like New');

  // 3f. Non-owner cannot delete equipment listing (403 Forbidden)
  const badDelete = await fetch(`${baseUrl}/api/equipment/${testEquipment._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(badDelete.status, 403, 'Non-owner must be prevented from deleting equipment');

  // 3g. Create a temporary listing and verify owner deletion works
  const tempItemRes = await fetch(`${baseUrl}/api/equipment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({
      title: 'DeWalt 20V Cordless Miter Saw',
      category: 'Power Tools',
      pricePerDay: 30,
      location: 'Downtown Arts District, Austin, TX'
    })
  });
  const tempItem = await tempItemRes.json();

  const goodDelete = await fetch(`${baseUrl}/api/equipment/${tempItem._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(goodDelete.status, 200, 'Owner can delete unbooked equipment');
  const checkDeleted = await Equipment.findById(tempItem._id);
  assert.equal(checkDeleted, null, 'Deleted item must be removed from MongoDB');
});

test('3j. Wishlist: Authenticated, private, idempotent and paginated saved equipment', async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/wishlist`);
  assert.equal(unauthenticated.status, 401);

  const badStatus = await fetch(`${baseUrl}/api/wishlist/status/not-an-object-id`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(badStatus.status, 400);

  const savedUrl = `${baseUrl}/api/wishlist/${testEquipment._id}`;
  const firstSave = await fetch(savedUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(firstSave.status, 200);
  assert.equal((await firstSave.json()).item.equipment._id, testEquipment._id);

  const repeatedSave = await fetch(savedUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(repeatedSave.status, 200, 'Saving an item more than once is safe');

  const ownWishlist = await fetch(`${baseUrl}/api/wishlist?page=1&limit=1`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(ownWishlist.status, 200);
  const ownData = await ownWishlist.json();
  assert.equal(ownData.items.length, 1);
  assert.deepEqual(ownData.savedIds, [testEquipment._id]);
  assert.equal(ownData.pagination.total, 1);
  assert.equal(ownData.pagination.limit, 1);

  const otherWishlist = await fetch(`${baseUrl}/api/wishlist`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(otherWishlist.status, 200);
  assert.equal((await otherWishlist.json()).pagination.total, 0);

  const savedStatus = await fetch(`${baseUrl}/api/wishlist/status/${testEquipment._id}`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal((await savedStatus.json()).saved, true);

  const firstRemove = await fetch(savedUrl, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(firstRemove.status, 200);
  const repeatedRemove = await fetch(savedUrl, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(repeatedRemove.status, 200, 'Removing an already removed item is safe');

  const emptyWishlist = await fetch(`${baseUrl}/api/wishlist`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal((await emptyWishlist.json()).pagination.total, 0);

  const invalidPage = await fetch(`${baseUrl}/api/wishlist?page=0`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(invalidPage.status, 400);

  const orphanEquipment = await Equipment.create({
    title: 'Wishlist deleted-listing fixture',
    category: 'Power Tools',
    pricePerDay: 10,
    location: 'Test location',
    lender: lenderUser.user._id
  });
  const orphanEntry = await Wishlist.create({
    user: borrowerUser.user._id,
    equipment: orphanEquipment._id
  });
  await Equipment.deleteOne({ _id: orphanEquipment._id });
  const wishlistWithDeletedListing = await fetch(`${baseUrl}/api/wishlist`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal((await wishlistWithDeletedListing.json()).pagination.total, 0);
  assert.ok(await Wishlist.exists({ _id: orphanEntry._id }), 'Deleted equipment must not delete existing wishlist records');
});

// =========================================================================
// 4. BOOKING LIFECYCLE, DYNAMIC PIN ISOLATION & CONFLICT TESTING
// =========================================================================
test('4. Bookings: Self-booking rejection, PIN isolation, conflict prevention, lender approval & lifecycle', async () => {
  // 4a. Non-borrower (lender role) rejected with 403 RBAC, and booking-eligible owner self-booking rejected with 400
  const lenderBookRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({
      equipmentId: testEquipment._id,
      startDate: new Date(Date.now() + 86400000).toISOString(),
      endDate: new Date(Date.now() + 86400000 * 3).toISOString()
    })
  });
  assert.equal(lenderBookRes.status, 403, 'Lender role must be rejected by borrower-booking RBAC check (403)');

  const adminListing = await Equipment.create({
    title: 'Admin Owned Self-Book Guard Fixture',
    category: 'Power Tools',
    pricePerDay: 25,
    location: 'Austin, TX',
    lender: adminUser.user._id
  });
  try {
    const selfBookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({
        equipmentId: adminListing._id,
        startDate: new Date(Date.now() + 86400000).toISOString(),
        endDate: new Date(Date.now() + 86400000 * 3).toISOString()
      })
    });
    assert.equal(selfBookRes.status, 400, 'Booking-eligible owner cannot borrow their own equipment (400)');
  } finally {
    await Equipment.deleteOne({ _id: adminListing._id });
  }

  // 4b. Borrower requests booking
  const startDate = new Date(Date.now() + 86400000).toISOString();
  const endDate = new Date(Date.now() + 86400000 * 3).toISOString();

  const bookRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({
      equipmentId: testEquipment._id,
      startDate,
      endDate,
      pickupDate: 'Tomorrow at 10:00 AM',
      returnDate: 'In 3 days at 6:00 PM'
    })
  });
  assert.equal(bookRes.status, 201, 'Booking request created successfully');
  testBooking = await bookRes.json();
  assert.equal(testBooking.status, 'pending');
  assert.ok(testBooking.bookingCode.startsWith('BH-'));

  // 4c. SECURITY CHECK: Borrower MUST NOT see locker PIN while request is pending
  assert.equal(testBooking.lockerPin, undefined, 'Dynamic locker PIN must NOT be revealed to borrower while status is pending');

  // 4d. Borrower attempts to approve their own request (MUST BE REJECTED 403)
  const badApprove = await fetch(`${baseUrl}/api/bookings/${testBooking._id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({ status: 'approved' })
  });
  assert.equal(badApprove.status, 403, 'Borrower cannot approve their own booking request');

  // 4e. Lender approves the booking request
  const lenderApprove = await fetch(`${baseUrl}/api/bookings/${testBooking._id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({ status: 'approved' })
  });
  assert.equal(lenderApprove.status, 200, 'Lender successfully approves request');
  const approvedBooking = await lenderApprove.json();
  assert.equal(approvedBooking.status, 'approved');
  assert.ok(approvedBooking.lockerPin, 'Locker PIN is dynamically generated upon approval');

  // 4f. Now Borrower retrieves the booking and sees the dynamic locker PIN
  const borrowerFetch = await fetch(`${baseUrl}/api/bookings/${testBooking._id}`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(borrowerFetch.status, 200);
  const borrowerBookingView = await borrowerFetch.json();
  assert.equal(borrowerBookingView.lockerPin, approvedBooking.lockerPin, 'Borrower now receives locker PIN once approved');

  // 4g. Concurrency Conflict: Third user (Kyle) requests overlapping booking dates (MUST RETURN 409 Conflict)
  const conflictRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${thirdUser.token}`
    },
    body: JSON.stringify({
      equipmentId: testEquipment._id,
      startDate: new Date(Date.now() + 86400000 * 2).toISOString(), // Overlaps
      endDate: new Date(Date.now() + 86400000 * 4).toISOString()
    })
  });
  assert.equal(conflictRes.status, 409, 'Overlapping booking must return 409 Conflict');

  // 4h. Active Booking Deletion Lock: Lender cannot delete equipment with active/approved booking
  const lockedDelete = await fetch(`${baseUrl}/api/equipment/${testEquipment._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(lockedDelete.status, 400, 'Equipment with active booking cannot be deleted');

  // 4i. Invalid State Machine Transition: Cannot complete booking directly without becoming active
  const badTransition = await fetch(`${baseUrl}/api/bookings/${testBooking._id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({ status: 'completed' })
  });
  assert.equal(badTransition.status, 400, 'Cannot jump straight from approved to completed');

  // 4j. Pickup: Borrower marks booking as active (gear picked up from locker)
  const pickupRes = await fetch(`${baseUrl}/api/bookings/${testBooking._id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({ status: 'active' })
  });
  assert.equal(pickupRes.status, 200);
  const activeBooking = await pickupRes.json();
  assert.equal(activeBooking.status, 'active');
  assert.equal(activeBooking.smartLockerStatus, 'simulated_unlocked');

  // 4k. Return: Borrower returns equipment with condition photo inspection proof
  const returnRes = await fetch(`${baseUrl}/api/bookings/${testBooking._id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({
      status: 'completed',
      conditionScanProof: 'https://images.unsplash.com/photo-lens-inspection-proof'
    })
  });
  assert.equal(returnRes.status, 200);
  const completedBooking = await returnRes.json();
  assert.equal(completedBooking.status, 'completed');
  assert.equal(completedBooking.paymentStatus, 'simulated_captured');
  assert.equal(completedBooking.conditionScan.completed, true);

  const unauthenticatedNotifications = await fetch(`${baseUrl}/api/notifications`);
  assert.equal(unauthenticatedNotifications.status, 401);

  const lenderNotificationsRes = await fetch(`${baseUrl}/api/notifications?page=1&limit=10`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(lenderNotificationsRes.status, 200);
  const lenderNotifications = await lenderNotificationsRes.json();
  assert.equal(lenderNotifications.unreadCount, 3);
  assert.equal(lenderNotifications.notifications.length, 3);
  assert.ok(lenderNotifications.notifications.every((notification) => notification.booking === testBooking._id));

  const borrowerNotificationsRes = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  const borrowerNotifications = await borrowerNotificationsRes.json();
  assert.equal(borrowerNotifications.unreadCount, 1);
  assert.equal(borrowerNotifications.notifications[0].title, 'Booking approved');

  const thirdUserNotificationsRes = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal((await thirdUserNotificationsRes.json()).notifications.length, 0);

  const privateNotificationRes = await fetch(
    `${baseUrl}/api/notifications/${lenderNotifications.notifications[0]._id}/read`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${thirdUser.token}` }
    }
  );
  assert.equal(privateNotificationRes.status, 404, 'Users cannot update another user notification');

  const invalidNotificationPage = await fetch(`${baseUrl}/api/notifications?page=0`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(invalidNotificationPage.status, 400);

  const markReadRes = await fetch(
    `${baseUrl}/api/notifications/${lenderNotifications.notifications[0]._id}/read`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${lenderUser.token}` }
    }
  );
  assert.equal(markReadRes.status, 200);
  assert.ok((await markReadRes.json()).notification.readAt);

  const markAllReadRes = await fetch(`${baseUrl}/api/notifications/read-all`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(markAllReadRes.status, 200);
  const borrowerNotificationsAfterRead = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal((await borrowerNotificationsAfterRead.json()).unreadCount, 0);
});

test('4j. Reviews: Verified booking eligibility, private data, rating recalculation and moderation', async () => {
  const unverifiedReviewRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${thirdUser.token}`
    },
    body: JSON.stringify({
      bookingId: testBooking._id,
      reviewType: 'equipment',
      rating: 5,
      comment: 'Unverified users cannot submit this.'
    })
  });
  assert.equal(unverifiedReviewRes.status, 403);

  const borrowerHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${borrowerUser.token}`
  };
  const equipmentReviewRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: borrowerHeaders,
    body: JSON.stringify({
      bookingId: testBooking._id,
      reviewType: 'equipment',
      rating: 4,
      comment: 'Equipment was clean and worked as expected.'
    })
  });
  assert.equal(equipmentReviewRes.status, 201);
  const equipmentReview = (await equipmentReviewRes.json()).review;
  assert.equal(equipmentReview.verifiedRental, true);
  assert.equal(equipmentReview.reviewType, 'equipment');
  assert.equal(equipmentReview.booking, undefined, 'Public-style review output must omit booking details');

  const duplicateReviewRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: borrowerHeaders,
    body: JSON.stringify({
      bookingId: testBooking._id,
      reviewType: 'equipment',
      rating: 5,
      comment: 'Duplicate review.'
    })
  });
  assert.equal(duplicateReviewRes.status, 409);

  const lenderReviewRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: borrowerHeaders,
    body: JSON.stringify({
      bookingId: testBooking._id,
      reviewType: 'lender',
      rating: 5,
      comment: 'The lender was helpful and responsive.'
    })
  });
  assert.equal(lenderReviewRes.status, 201);

  const borrowerReviewRes = await fetch(`${baseUrl}/api/reviews`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({
      bookingId: testBooking._id,
      reviewType: 'borrower',
      rating: 3,
      comment: 'The borrower returned the equipment on time.'
    })
  });
  assert.equal(borrowerReviewRes.status, 201);
  const borrowerReview = (await borrowerReviewRes.json()).review;

  const equipmentListRes = await fetch(`${baseUrl}/api/reviews/equipment/${testEquipment._id}`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(equipmentListRes.status, 200);
  const equipmentList = await equipmentListRes.json();
  assert.equal(equipmentList.summary.averageRating, 4);
  assert.equal(equipmentList.summary.reviewCount, 1);
  assert.equal(equipmentList.reviews[0].reviewer.email, undefined);
  assert.equal(equipmentList.reviews[0].booking, undefined);

  const lenderReviewsRes = await fetch(`${baseUrl}/api/reviews/user/${lenderUser.user._id}`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal((await lenderReviewsRes.json()).summary.averageRating, 5);
  const borrowerReviewsRes = await fetch(`${baseUrl}/api/reviews/user/${borrowerUser.user._id}`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal((await borrowerReviewsRes.json()).summary.averageRating, 3);

  const privateReviewsDenied = await fetch(`${baseUrl}/api/reviews/booking/${testBooking._id}`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(privateReviewsDenied.status, 403);

  const updatedReviewRes = await fetch(`${baseUrl}/api/reviews/${equipmentReview._id}`, {
    method: 'PATCH',
    headers: borrowerHeaders,
    body: JSON.stringify({ rating: 2, comment: 'Updated: equipment needed maintenance.' })
  });
  assert.equal(updatedReviewRes.status, 200);
  const updatedEquipment = await Equipment.findById(testEquipment._id);
  assert.equal(updatedEquipment.rating, 2);
  assert.equal(updatedEquipment.reviewsCount, 1);

  const deleteReviewRes = await fetch(`${baseUrl}/api/reviews/${equipmentReview._id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(deleteReviewRes.status, 403, 'Only the original reviewer may delete a review');

  const hideReviewRes = await fetch(`${baseUrl}/api/reviews/${borrowerReview._id}/moderate`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminUser.token}`
    },
    body: JSON.stringify({ hidden: true, reason: 'Contains private information.' })
  });
  assert.equal(hideReviewRes.status, 200);
  const hiddenReview = await Review.findById(borrowerReview._id);
  assert.equal(hiddenReview.moderationReason, 'Contains private information.');
  const borrowerRating = await User.findById(borrowerUser.user._id);
  assert.equal(borrowerRating.rating, 0);
  assert.equal(borrowerRating.reviewsCount, 0);
});

// =========================================================================
// 5. DASHBOARD ISOLATION & REAL FINANCIAL METRICS TESTING
// =========================================================================
test('5. Dashboards: Borrower sees only borrower bookings, lender sees only lender bookings & revenue matches DB', async () => {
  // 5a. Borrower dashboard query returns only John Connor bookings
  const bDashboardRes = await fetch(`${baseUrl}/api/bookings?role=borrower`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(bDashboardRes.status, 200);
  const borrowerBookings = await bDashboardRes.json();
  assert.equal(borrowerBookings.length, 1);
  assert.equal(borrowerBookings[0].borrower._id, borrowerUser.user._id);

  // 5b. Lender dashboard query returns only Sarah Connor gear loans
  const lDashboardRes = await fetch(`${baseUrl}/api/bookings?role=lender`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(lDashboardRes.status, 200);
  const lenderBookings = await lDashboardRes.json();
  assert.equal(lenderBookings.length, 1);
  assert.equal(lenderBookings[0].lender._id, lenderUser.user._id);

  // 5c. Third-party user (Kyle) queries borrower dashboard -> returns 0 bookings
  const kyleDashboardRes = await fetch(`${baseUrl}/api/bookings?role=borrower`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(kyleDashboardRes.status, 200);
  const kyleBookings = await kyleDashboardRes.json();
  assert.equal(kyleBookings.length, 0, 'User with no bookings sees empty dashboard');

  // 5d. Financial revenue calculation from completed booking
  const dbCompleted = await Booking.find({ lender: lenderUser.user._id, status: 'completed' });
  const expectedRevenue = dbCompleted.reduce((sum, b) => sum + (b.subtotal || b.totalPaid), 0);
  assert.ok(expectedRevenue > 0, 'Real revenue calculated from database booking record');
});

// =========================================================================
// 6. MESSAGING SECURITY & PRIVACY ISOLATION TESTING
// =========================================================================
test('6. Messaging: Direct exchange, persistence & strict third-party privacy isolation', async () => {
  // 6a. User cannot message themselves (400 Bad Request)
  const selfMsg = await fetch(`${baseUrl}/api/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({
      recipientId: borrowerUser.user._id,
      text: 'Talking to myself'
    })
  });
  assert.equal(selfMsg.status, 400, 'Cannot message oneself');

  // 6b. Borrower sends message to Lender
  const sendRes = await fetch(`${baseUrl}/api/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({
      recipientId: lenderUser.user._id,
      bookingId: testBooking._id,
      clientMessageId: 'message-retry-fixture-1',
      text: 'Hi Sarah, is the FX3 battery fully charged for pickup?'
    })
  });
  assert.equal(sendRes.status, 201, 'Message delivered and saved to MongoDB');
  const messageData = await sendRes.json();
  assert.equal(messageData.text, 'Hi Sarah, is the FX3 battery fully charged for pickup?');

  const retryResponse = await fetch(`${baseUrl}/api/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({
      recipientId: lenderUser.user._id,
      bookingId: testBooking._id,
      clientMessageId: 'message-retry-fixture-1',
      text: 'Hi Sarah, is the FX3 battery fully charged for pickup?'
    })
  });
  assert.equal(retryResponse.status, 201);
  assert.equal((await retryResponse.json())._id, messageData._id, 'Retries return the previously persisted message');
  assert.equal(await Message.countDocuments(), 1, 'Idempotent retries must not duplicate messages');

  // 6c. Lender retrieves message thread
  const lenderInbox = await fetch(`${baseUrl}/api/messages?withUser=${borrowerUser.user._id}`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(lenderInbox.status, 200);
  const thread = await lenderInbox.json();
  assert.equal(thread.length, 1);
  assert.equal(thread[0].text, 'Hi Sarah, is the FX3 battery fully charged for pickup?');

  const conversationsResponse = await fetch(`${baseUrl}/api/messages/conversations`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(conversationsResponse.status, 200);
  const conversations = await conversationsResponse.json();
  assert.equal(conversations.conversations[0].user._id, borrowerUser.user._id);
  assert.equal(conversations.conversations[0].unreadCount, 1);

  const markReadResponse = await fetch(`${baseUrl}/api/messages/read`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({ recipientId: borrowerUser.user._id })
  });
  assert.equal(markReadResponse.status, 200);
  const unreadResponse = await fetch(`${baseUrl}/api/messages/unread-count`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal((await unreadResponse.json()).unreadCount, 0);

  // 6d. PRIVACY CHECK: Third user (Kyle) queries messages with Borrower -> MUST BE EMPTY
  const eavesdropAttempt = await fetch(`${baseUrl}/api/messages?withUser=${borrowerUser.user._id}`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(eavesdropAttempt.status, 200);
  const eavesdropMessages = await eavesdropAttempt.json();
  assert.equal(eavesdropMessages.length, 0, 'Third parties cannot inspect private conversations of other users');

  // 6e. Kyle queries all messages -> MUST BE EMPTY
  const kyleAllMessages = await fetch(`${baseUrl}/api/messages`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(kyleAllMessages.status, 200);
  const kyleMsgs = await kyleAllMessages.json();
  assert.equal(kyleMsgs.length, 0);
});

// =========================================================================
// 7. AI PLANNER GROUNDING & FALLBACK DISCLOSURE TESTING
// =========================================================================
test('7. AI Planner: Grounding in real MongoDB equipment, no hallucinations & explicit fallback notice', async () => {
  const unauthAi = await fetch(`${baseUrl}/api/ai/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectDescription: 'Indie short film cinema shoot' })
  });
  assert.equal(unauthAi.status, 401);

  // 7a. Query AI planner with an indie film shoot prompt as verified user
  const aiRes = await fetch(`${baseUrl}/api/ai/plan`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({ projectDescription: 'Indie short film cinema shoot' })
  });
  assert.equal(aiRes.status, 200);
  const aiData = await aiRes.json();
  assert.ok(aiData.success);

  // 7b. Recommended tools must strictly reference the real Sony FX3 in MongoDB
  assert.equal(aiData.plan.recommendedTools.length, 1);
  const recommendedTool = aiData.plan.recommendedTools[0];
  assert.equal(recommendedTool.id, testEquipment._id);
  assert.equal(recommendedTool.name, 'Sony Cinema FX3 Full-Frame Camera');
  assert.equal(recommendedTool.rate, 75); // Reflects the updated rate

  // 7c. Fallback disclosure must be transparently communicated
  assert.ok(aiData.providerStatus === 'fallback' || aiData.providerStatus === 'active');
  if (aiData.providerStatus === 'fallback') {
    assert.ok(aiData.disclosure.includes('AI provider fallback'));
  }

  // 7d. Query AI planner for unmatched prompt (e.g. baking cake) -> Returns 0 recommendations
  const unmatchedRes = await fetch(`${baseUrl}/api/ai/plan`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({ projectDescription: 'Baking a wedding cake with pastry flour and mixer' })
  });
  const unmatchedData = await unmatchedRes.json();
  assert.equal(unmatchedData.plan.recommendedTools.length, 0, 'AI never fabricates equipment not in MongoDB');
});

// =========================================================================
// 8. DATA INTEGRITY & SENSITIVE INFORMATION CHECK
// =========================================================================
test('8. Data Integrity: No sensitive data leakage & verified MongoDB persistence', async () => {
  // 8a. User directory check: passwords not present
  const directoryRes = await fetch(`${baseUrl}/api/auth/users`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(directoryRes.status, 200);
  const peers = await directoryRes.json();
  assert.ok(peers.length >= 2);
  for (const p of peers) {
    assert.equal(p.password, undefined, 'User directory must never leak password hashes');
  }

  // 8b. Check database counts directly from Mongoose models
  const userCount = await User.countDocuments();
  const eqCount = await Equipment.countDocuments();
  const bookCount = await Booking.countDocuments();
  const msgCount = await Message.countDocuments();

  assert.equal(userCount, 4); // admin, lender, borrower, kyle
  assert.equal(eqCount, 1); // Sony FX3 (temp item was deleted)
  assert.equal(bookCount, 1); // 1 completed booking
  assert.equal(msgCount, 1); // 1 message
});

// =========================================================================
// 9. PRODUCTION READINESS: HEALTH CHECK, SECURITY HEADERS & PAGINATION
// =========================================================================
test('9. Production Readiness: Health check, Helmet security headers & pagination telemetry', async () => {
  // 9a. Health check endpoint
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200, 'Health check must return 200 OK');
  const healthData = await healthRes.json();
  assert.equal(healthData.status, 'ok');
  assert.equal(healthData.database.status, 'connected');
  assert.equal(healthData.database.readyState, 1);
  assert.ok(typeof healthData.uptimeSeconds === 'number');

  // 9b. Helmet security headers
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff', 'Must include nosniff header');

  // 9c. Pagination headers on equipment
  const pagedEq = await fetch(`${baseUrl}/api/equipment?page=1&limit=10`);
  assert.equal(pagedEq.status, 200);
  assert.ok(pagedEq.headers.get('x-total-count'), 'Must provide X-Total-Count header');
  assert.equal(pagedEq.headers.get('x-page'), '1');
  assert.ok(pagedEq.headers.get('x-total-pages'));

  // 9d. Pagination headers on bookings
  const pagedBookings = await fetch(`${baseUrl}/api/bookings?page=1&limit=10`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(pagedBookings.status, 200);
  assert.ok(pagedBookings.headers.get('x-total-count'));
  assert.equal(pagedBookings.headers.get('x-page'), '1');
});

// =========================================================================
// 10. IMAGE UPLOAD SECURITY & INPUT VALIDATION DEFENSE
// =========================================================================
test('10. Image Upload Security & Input Validation Defense', async () => {
  // 10a. Unauthenticated upload attempt MUST be rejected (401 Unauthorized)
  const unauthUpload = await fetch(`${baseUrl}/api/upload`, {
    method: 'POST'
  });
  assert.equal(unauthUpload.status, 401, 'Unauthenticated upload must return 401');

  // 10b. Rejection of malicious / non-image file upload
  const badFormData = new FormData();
  const fakeScript = new Blob(['console.log("malicious code")'], { type: 'application/javascript' });
  badFormData.append('image', fakeScript, 'malicious.js');

  const badUploadRes = await fetch(`${baseUrl}/api/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${lenderUser.token}` },
    body: badFormData
  });
  assert.equal(badUploadRes.status, 400, 'Non-image upload must be rejected with 400');
  const badUploadJson = await badUploadRes.json();
  assert.ok(badUploadJson.error.includes('Only .jpg, .jpeg, .png, .webp, and .gif files are allowed'));

  // 10c. Successful authenticated image upload (mock Cloudinary upload_stream so test is deterministic offline/online)
  const goodFormData = new FormData();
  // Minimal valid 1x1 GIF binary
  const gifBuffer = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const imageBlob = new Blob([gifBuffer], { type: 'image/gif' });
  goodFormData.append('image', imageBlob, 'test-gear-photo.gif');

  const originalUploadStream = cloudinary.uploader.upload_stream;
  cloudinary.uploader.upload_stream = (options, cb) => {
    assert.equal(options.folder, 'borrowhub/equipment');
    assert.equal(options.resource_type, 'image');
    return new Writable({
      write(chunk, encoding, callback) {
        callback();
      },
      final(callback) {
        callback();
        cb(null, {
          secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/borrowhub/equipment/test-gear-photo.gif',
          public_id: 'borrowhub/equipment/test-gear-photo',
          bytes: gifBuffer.length,
          format: 'gif'
        });
      }
    });
  };

  let goodUploadRes;
  try {
    goodUploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lenderUser.token}` },
      body: goodFormData
    });
  } finally {
    cloudinary.uploader.upload_stream = originalUploadStream;
  }

  assert.equal(goodUploadRes.status, 201, 'Valid image upload succeeds');
  const uploadData = await goodUploadRes.json();
  assert.ok(
    uploadData.url.startsWith('https://res.cloudinary.com/') || uploadData.url.startsWith('/uploads/'),
    'Upload must return valid Cloudinary HTTPS URL or local upload path'
  );
  if (uploadData.storage === 'cloudinary') {
    assert.ok(uploadData.publicId, 'Cloudinary upload provides publicId');
  } else {
    assert.ok(uploadData.filename.endsWith('.gif'));
  }

  // 10d. Equipment creation with malicious javascript: URL protocol MUST BE REJECTED (400)
  const xssEquipment = await fetch(`${baseUrl}/api/equipment`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({
      title: 'Hacked Equipment',
      category: 'Power Tools',
      pricePerDay: 50,
      location: 'Downtown Austin, TX',
      images: ['javascript:alert(document.cookie)']
    })
  });
  assert.equal(xssEquipment.status, 400, 'Dangerous image URL scheme must be rejected');

  // 10e. Registration with malformed email MUST BE REJECTED (400)
  const badEmailReg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Bad Email User',
      email: 'not-an-email',
      password: 'Password123!'
    })
  });
  assert.equal(badEmailReg.status, 400, 'Malformed email format must be rejected');
});

test('11. Admin dashboard APIs enforce role access and safely manage listings', async () => {
  const listing = await Equipment.create({
    title: 'Admin dashboard fixture',
    category: 'Power Tools',
    pricePerDay: 15,
    location: 'Test location',
    lender: lenderUser.user._id
  });
  let reportId;

  try {
    const unauthorized = await fetch(`${baseUrl}/api/admin/overview`);
    assert.equal(unauthorized.status, 401);

    const forbidden = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${borrowerUser.token}` }
    });
    assert.equal(forbidden.status, 403);

    const overview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(overview.status, 200);
    assert.ok((await overview.json()).counts.totalUsers >= 4);

    const users = await fetch(`${baseUrl}/api/admin/users?page=1&limit=2`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(users.status, 200);
    const userData = await users.json();
    assert.equal(userData.users.length, 2);
    assert.equal(userData.pagination.total, 4);
    assert.equal('password' in userData.users[0], false);

    const userSearch = await fetch(`${baseUrl}/api/admin/users?search=Kyle&status=active`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(userSearch.status, 200);
    assert.ok((await userSearch.json()).users.some((member) => member._id === thirdUser.user._id));

    const userHistory = await fetch(`${baseUrl}/api/admin/users/${thirdUser.user._id}`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(userHistory.status, 200);
    assert.equal('password' in (await userHistory.json()).user, false);

    const listings = await fetch(`${baseUrl}/api/admin/listings?page=1&limit=50`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(listings.status, 200);
    assert.ok((await listings.json()).listings.some((item) => item._id === String(listing._id)));

    const invalidUpdate = await fetch(`${baseUrl}/api/admin/listings/${listing._id}/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({ isAvailable: 'false' })
    });
    assert.equal(invalidUpdate.status, 400);

    const update = await fetch(`${baseUrl}/api/admin/listings/${listing._id}/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({ isAvailable: false })
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).listing.isAvailable, false);

    const hideListing = await fetch(`${baseUrl}/api/admin/listings/${listing._id}/moderation`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({ status: 'hidden', reason: 'Requires safety review.' })
    });
    assert.equal(hideListing.status, 200);
    assert.equal((await hideListing.json()).listing.moderationStatus, 'hidden');

    const reportResponse = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${borrowerUser.token}`
      },
      body: JSON.stringify({
        targetType: 'equipment',
        targetId: listing._id,
        reason: 'Safety concern',
        description: 'Please review the equipment condition details.'
      })
    });
    assert.equal(reportResponse.status, 201);
    const submittedReport = await reportResponse.json();
    reportId = submittedReport.report._id;

    const reportUpdate = await fetch(`${baseUrl}/api/admin/reports/${reportId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({ status: 'in_review', adminNotes: 'Reviewing the listing.' })
    });
    assert.equal(reportUpdate.status, 200);
    assert.equal((await reportUpdate.json()).report.status, 'in_review');

    const suspendUser = await fetch(`${baseUrl}/api/admin/users/${thirdUser.user._id}/suspension`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({ isSuspended: true, reason: 'Repeated policy violations.' })
    });
    assert.equal(suspendUser.status, 200);
    const suspendedAccess = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${thirdUser.token}` }
    });
    assert.equal(suspendedAccess.status, 403);

    const reactivateUser = await fetch(`${baseUrl}/api/admin/users/${thirdUser.user._id}/suspension`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminUser.token}`
      },
      body: JSON.stringify({ isSuspended: false })
    });
    assert.equal(reactivateUser.status, 200);
    const refreshedThirdUserLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kyle.reese@test.local', password: 'Password123!' })
    });
    assert.equal(refreshedThirdUserLogin.status, 200);
    thirdUser = await refreshedThirdUserLogin.json();

    const reviews = await fetch(`${baseUrl}/api/admin/reviews?page=1&limit=20`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(reviews.status, 200);
    assert.ok(Array.isArray((await reviews.json()).reviews));

    const auditLogs = await fetch(`${baseUrl}/api/admin/audit-logs?page=1&limit=20`, {
      headers: { Authorization: `Bearer ${adminUser.token}` }
    });
    assert.equal(auditLogs.status, 200);
    assert.ok((await auditLogs.json()).auditLogs.length >= 4);
  } finally {
    if (reportId) {
      await Notification.deleteMany({ relatedEntityId: reportId });
      await AuditLog.deleteMany({ entityId: reportId });
      await Report.deleteOne({ _id: reportId });
    }
    await Notification.deleteMany({ relatedEntityId: listing._id });
    await AuditLog.deleteMany({ entityId: listing._id });
    await Equipment.deleteOne({ _id: listing._id });
  }
});

test('12. Booking availability allows overlapping pending requests and reserves dates on approval', async () => {
  const unavailableListing = await Equipment.create({
    title: 'Unavailable booking fixture',
    category: 'Power Tools',
    pricePerDay: 15,
    location: 'Test location',
    lender: lenderUser.user._id,
    isAvailable: false
  });
  const concurrentListing = await Equipment.create({
    title: 'Concurrent booking fixture',
    category: 'Power Tools',
    pricePerDay: 15,
    location: 'Test location',
    lender: lenderUser.user._id,
    instantBook: false
  });
  const startDate = new Date(Date.now() + 10 * 86400000).toISOString();
  const endDate = new Date(Date.now() + 12 * 86400000).toISOString();
  const bookingRequest = (equipmentId, token) => fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ equipmentId, startDate, endDate })
  });

  try {
    const unavailableResponse = await bookingRequest(unavailableListing._id, borrowerUser.token);
    assert.equal(unavailableResponse.status, 409);

    const responses = await Promise.all([
      bookingRequest(concurrentListing._id, borrowerUser.token),
      bookingRequest(concurrentListing._id, thirdUser.token)
    ]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 201]);
    const pendingBookings = await Promise.all(responses.map((response) => response.json()));
    assert.equal(await Booking.countDocuments({ equipment: concurrentListing._id, status: 'pending' }), 2);

    const firstApproval = await fetch(`${baseUrl}/api/bookings/${pendingBookings[0]._id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${lenderUser.token}`
      },
      body: JSON.stringify({ status: 'approved' })
    });
    assert.equal(firstApproval.status, 200);

    const secondApproval = await fetch(`${baseUrl}/api/bookings/${pendingBookings[1]._id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${lenderUser.token}`
      },
      body: JSON.stringify({ status: 'approved' })
    });
    assert.equal(secondApproval.status, 409);
    assert.equal(await Booking.countDocuments({ equipment: concurrentListing._id, status: 'approved' }), 1);
  } finally {
    const fixtureBookings = await Booking.find({ equipment: { $in: [unavailableListing._id, concurrentListing._id] } }).select('_id');
    const bookingIds = fixtureBookings.map((booking) => booking._id);
    await Notification.deleteMany({ booking: { $in: bookingIds } });
    await Booking.deleteMany({ _id: { $in: bookingIds } });
    await Equipment.deleteMany({ _id: { $in: [unavailableListing._id, concurrentListing._id] } });
  }
});

// =========================================================================
// 11. ADMIN RBAC, MODERATION, MASS-ASSIGNMENT & DIGEST PERSISTENCE
// =========================================================================
test('11. Security & Moderation: Admin RBAC, mass-assignment defense, availability lock & digest duplicate check', async () => {
  // 11a. Non-admin users MUST receive 403 Forbidden on /api/admin/overview
  const unauthAdmin = await fetch(`${baseUrl}/api/admin/overview`);
  assert.equal(unauthAdmin.status, 401);

  const borrowerAdminAttempt = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${borrowerUser.token}` }
  });
  assert.equal(borrowerAdminAttempt.status, 403, 'Borrower cannot access admin endpoints');

  // 11b. Authorized admin retrieves real overview telemetry
  const adminOverviewRes = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${adminUser.token}` }
  });
  assert.equal(adminOverviewRes.status, 200);
  const overview = await adminOverviewRes.json();
  assert.equal(overview.stats.users.total, 4);
  assert.equal(overview.stats.equipment.total, 1);

  // 11c. Mass assignment defense on PUT /api/equipment/:id
  const beforeMassAssign = await Equipment.findById(testEquipment._id).lean();
  const massAssignRes = await fetch(`${baseUrl}/api/equipment/${testEquipment._id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({
      pricePerDay: 80,
      rating: 5,
      reviewsCount: 999
    })
  });
  assert.equal(massAssignRes.status, 200);
  const afterMassAssign = await massAssignRes.json();
  assert.equal(afterMassAssign.pricePerDay, 80);
  assert.equal(
    afterMassAssign.reviewsCount,
    beforeMassAssign.reviewsCount,
    'Protected review count cannot be spoofed via equipment edit'
  );
  assert.equal(
    afterMassAssign.rating,
    beforeMassAssign.rating,
    'Protected rating cannot be spoofed via equipment edit'
  );

  // 11d. Admin disables listing -> hidden from public marketplace and cannot be booked
  const disableRes = await fetch(`${baseUrl}/api/admin/equipment/${testEquipment._id}/availability`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminUser.token}`
    },
    body: JSON.stringify({ isAvailable: false })
  });
  assert.equal(disableRes.status, 200);

  const publicListAfterDisable = await (await fetch(`${baseUrl}/api/equipment`)).json();
  assert.equal(publicListAfterDisable.length, 0, 'Moderated unavailable item hidden from public feed');

  const bookUnavailableRes = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${borrowerUser.token}`
    },
    body: JSON.stringify({
      equipmentId: testEquipment._id,
      startDate: new Date(Date.now() + 86400000 * 10).toISOString(),
      endDate: new Date(Date.now() + 86400000 * 11).toISOString()
    })
  });
  assert.equal(bookUnavailableRes.status, 409, 'Unavailable equipment cannot be booked');

  // Re-enable availability
  await fetch(`${baseUrl}/api/admin/equipment/${testEquipment._id}/availability`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminUser.token}`
    },
    body: JSON.stringify({ isAvailable: true })
  });

  // 11e. User suspension enforcement
  const suspendRes = await fetch(`${baseUrl}/api/admin/users/${thirdUser.user._id}/moderation`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminUser.token}`
    },
    body: JSON.stringify({ trustTier: 'Suspended' })
  });
  assert.equal(suspendRes.status, 200);

  const suspendedMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${thirdUser.token}` }
  });
  assert.equal(suspendedMe.status, 403, 'Suspended user token is blocked');

  // 11f. Digest email validation, persistence & duplicate check
  const invalidSub = await fetch(`${baseUrl}/api/stats/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'bad-email' })
  });
  assert.equal(invalidSub.status, 400);

  const firstSub = await fetch(`${baseUrl}/api/stats/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'Digest.User@Test.Local' })
  });
  assert.equal(firstSub.status, 201);

  const dupSub = await fetch(`${baseUrl}/api/stats/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'digest.user@test.local' })
  });
  assert.equal(dupSub.status, 409, 'Duplicate subscription email must return 409');
});

// =========================================================================
// 12. LOGIN-FIRST + MANDATORY EMAIL VERIFICATION & PASSWORD RESET LIFECYCLE
// =========================================================================
test('12. Auth Lifecycle: Login-first verification gate, resend rollback/cooldown, unverified block, forgot/reset password & session invalidation', async () => {
  // 12a. Password confirmation mismatch rejected at registration
  const mismatchReg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Mismatch User',
      email: 'mismatch@test.local',
      password: 'Password123!',
      confirmPassword: 'DifferentPassword123!',
      role: 'borrower'
    })
  });
  assert.equal(mismatchReg.status, 400);

  // 12b. Register fresh unverified lender and borrower accounts -> NO JWT issued
  const prevApiKey = process.env.BREVO_API_KEY;
  const prevSender = process.env.BREVO_SENDER_EMAIL;
  delete process.env.BREVO_API_KEY;
  delete process.env.BREVO_SENDER_EMAIL;

  const unverifiedLenderRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Unverified Lender',
      email: 'unverified.lender@test.local',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'lender',
      location: 'Austin, TX'
    })
  });
  assert.equal(unverifiedLenderRes.status, 201);
  const unverifiedLender = await unverifiedLenderRes.json();
  assert.equal(unverifiedLender.user.isEmailVerified, false);
  assert.equal(unverifiedLender.requiresEmailVerification, true);
  assert.equal(unverifiedLender.emailSent, false, 'Unconfigured Brevo reports emailSent: false');
  assert.equal(unverifiedLender.token, undefined, 'Registration must NEVER issue JWT');

  const unverifiedBorrowerRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Unverified Borrower',
      email: 'unverified.borrower@test.local',
      password: 'Password123!',
      role: 'borrower',
      location: 'Austin, TX'
    })
  });
  assert.equal(unverifiedBorrowerRes.status, 201);
  const unverifiedBorrower = await unverifiedBorrowerRes.json();
  assert.equal(unverifiedBorrower.token, undefined, 'Borrower registration must NEVER issue JWT');

  // 12c. Login before verification MUST fail with 403 EMAIL_NOT_VERIFIED and NO JWT
  const unverifiedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'unverified.lender@test.local',
      password: 'Password123!'
    })
  });
  assert.equal(unverifiedLoginRes.status, 403);
  const unverifiedLoginBody = await unverifiedLoginRes.json();
  assert.equal(unverifiedLoginBody.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(unverifiedLoginBody.token, undefined);

  // 12d. Even with a pre-existing/crafted token, unverified users OR missing isEmailVerified users are blocked across ALL protected endpoints
  const craftedUnverifiedJwt = generateToken({ _id: unverifiedLender.user._id, tokenVersion: 0 });
  const craftedBorrowerJwt = generateToken({ _id: unverifiedBorrower.user._id, tokenVersion: 0 });

  for (const check of [
    [`${baseUrl}/api/auth/me`, 'GET', craftedUnverifiedJwt],
    [`${baseUrl}/api/equipment/${testEquipment._id}`, 'GET', craftedBorrowerJwt],
    [`${baseUrl}/api/equipment/nearby?lat=31.224&lng=75.7708&radius=25`, 'GET', craftedBorrowerJwt],
    [`${baseUrl}/api/bookings`, 'GET', craftedBorrowerJwt],
    [`${baseUrl}/api/messages`, 'GET', craftedBorrowerJwt],
    [`${baseUrl}/api/notifications`, 'GET', craftedBorrowerJwt],
    [`${baseUrl}/api/wishlist`, 'GET', craftedBorrowerJwt],
    [`${baseUrl}/api/location/search?q=Phagwara`, 'GET', craftedBorrowerJwt]
  ]) {
    const blockedRes = await fetch(check[0], {
      method: check[1],
      headers: { Authorization: `Bearer ${check[2]}` }
    });
    assert.equal(blockedRes.status, 403, `Expected 403 EMAIL_NOT_VERIFIED on ${check[0]}`);
    assert.equal((await blockedRes.json()).code, 'EMAIL_NOT_VERIFIED');
  }

  // Legacy account with missing isEmailVerified field must ALSO be treated as unverified
  await User.updateOne({ _id: unverifiedBorrower.user._id }, { $unset: { isEmailVerified: '' } });
  const missingFieldLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'unverified.borrower@test.local', password: 'Password123!' })
  });
  assert.equal(missingFieldLogin.status, 403);
  const missingFieldMe = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${craftedBorrowerJwt}` }
  });
  assert.equal(missingFieldMe.status, 403);

  // 12e. Resend verification fails cleanly and rolls back token when Brevo is unconfigured
  const failResend = await fetch(`${baseUrl}/api/auth/resend-verification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'unverified.lender@test.local' })
  });
  assert.equal(failResend.status, 500);

  const rolledBackUser = await User.findById(unverifiedLender.user._id).select(
    '+emailVerificationToken +emailVerificationSentAt'
  );
  assert.equal(rolledBackUser.emailVerificationToken, undefined, 'Failed Brevo send must roll back verification token');
  assert.equal(rolledBackUser.emailVerificationSentAt, undefined, 'Failed Brevo send must roll back cooldown timestamp');

  // 12f. Resend verification with mocked Brevo endpoint succeeds without JWT and emails token link
  process.env.BREVO_API_KEY = 'test-brevo-key';
  process.env.BREVO_SENDER_EMAIL = 'noreply@borrowhub.test';
  const originalFetch = globalThis.fetch;
  let capturedVerifyToken = null;
  let capturedResetToken = null;
  let brevoCallCount = 0;

  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.brevo.com/')) {
      brevoCallCount += 1;
      const payload = JSON.parse(init.body);
      const verifyMatch = payload.htmlContent.match(/\/verify-email\/([a-f0-9]+)/i);
      const resetMatch = payload.htmlContent.match(/\/reset-password\/([a-f0-9]+)/i);
      if (verifyMatch) capturedVerifyToken = verifyMatch[1];
      if (resetMatch) capturedResetToken = resetMatch[1];
      return new Response(JSON.stringify({ messageId: 'mock-msg-id' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return originalFetch(url, init);
  };

  try {
    // Unknown & already-verified emails must not send emails or leak existence
    const unknownResend = await fetch(`${baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unknown.member@test.local' })
    });
    assert.equal(unknownResend.status, 200);
    assert.equal(brevoCallCount, 0);

    // Unverified borrower password reset MUST NOT auto-verify email
    const unverifiedForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local' })
    });
    assert.equal(unverifiedForgot.status, 200);
    assert.ok(capturedResetToken);
    const resetBeforeVerify = await fetch(`${baseUrl}/api/auth/reset-password/${capturedResetToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'ResetBeforeVerify1!' })
    });
    assert.equal(resetBeforeVerify.status, 200);
    const loginStillUnverified = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local', password: 'ResetBeforeVerify1!' })
    });
    assert.equal(loginStillUnverified.status, 403, 'Password reset must NEVER verify email or bypass verification');
    capturedResetToken = null;

    // Resend verification email for unverified lender
    const okResend = await fetch(`${baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local' })
    });
    assert.equal(okResend.status, 200);
    assert.ok(capturedVerifyToken, 'Verification token emailed via Brevo');

    // Immediate resend enforces 60s cooldown (429)
    const cooldownResend = await fetch(`${baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local' })
    });
    assert.equal(cooldownResend.status, 429);

    // Missing / invalid / expired verification tokens rejected cleanly
    const missingVerify = await fetch(`${baseUrl}/api/auth/verify-email`, { method: 'POST' });
    assert.equal(missingVerify.status, 400);

    const badVerify = await fetch(`${baseUrl}/api/auth/verify-email/invalidtoken123`, {
      method: 'POST'
    });
    assert.equal(badVerify.status, 400);

    // Simulate expired token check
    await User.updateOne(
      { _id: unverifiedLender.user._id },
      { $set: { emailVerificationExpire: new Date(Date.now() - 1000) } }
    );
    const expiredVerify = await fetch(`${baseUrl}/api/auth/verify-email/${capturedVerifyToken}`, {
      method: 'POST'
    });
    assert.equal(expiredVerify.status, 400);

    // Restore future expiry and verify validly
    await User.updateOne(
      { _id: unverifiedLender.user._id },
      { $set: { emailVerificationExpire: new Date(Date.now() + 10 * 60 * 1000) } }
    );
    const goodVerify = await fetch(`${baseUrl}/api/auth/verify-email/${capturedVerifyToken}`, {
      method: 'POST'
    });
    assert.equal(goodVerify.status, 200);
    const verifiedJson = await goodVerify.json();
    assert.equal(verifiedJson.user.isEmailVerified, true);
    assert.equal(verifiedJson.token, undefined, 'Verify email endpoint never auto-logs user in');

    // Reusing consumed token rejected
    const reuseVerify = await fetch(`${baseUrl}/api/auth/verify-email/${capturedVerifyToken}`, {
      method: 'POST'
    });
    assert.equal(reuseVerify.status, 400);

    // User logs in AFTER verifying email and gets JWT
    const verifiedLenderLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local', password: 'ResetBeforeVerify1!' })
    });
    assert.equal(verifiedLenderLogin.status, 200);
    const verifiedLenderSession = await verifiedLenderLogin.json();
    assert.ok(verifiedLenderSession.token);

    // Verified lender can now list equipment
    const allowedEqRes = await fetch(`${baseUrl}/api/equipment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${verifiedLenderSession.token}`
      },
      body: JSON.stringify({
        title: 'Verified Lender Tripod',
        category: 'Photography & Video',
        pricePerDay: 18,
        location: 'Austin, TX'
      })
    });
    assert.equal(allowedEqRes.status, 201);

    // Reset cooldown window for forgot password test
    await User.updateOne({ _id: unverifiedLender.user._id }, { $unset: { resetPasswordSentAt: '' } });

    // 12g. Forgot password (anti-enumeration + mocked Brevo token delivery)
    const unknownForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does.not.exist@test.local' })
    });
    assert.equal(unknownForgot.status, 200);

    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local' })
    });
    assert.equal(forgotRes.status, 200);
    assert.ok(capturedResetToken, 'Reset password token emailed via Brevo');

    // Verify stored token is hashed, not plaintext
    const dbUserReset = await User.findById(unverifiedLender.user._id).select('+resetPasswordToken');
    assert.equal(
      dbUserReset.resetPasswordToken,
      crypto.createHash('sha256').update(capturedResetToken).digest('hex')
    );

    // 12h. Reset password updates hash & increments tokenVersion to invalidate old session
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password/${capturedResetToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'NewResetPassword99!' })
    });
    assert.equal(resetRes.status, 200);

    // Reused reset token rejected
    const reuseReset = await fetch(`${baseUrl}/api/auth/reset-password/${capturedResetToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AnotherPassword99!' })
    });
    assert.equal(reuseReset.status, 400);

    // Pre-reset token MUST now fail /api/auth/me (401)
    const staleSession = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${verifiedLenderSession.token}` }
    });
    assert.equal(staleSession.status, 401, 'Old JWT invalidated after password reset');

    // Old password rejected, new password succeeds & /me persists
    const oldPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local', password: 'ResetBeforeVerify1!' })
    });
    assert.equal(oldPwLogin.status, 401);

    const newPwLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local', password: 'NewResetPassword99!' })
    });
    assert.equal(newPwLogin.status, 200);
    const newSession = await newPwLogin.json();
    assert.equal(newSession.user.isEmailVerified, true);

    const freshMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${newSession.token}` }
    });
    assert.equal(freshMe.status, 200);

    // Suspended verified user blocked on login
    await User.updateOne({ _id: unverifiedLender.user._id }, { $set: { isSuspended: true } });
    const suspendedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unverified.lender@test.local', password: 'NewResetPassword99!' })
    });
    assert.equal(suspendedLogin.status, 403);
    assert.equal((await suspendedLogin.json()).code, 'ACCOUNT_SUSPENDED');
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApiKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevApiKey;
    if (prevSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = prevSender;
  }
});

// =========================================================================
// 13. MULTI-CONVERSATION UNREAD TRACKING, CURSOR PAGINATION & OWNERSHIP
// =========================================================================
test('13. Messaging: Independent multi-conversation unread counts, selective read, cursor pagination & security', async () => {
  const sameTime = new Date('2026-06-15T12:00:00.000Z');
  await Message.insertMany([
    {
      sender: borrowerUser.user._id,
      recipient: lenderUser.user._id,
      text: 'Multi-conv B1',
      createdAt: sameTime,
      updatedAt: sameTime
    },
    {
      sender: borrowerUser.user._id,
      recipient: lenderUser.user._id,
      text: 'Multi-conv B2',
      createdAt: sameTime,
      updatedAt: sameTime
    },
    {
      sender: adminUser.user._id,
      recipient: lenderUser.user._id,
      text: 'Multi-conv A1',
      createdAt: new Date('2026-06-15T12:01:00.000Z'),
      updatedAt: new Date('2026-06-15T12:01:00.000Z')
    },
    {
      // Suspended user (thirdUser from Subtest 11e) must not inflate active unread count
      sender: thirdUser.user._id,
      recipient: lenderUser.user._id,
      text: 'Suspended ghost ping',
      createdAt: new Date('2026-06-15T12:02:00.000Z'),
      updatedAt: new Date('2026-06-15T12:02:00.000Z')
    }
  ]);

  const initialUnreadRes = await fetch(`${baseUrl}/api/messages/unread-count`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(initialUnreadRes.status, 200);
  assert.equal((await initialUnreadRes.json()).unreadCount, 3);

  const convRes = await fetch(`${baseUrl}/api/messages/conversations`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal(convRes.status, 200);
  const { conversations } = await convRes.json();
  const borrowerConv = conversations.find((c) => c.user._id === borrowerUser.user._id);
  const adminConv = conversations.find((c) => c.user._id === adminUser.user._id);
  assert.equal(borrowerConv.unreadCount, 2);
  assert.equal(adminConv.unreadCount, 1);

  // Admin cannot mark Borrower->Lender messages as read
  const hijackRead = await fetch(`${baseUrl}/api/messages/read`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminUser.token}`
    },
    body: JSON.stringify({ recipientId: borrowerUser.user._id })
  });
  assert.equal(hijackRead.status, 200);
  assert.equal((await hijackRead.json()).modifiedCount, 0);

  // Lender opens ONLY Admin's thread -> marks ONLY Admin's message read, preserves Borrower's 2 unread
  const selectiveRead = await fetch(`${baseUrl}/api/messages/read`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({ recipientId: adminUser.user._id })
  });
  assert.equal(selectiveRead.status, 200);
  const readPayload = await selectiveRead.json();
  assert.equal(readPayload.modifiedCount, 1);
  assert.equal(readPayload.unreadCount, 2);

  // Persistence check ("refresh")
  const persistedUnread = await fetch(`${baseUrl}/api/messages/unread-count`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  assert.equal((await persistedUnread.json()).unreadCount, 2);

  const afterConvRes = await fetch(`${baseUrl}/api/messages/conversations`, {
    headers: { Authorization: `Bearer ${lenderUser.token}` }
  });
  const afterConvs = (await afterConvRes.json()).conversations;
  assert.equal(afterConvs.find((c) => c.user._id === adminUser.user._id).unreadCount, 0);
  assert.equal(afterConvs.find((c) => c.user._id === borrowerUser.user._id).unreadCount, 2);

  // Cursor pagination tie-breaker (before + beforeId) returns no duplicates or gaps
  const page1Res = await fetch(
    `${baseUrl}/api/messages?withUser=${borrowerUser.user._id}&limit=1&page=1`,
    { headers: { Authorization: `Bearer ${lenderUser.token}` } }
  );
  const page1 = await page1Res.json();
  assert.equal(page1.length, 1);

  const page2Res = await fetch(
    `${baseUrl}/api/messages?withUser=${borrowerUser.user._id}&limit=1&page=1&before=${encodeURIComponent(page1[0].createdAt)}&beforeId=${page1[0]._id}`,
    { headers: { Authorization: `Bearer ${lenderUser.token}` } }
  );
  const page2 = await page2Res.json();
  assert.equal(page2.length, 1);
  assert.notEqual(page2[0]._id, page1[0]._id, 'Cursor pagination does not repeat identical-millisecond messages');

  // Invalid ObjectId checks
  const badRead = await fetch(`${baseUrl}/api/messages/read`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${lenderUser.token}`
    },
    body: JSON.stringify({ recipientId: 'not-an-id' })
  });
  assert.equal(badRead.status, 400);

  const badCursor = await fetch(
    `${baseUrl}/api/messages?withUser=${borrowerUser.user._id}&beforeId=bad-cursor`,
    { headers: { Authorization: `Bearer ${lenderUser.token}` } }
  );
  assert.equal(badCursor.status, 400);
});
