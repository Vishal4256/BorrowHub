import express from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import AuditLog from '../models/AuditLog.js';
import Equipment from '../models/Equipment.js';
import Message from '../models/Message.js';
import Notification from '../models/Notification.js';
import Report from '../models/Report.js';
import Review from '../models/Review.js';
import Subscriber from '../models/Subscriber.js';
import User from '../models/User.js';
import { adminOnly, protect } from '../middleware/auth.js';
import { notifyModeration, notifyReportStatus } from '../utils/notifications.js';
import { disconnectUserSockets } from '../utils/realtime.js';
import { createTransactionRunner } from '../utils/transactionRunner.js';
import { updateEquipmentEmbedding } from '../services/ai/embeddingService.js';

const router = express.Router();
const MAX_LIMIT = 50;
const ALLOWED_TRUST_TIERS = ['Community Member', 'Verified Member', 'Suspended'];
const TRUST_TIER_SUSPENSION_REASON = 'Suspended through trust tier moderation.';
const withAdminTransaction = createTransactionRunner();

router.use(protect, adminOnly);

function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return null;
  }
  return { page, limit, skip: (page - 1) * limit };
}

function paginationData(total, { page, limit }) {
  return { total, page, limit, totalPages: Math.ceil(total / limit) || 1 };
}

router.get('/overview', async (req, res) => {
  try {
    const [
      totalUsers,
      verifiedUsers,
      borrowerCount,
      lenderCount,
      adminCount,
      totalListings,
      unavailableListings,
      totalBookings,
      pendingBookings,
      activeBookings,
      completedBookings,
      totalReviews,
      hiddenReviews,
      openReports,
      unreadNotifications,
      totalMessages,
      totalSubscribers,
      recentBookings,
      recentUsers,
      recentEquipment,
      adminBookings
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ isEmailVerified: true }),
      User.countDocuments({ role: 'borrower' }),
      User.countDocuments({ role: 'lender' }),
      User.countDocuments({ role: 'admin' }),
      Equipment.countDocuments(),
      Equipment.countDocuments({ isAvailable: false }),
      Booking.countDocuments(),
      Booking.countDocuments({ status: 'pending' }),
      Booking.countDocuments({ status: { $in: ['approved', 'active'] } }),
      Booking.countDocuments({ status: 'completed' }),
      Review.countDocuments(),
      Review.countDocuments({ isHidden: true }),
      Report.countDocuments({ status: { $in: ['open', 'in_review'] } }),
      Notification.countDocuments({ readAt: null }),
      Message.countDocuments(),
      Subscriber.countDocuments(),
      Booking.find()
        .select('bookingCode borrowerName lenderName equipmentTitle status createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      User.find()
        .select('name email role isEmailVerified trustTier rating reviewsCount createdAt isSuspended')
        .sort({ createdAt: -1, _id: -1 })
        .limit(25)
        .lean(),
      Equipment.find()
        .populate('lender', 'name email role trustTier')
        .sort({ createdAt: -1, _id: -1 })
        .limit(25)
        .lean(),
      Booking.find()
        .populate('borrower', 'name email')
        .populate('lender', 'name email')
        .sort({ createdAt: -1, _id: -1 })
        .limit(25)
        .lean()
    ]);

    res.json({
      stats: {
        users: { total: totalUsers, borrowers: borrowerCount, lenders: lenderCount, admins: adminCount },
        equipment: {
          total: totalListings,
          available: totalListings - unavailableListings,
          unavailable: unavailableListings
        },
        bookings: {
          total: totalBookings,
          pending: pendingBookings,
          activeOrApproved: activeBookings,
          completed: completedBookings
        },
        totalMessages,
        totalSubscribers
      },
      users: recentUsers,
      equipment: recentEquipment,
      bookings: adminBookings,
      counts: {
        totalUsers,
        verifiedUsers,
        totalListings,
        unavailableListings,
        totalBookings,
        pendingBookings,
        activeBookings,
        completedBookings,
        totalReviews,
        hiddenReviews,
        openReports,
        unreadNotifications
      },
      recentBookings
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load admin overview', details: err.message });
  }
});

router.get('/users', async (req, res) => {
  const pagination = parsePagination(req.query);
  if (!pagination) {
    return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
  }
  const filter = {};
  if (req.query.role) {
    if (!['borrower', 'lender', 'admin'].includes(req.query.role)) {
      return res.status(400).json({ error: 'Invalid user role filter.' });
    }
    filter.role = req.query.role;
  }
  if (req.query.status) {
    if (!['active', 'suspended'].includes(req.query.status)) {
      return res.status(400).json({ error: 'Invalid user status filter.' });
    }
    filter.isSuspended = req.query.status === 'suspended' ? true : { $ne: true };
  }
  if (req.query.search) {
    const search = String(req.query.search).trim().slice(0, 100);
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } }
      ];
    }
  }

  try {
    const [users, total] = await Promise.all([
      User.find(filter)
        .select('name email role isEmailVerified trustTier rating reviewsCount createdAt isSuspended suspendedAt suspensionReason')
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      User.countDocuments(filter)
    ]);
    res.json({ users, pagination: paginationData(total, pagination) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve admin user directory', details: err.message });
  }
});

router.get('/users/:userId', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
    return res.status(400).json({ error: 'Invalid user ID format.' });
  }
  try {
    const [user, bookings, listings, auditLogs] = await Promise.all([
      User.findById(req.params.userId)
        .select('name email role isEmailVerified trustTier rating reviewsCount createdAt isSuspended suspendedAt suspendedBy suspensionReason')
        .populate('suspendedBy', 'name email')
        .lean(),
      Booking.find({ $or: [{ borrower: req.params.userId }, { lender: req.params.userId }] })
        .select('bookingCode equipmentTitle status createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Equipment.find({ lender: req.params.userId })
        .select('title category moderationStatus isAvailable createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      AuditLog.find({ entityType: 'user', entityId: req.params.userId })
        .populate('actor', 'name email')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean()
    ]);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({ user, bookings, listings, auditLogs });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve user details', details: err.message });
  }
});

router.patch('/users/:userId/suspension', async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
    return res.status(400).json({ error: 'Invalid user ID format.' });
  }
  const { isSuspended, reason } = req.body || {};
  if (typeof isSuspended !== 'boolean') {
    return res.status(400).json({ error: 'isSuspended must be a boolean.' });
  }
  const normalizedReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
  if (isSuspended && !normalizedReason) {
    return res.status(400).json({ error: 'A reason is required to suspend an account.' });
  }
  if (String(req.params.userId) === String(req.user._id)) {
    return res.status(400).json({ error: 'Administrators cannot change their own suspension status.' });
  }

  try {
    const user = await withAdminTransaction(async (session) => {
      const query = User.findById(req.params.userId).select('+tokenVersion');
      if (session) query.session(session);
      const target = await query;
      if (!target) {
        const error = new Error('User not found.');
        error.statusCode = 404;
        throw error;
      }
      if (target.isSuspended === isSuspended) return target;
      if (isSuspended && target.role === 'admin') {
        const guardQuery = User.findOne({ role: 'admin', isSuspended: { $ne: true } })
          .sort({ _id: 1 })
          .select('+adminGuardVersion');
        if (session) guardQuery.session(session);
        const guardAdmin = await guardQuery;
        if (!guardAdmin) {
          const error = new Error('No active administrator is available.');
          error.statusCode = 409;
          throw error;
        }
        guardAdmin.adminGuardVersion = (guardAdmin.adminGuardVersion || 0) + 1;
        await guardAdmin.save(session ? { session } : {});
        const countQuery = User.countDocuments({ role: 'admin', isSuspended: { $ne: true } });
        if (session) countQuery.session(session);
        const activeAdminCount = await countQuery;
        if (activeAdminCount <= 1) {
          const error = new Error('The last active administrator cannot be suspended.');
          error.statusCode = 409;
          throw error;
        }
      }
      target.isSuspended = isSuspended;
      target.suspendedAt = isSuspended ? new Date() : null;
      target.suspendedBy = isSuspended ? req.user._id : null;
      target.suspensionReason = isSuspended ? normalizedReason : '';
      target.tokenVersion = (target.tokenVersion || 0) + 1;
      await target.save(session ? { session } : {});
      await new AuditLog({
        actor: req.user._id,
        action: isSuspended ? 'user.suspend' : 'user.reactivate',
        entityType: 'user',
        entityId: target._id,
        details: { reason: isSuspended ? normalizedReason : '' }
      }).save(session ? { session } : {});
      return target;
    });

    if (isSuspended) {
      disconnectUserSockets(user._id);
      await notifyModeration(user._id, 'account', user._id, 'suspended', normalizedReason);
    } else {
      await notifyModeration(user._id, 'account', user._id, 'reactivated');
    }
    res.json({
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isSuspended: user.isSuspended,
        suspensionReason: user.suspensionReason
      }
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to update user suspension',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

router.get('/listings', async (req, res) => {
  const pagination = parsePagination(req.query);
  if (!pagination) {
    return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
  }

  try {
    const [listings, total] = await Promise.all([
      Equipment.find()
        .select('title category pricePerDay isAvailable moderationStatus +moderationReason createdAt lender')
        .populate('lender', 'name email')
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Equipment.countDocuments()
    ]);
    res.json({ listings, pagination: paginationData(total, pagination) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve admin listings', details: err.message });
  }
});

router.patch('/users/:userId/moderation', async (req, res) => {
  const { userId } = req.params;
  const { trustTier } = req.body || {};
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ error: 'Invalid user ID format.' });
  }
  if (!ALLOWED_TRUST_TIERS.includes(trustTier)) {
    return res.status(400).json({ error: 'Invalid trust tier.' });
  }
  if (String(userId) === String(req.user._id)) {
    return res.status(400).json({ error: 'Administrators cannot change their own trust tier.' });
  }

  try {
    const user = await withAdminTransaction(async (session) => {
      const query = User.findById(userId).select('+tokenVersion');
      if (session) query.session(session);
      const target = await query;
      if (!target) {
        const error = new Error('User not found.');
        error.statusCode = 404;
        throw error;
      }
      if (target.trustTier === trustTier) return target;

      if (target.role === 'admin' && trustTier === 'Suspended' && target.isSuspended !== true) {
        const guardQuery = User.findOne({
          role: 'admin',
          isSuspended: { $ne: true },
          trustTier: { $ne: 'Suspended' }
        }).sort({ _id: 1 }).select('+adminGuardVersion');
        if (session) guardQuery.session(session);
        const guardAdmin = await guardQuery;
        if (!guardAdmin) {
          const error = new Error('No active administrator is available.');
          error.statusCode = 409;
          throw error;
        }
        guardAdmin.adminGuardVersion = (guardAdmin.adminGuardVersion || 0) + 1;
        await guardAdmin.save(session ? { session } : {});
        const countQuery = User.countDocuments({
          role: 'admin',
          isSuspended: { $ne: true },
          trustTier: { $ne: 'Suspended' },
          _id: { $ne: target._id }
        });
        if (session) countQuery.session(session);
        const activeAdminCount = await countQuery;
        if (activeAdminCount === 0) {
          const error = new Error('The last active administrator cannot be suspended.');
          error.statusCode = 409;
          throw error;
        }
      }

      const previousTrustTier = target.trustTier;
      target.trustTier = trustTier;
      if (trustTier === 'Suspended') {
        target.isSuspended = true;
        target.suspendedAt = new Date();
        target.suspendedBy = req.user._id;
        target.suspensionReason = target.suspensionReason || TRUST_TIER_SUSPENSION_REASON;
      } else if (
        previousTrustTier === 'Suspended' &&
        target.isSuspended === true &&
        target.suspensionReason === TRUST_TIER_SUSPENSION_REASON
      ) {
        target.isSuspended = false;
        target.suspendedAt = null;
        target.suspendedBy = null;
        target.suspensionReason = '';
      }
      target.tokenVersion = (target.tokenVersion || 0) + 1;
      await target.save(session ? { session } : {});
      await new AuditLog({
        actor: req.user._id,
        action: trustTier === 'Suspended' ? 'user.suspend' : 'user.trust_tier',
        entityType: 'user',
        entityId: target._id,
        details: { trustTier }
      }).save(session ? { session } : {});
      return target;
    });

    if (user.trustTier === 'Suspended') {
      disconnectUserSockets(user._id, 'account_suspended');
    }
    await notifyModeration(
      user._id,
      'user',
      user._id,
      user.trustTier === 'Suspended' ? 'suspended' : 'trust_tier_updated',
      ''
    );
    res.json({ success: true, user: { _id: user._id, trustTier: user.trustTier } });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to update user moderation',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

async function updateAdminListingAvailability(req, res) {
  const listingId = req.params.listingId || req.params.equipmentId;
  if (!mongoose.Types.ObjectId.isValid(listingId)) {
    return res.status(400).json({ error: 'Invalid listing ID format.' });
  }
  if (typeof req.body?.isAvailable !== 'boolean') {
    return res.status(400).json({ error: 'isAvailable must be a boolean.' });
  }

  try {
    const listing = await withAdminTransaction(async (session) => {
      const query = Equipment.findById(listingId)
        .select('+bookingVersion +moderationReason +moderatedAt +moderatedBy');
      if (session) query.session(session);
      const current = await query;
      if (!current) {
        const error = new Error('Equipment listing not found.');
        error.statusCode = 404;
        throw error;
      }
      if (current.isAvailable !== req.body.isAvailable) {
        const update = Equipment.updateOne(
          { _id: current._id, isAvailable: current.isAvailable },
          {
            $set: { isAvailable: req.body.isAvailable },
            $inc: { bookingVersion: 1 }
          },
          session ? { session } : {}
        );
        const result = await update;
        if (result.matchedCount !== 1) {
          const error = new Error('Listing availability changed concurrently. Refresh and retry.');
          error.statusCode = 409;
          throw error;
        }
        await new AuditLog({
          actor: req.user._id,
          action: 'equipment.availability',
          entityType: 'equipment',
          entityId: current._id,
          details: { isAvailable: req.body.isAvailable }
        }).save(session ? { session } : {});
      }
      current.isAvailable = req.body.isAvailable;
      return current;
    });
    await updateEquipmentEmbedding(listing).catch((err) => {
      console.error('[BorrowHub Embedding Sync Hook]', {
        equipmentId: String(listing._id),
        action: 'admin_availability',
        error: err.message
      });
    });
    res.json({
      success: true,
      listing: {
        _id: listing._id,
        title: listing.title,
        category: listing.category,
        isAvailable: listing.isAvailable
      }
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to update listing availability',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
}

router.patch('/listings/:listingId/availability', updateAdminListingAvailability);
router.patch('/equipment/:equipmentId/availability', updateAdminListingAvailability);

router.patch('/listings/:listingId/moderation', async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.listingId)) {
        return res.status(400).json({ error: 'Invalid listing ID format.' });
      }
      const { status, reason } = req.body || {};
      if (!['active', 'hidden'].includes(status)) {
        return res.status(400).json({ error: 'status must be active or hidden.' });
      }
      const normalizedReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
      if (status === 'hidden' && !normalizedReason) {
        return res.status(400).json({ error: 'A reason is required to hide a listing.' });
      }

      try {
        const listing = await withAdminTransaction(async (session) => {
          const query = Equipment.findById(req.params.listingId)
            .select('+bookingVersion +moderationReason +moderatedAt +moderatedBy');
          if (session) query.session(session);
          const current = await query;
          if (!current) {
            const error = new Error('Equipment listing not found.');
            error.statusCode = 404;
            throw error;
          }
          if (current.moderationStatus !== status || current.moderationReason !== normalizedReason) {
            current.moderationStatus = status;
            current.moderationReason = status === 'hidden' ? normalizedReason : '';
            current.moderatedAt = status === 'hidden' ? new Date() : null;
            current.moderatedBy = status === 'hidden' ? req.user._id : null;
            current.bookingVersion = (current.bookingVersion || 0) + 1;
            await current.save(session ? { session } : {});
            await new AuditLog({
              actor: req.user._id,
              action: status === 'hidden' ? 'equipment.hide' : 'equipment.restore',
              entityType: 'equipment',
              entityId: current._id,
              details: { reason: status === 'hidden' ? normalizedReason : '' }
            }).save(session ? { session } : {});
          }
          return current;
});
        await updateEquipmentEmbedding(listing).catch((err) => {
          console.error('[BorrowHub Embedding Sync Hook]', {
            equipmentId: String(listing._id),
            action: 'admin_moderation',
            error: err.message
          });
        });
        await notifyModeration(listing.lender, 'listing', listing._id, status === 'hidden' ? 'hidden' : 'restored', normalizedReason);
        res.json({
          success: true,
          listing: {
            _id: listing._id,
            title: listing.title,
            moderationStatus: listing.moderationStatus,
            moderationReason: listing.moderationReason
          }
        });
      } catch (err) {
        res.status(err.statusCode || 500).json({
          error: err.statusCode ? err.message : 'Failed to update listing moderation',
          ...(err.statusCode ? {} : { details: err.message })
        });
      }
    });

router.get('/bookings', async (req, res) => {
      const pagination = parsePagination(req.query);
      if (!pagination) {
        return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
      }
      const filter = {};
      if (req.query.status) {
        if (!['pending', 'approved', 'active', 'completed', 'cancelled'].includes(req.query.status)) {
          return res.status(400).json({ error: 'Invalid booking status filter.' });
        }
        filter.status = req.query.status;
      }
      try {
        const [bookings, total] = await Promise.all([
          Booking.find(filter)
            .populate('borrower', 'name email')
            .populate('lender', 'name email')
            .sort({ createdAt: -1, _id: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .lean(),
          Booking.countDocuments(filter)
        ]);
        res.json({ bookings, pagination: paginationData(total, pagination) });
      } catch (err) {
        res.status(500).json({ error: 'Failed to retrieve admin bookings', details: err.message });
      }
});

router.get('/reports', async (req, res) => {
      const pagination = parsePagination(req.query);
      if (!pagination) {
        return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
      }
      const filter = {};
      if (req.query.status) {
        if (!['open', 'in_review', 'resolved', 'dismissed'].includes(req.query.status)) {
          return res.status(400).json({ error: 'Invalid report status filter.' });
        }
        filter.status = req.query.status;
      }
      try {
        const [reports, total] = await Promise.all([
          Report.find(filter)
            .populate('reporter', 'name email')
            .populate('assignedTo', 'name email')
            .sort({ createdAt: -1, _id: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .lean(),
          Report.countDocuments(filter)
        ]);
        res.json({ reports, pagination: paginationData(total, pagination) });
      } catch (err) {
        res.status(500).json({ error: 'Failed to retrieve reports', details: err.message });
      }
});

router.patch('/reports/:reportId', async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.reportId)) {
        return res.status(400).json({ error: 'Invalid report ID format.' });
      }
      const { status, adminNotes = '' } = req.body || {};
      if (!['open', 'in_review', 'resolved', 'dismissed'].includes(status)) {
        return res.status(400).json({ error: 'Invalid report status.' });
      }
      if (typeof adminNotes !== 'string' || adminNotes.length > 2000) {
        return res.status(400).json({ error: 'adminNotes must be a string of at most 2000 characters.' });
      }
      try {
        const report = await withAdminTransaction(async (session) => {
          const query = Report.findById(req.params.reportId);
          if (session) query.session(session);
          const current = await query;
          if (!current) {
            const error = new Error('Report not found.');
            error.statusCode = 404;
            throw error;
          }
          current.status = status;
          current.adminNotes = adminNotes.trim();
          current.assignedTo = status === 'open' ? null : req.user._id;
          current.resolvedAt = ['resolved', 'dismissed'].includes(status) ? new Date() : null;
          await current.save(session ? { session } : {});
          await new AuditLog({
            actor: req.user._id,
            action: `report.${status}`,
            entityType: 'report',
            entityId: current._id,
            details: { status, adminNotes: current.adminNotes }
          }).save(session ? { session } : {});
          return current;
        });
        await notifyReportStatus(report);
        res.json({ success: true, report });
      } catch (err) {
        res.status(err.statusCode || 500).json({
          error: err.statusCode ? err.message : 'Failed to update report',
          ...(err.statusCode ? {} : { details: err.message })
        });
      }
});

router.get('/audit-logs', async (req, res) => {
      const pagination = parsePagination(req.query);
      if (!pagination) {
        return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
      }
      const filter = {};
      if (req.query.entityType) {
        if (!['user', 'equipment', 'booking', 'review', 'report'].includes(req.query.entityType)) {
          return res.status(400).json({ error: 'Invalid audit entity type filter.' });
        }
        filter.entityType = req.query.entityType;
      }
      try {
        const [logs, total] = await Promise.all([
          AuditLog.find(filter)
            .populate('actor', 'name email')
            .sort({ createdAt: -1, _id: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .lean(),
          AuditLog.countDocuments(filter)
        ]);
        res.json({ auditLogs: logs, pagination: paginationData(total, pagination) });
      } catch (err) {
        res.status(500).json({ error: 'Failed to retrieve audit history', details: err.message });
      }
});

router.get('/reviews', async (req, res) => {
  const pagination = parsePagination(req.query);
  if (!pagination) {
    return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
  }

  try {
    const [reviews, total] = await Promise.all([
      Review.find()
        .populate('reviewer', 'name role')
        .populate('equipment', 'title')
        .populate('booking', 'bookingCode')
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Review.countDocuments()
    ]);
    res.json({ reviews, pagination: paginationData(total, pagination) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve admin reviews', details: err.message });
  }
});

export default router;
