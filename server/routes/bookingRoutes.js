import express from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import AuditLog from '../models/AuditLog.js';
import Equipment from '../models/Equipment.js';
import User from '../models/User.js';
import { protect, requireVerifiedEmail } from '../middleware/auth.js';
import { createBookingNotification, notifyBookingStatus } from '../utils/notifications.js';
import { createTransactionRunner } from '../utils/transactionRunner.js';
import { isValidImageUrl } from '../utils/urlValidator.js';

const router = express.Router();
const withBookingTransaction = createTransactionRunner();

function bookingError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Helper to sanitize booking object based on user role and booking status
const sanitizeBooking = (booking, userId, isAdmin) => {
  const b = booking.toObject ? booking.toObject() : { ...booking };
  const borrowerId = b.borrower?._id ? b.borrower._id.toString() : b.borrower?.toString();
  const isBorrower = borrowerId === userId.toString();

  // Security: Do not expose locker PIN to borrower if request is still pending approval
  if (b.status === 'pending' && isBorrower && !isAdmin) {
    delete b.lockerPin;
  }
  return b;
};

// GET /api/bookings - Get user's bookings (as borrower or lender)
router.get('/', protect, async (req, res) => {
  try {
    const { role } = req.query;
    let query = {};

    if (req.user.role === 'admin') {
      if (role === 'borrower') query.borrower = req.user._id;
      if (role === 'lender') query.lender = req.user._id;
    } else {
      if (role === 'borrower') {
        query.borrower = req.user._id;
      } else if (role === 'lender') {
        query.lender = req.user._id;
      } else {
        query.$or = [{ borrower: req.user._id }, { lender: req.user._id }];
      }
    }

    // Pagination support
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
    const skip = (page - 1) * limit;

    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .populate('equipment', 'title category pricePerDay images location deposit')
        .populate('borrower', 'name email avatar rating trustTier location')
        .populate('lender', 'name email avatar rating trustTier location')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Booking.countDocuments(query)
    ]);

    res.setHeader('X-Total-Count', total);
    res.setHeader('X-Page', page);
    res.setHeader('X-Total-Pages', Math.ceil(total / limit) || 1);

    const sanitized = bookings.map((b) => sanitizeBooking(b, req.user._id, req.user.role === 'admin'));
    res.json(sanitized);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve bookings', details: err.message });
  }
});

// GET /api/bookings/:id
router.get('/:id', protect, async (req, res) => {
  try {
    let booking;
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      booking = await Booking.findById(req.params.id)
        .populate('equipment')
        .populate('borrower', 'name email avatar rating trustTier location')
        .populate('lender', 'name email avatar rating trustTier location');
    }

    if (!booking) {
      booking = await Booking.findOne({ bookingCode: req.params.id })
        .populate('equipment')
        .populate('borrower', 'name email avatar rating trustTier location')
        .populate('lender', 'name email avatar rating trustTier location');
    }

    if (!booking) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    // Authorization check
    const isBorrower = booking.borrower._id.toString() === req.user._id.toString();
    const isLender = booking.lender._id.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';

    if (!isBorrower && !isLender && !isAdmin) {
      return res.status(403).json({ error: 'Forbidden: You are not authorized to view this booking' });
    }

    res.json(sanitizeBooking(booking, req.user._id, isAdmin));
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve booking', details: err.message });
  }
});

// POST /api/bookings - Create new booking request with concurrency & overlap check
router.post('/', protect, requireVerifiedEmail, async (req, res) => {
  try {
    const { equipmentId, startDate, endDate, pickupDate, returnDate, handoverMethod } = req.body;

    if (!equipmentId || !mongoose.Types.ObjectId.isValid(equipmentId)) {
      return res.status(400).json({ error: 'A valid equipmentId is required.' });
    }

    if (handoverMethod !== undefined && !['locker', 'delivery'].includes(handoverMethod)) {
      return res.status(400).json({ error: 'handoverMethod must be locker or delivery.' });
    }

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required.' });
    }

    if (req.user.role !== 'borrower' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Only borrower accounts can create booking requests.' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);

    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      return res.status(400).json({ error: 'Invalid start or end date.' });
    }

    const saved = await withBookingTransaction(async (session) => {
      const equipmentQuery = Equipment.findById(equipmentId).populate('lender');
      if (session) equipmentQuery.session(session);
      const equipment = await equipmentQuery;
      if (!equipment) {
        throw bookingError('Equipment listing not found', 404);
      }
      if (!equipment.lender) {
        throw bookingError('Equipment lender could not be found.', 409);
      }

      if (equipment.lender._id.toString() === req.user._id.toString()) {
        throw bookingError('Cannot borrow your own equipment listing.', 400);
      }

      if (!equipment.isAvailable || equipment.moderationStatus === 'hidden') {
        throw bookingError('This equipment listing is currently unavailable.', 409);
      }

      const versionUpdate = await Equipment.updateOne(
        {
          _id: equipment._id,
          isAvailable: { $ne: false },
          moderationStatus: { $ne: 'hidden' }
        },
        { $inc: { bookingVersion: 1 } },
        session ? { session } : {}
      );
      if (versionUpdate.matchedCount === 0) {
        throw bookingError('This equipment listing is currently unavailable.', 409);
      }

      const overlappingQuery = Booking.findOne({
        equipment: equipment._id,
        status: { $in: ['approved', 'active'] },
        startDate: { $lte: end },
        endDate: { $gte: start }
      });
      if (session) overlappingQuery.session(session);
      const overlapping = await overlappingQuery;
      if (overlapping) {
        throw bookingError(
          'Booking conflict: This equipment already has an approved or active booking for overlapping dates.',
          409
        );
      }

      const diffMs = Math.max(1, end.getTime() - start.getTime());
      const days = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      const dailyRate = equipment.pricePerDay;
      const subtotal = dailyRate * days;
      const serviceFee = Math.round(subtotal * 0.08 * 100) / 100;
      const insuranceFee = 5.0;
      const depositHeld = equipment.deposit || 0;
      const totalPaid = Math.round((subtotal + serviceFee + insuranceFee) * 100) / 100;
      const initialStatus = equipment.instantBook ? 'approved' : 'pending';
      const generatedPin = equipment.instantBook ? String(Math.floor(1000 + Math.random() * 9000)) : undefined;
      const pickupLoc = equipment.location ? `${equipment.location} — Designated Locker Point` : 'Designated Locker Point';

      const booking = new Booking({
        bookingCode: 'BH-' + Math.floor(10000 + Math.random() * 90000),
        equipment: equipment._id,
        equipmentTitle: equipment.title,
        equipmentImage: equipment.images?.[0] || '',
        borrower: req.user._id,
        borrowerName: req.user.name,
        lender: equipment.lender._id,
        lenderName: equipment.lender.name || equipment.lenderSnapshot?.name || 'Community Lender',
        status: initialStatus,
        statusHistory: [{
          status: initialStatus,
          changedBy: req.user._id,
          reason: initialStatus === 'approved' ? 'Instant booking confirmed' : 'Booking request created'
        }],
        startDate: start,
        endDate: end,
        pickupDate: pickupDate || start.toDateString(),
        returnDate: returnDate || end.toDateString(),
        days,
        dailyRate,
        subtotal,
        serviceFee,
        insuranceFee,
        depositHeld,
        totalPaid,
        paymentStatus: 'simulated_authorized',
        paymentGatewayNote: 'Simulated Sandbox Authorization (Prototype Mode - No real payment gateway configured)',
        smartLockerStatus: 'simulated_ready',
        lockerPin: generatedPin,
        lockerLocation: pickupLoc,
        handoverMethod: handoverMethod === 'delivery' ? 'delivery' : 'locker',
        handoverChecklist: [
          { item: 'Battery & Charger Inspection', verified: false },
          { item: 'Accessories & Protective Case Check', verified: false },
          { item: 'Operating Guide & Inspection Check', verified: false }
        ]
      });

      await booking.save(session ? { session } : {});
      return booking;
    });

    await createBookingNotification(
      saved,
      saved.lender,
      'booking_request',
      saved.status === 'approved' ? 'Instant booking received' : 'New booking request',
      `${saved.borrowerName} ${saved.status === 'approved' ? 'booked' : 'requested'} ${saved.equipmentTitle}.`
    );
    res.status(201).json(sanitizeBooking(saved, req.user._id, req.user.role === 'admin'));
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to create booking',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

// PATCH /api/bookings/:id/status - Manage booking lifecycle
router.patch('/:id/status', protect, async (req, res) => {
  try {
    const { status, reason, checklist, conditionScanProof } = req.body || {};
    const validStatuses = ['approved', 'active', 'completed', 'cancelled'];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid booking ID format.' });
    }

    const { updated, previousStatus } = await withBookingTransaction(async (session) => {
      const bookingQuery = Booking.findById(req.params.id);
      if (session) bookingQuery.session(session);
      const booking = await bookingQuery;
      if (!booking) {
        throw bookingError('Booking not found', 404);
      }

      const isBorrower = booking.borrower.toString() === req.user._id.toString();
      const isLender = booking.lender.toString() === req.user._id.toString();
      const isAdmin = req.user.role === 'admin';
      if (!isBorrower && !isLender && !isAdmin) {
        throw bookingError('Forbidden: You are not a party to this booking', 403);
      }

      if (status === 'approved') {
        if (!isLender && !isAdmin) {
          throw bookingError('Only the lender or admin can approve booking requests.', 403);
        }
        if (booking.status !== 'pending') {
          throw bookingError(
            `Cannot approve booking with status "${booking.status}". Only pending bookings can be approved.`,
            400
          );
        }

        const participantsQuery = User.find({
          _id: { $in: [booking.borrower, booking.lender] },
          isSuspended: { $ne: true }
        }).select('_id isEmailVerified');
        if (session) participantsQuery.session(session);
        const participants = await participantsQuery;
        const borrower = participants.find((participant) => String(participant._id) === String(booking.borrower));
        const lender = participants.find((participant) => String(participant._id) === String(booking.lender));
        if (!borrower || borrower.isEmailVerified !== true || !lender) {
          throw bookingError('Booking participants are not eligible to approve this rental.', 409);
        }

        const equipmentUpdate = await Equipment.updateOne(
          {
            _id: booking.equipment,
            isAvailable: { $ne: false },
            moderationStatus: { $ne: 'hidden' }
          },
          { $inc: { bookingVersion: 1 } },
          session ? { session } : {}
        );
        if (equipmentUpdate.matchedCount === 0) {
          throw bookingError('Equipment listing is unavailable or moderated.', 409);
        }

        const conflictQuery = Booking.findOne({
          _id: { $ne: booking._id },
          equipment: booking.equipment,
          status: { $in: ['approved', 'active'] },
          startDate: { $lte: booking.endDate },
          endDate: { $gte: booking.startDate }
        });
        if (session) conflictQuery.session(session);
        if (await conflictQuery) {
          throw bookingError('Cannot approve: Equipment has already been booked for these dates.', 409);
        }

        if (!booking.lockerPin) {
          booking.lockerPin = String(Math.floor(1000 + Math.random() * 9000));
        }
      }

      if (status === 'cancelled') {
        if (!['pending', 'approved', 'active'].includes(booking.status)) {
          throw bookingError(`Cannot cancel a booking with status "${booking.status}".`, 400);
        }
        booking.cancellationReason = reason || (isBorrower ? 'Cancelled by borrower' : 'Declined by lender');
        booking.cancelledBy = req.user._id;
        booking.paymentStatus = 'simulated_refunded';
      }

      if (status === 'active') {
        if (!isBorrower && !isAdmin) {
          throw bookingError('Only the borrower or admin can confirm gear pickup.', 403);
        }
        if (booking.status !== 'approved') {
          throw bookingError(
            `Cannot activate booking with status "${booking.status}". Booking must be approved first.`,
            400
          );
        }
        booking.smartLockerStatus = 'simulated_unlocked';
      }

      if (status === 'completed') {
        if (booking.status !== 'active') {
          throw bookingError(
            `Cannot complete booking with status "${booking.status}". Booking must be active first.`,
            400
          );
        }
        booking.smartLockerStatus = 'simulated_locked_return';
        booking.paymentStatus = 'simulated_captured';
        if (conditionScanProof !== undefined) {
          const proofList = Array.isArray(conditionScanProof) ? conditionScanProof : [conditionScanProof];
          if (!proofList.length || proofList.some((proofUrl) => !isValidImageUrl(proofUrl))) {
            throw bookingError('Condition inspection proof must contain valid image URLs.', 400);
          }
          booking.conditionScan = {
            completed: true,
            status: 'simulated_verified',
            notes: 'Post-return visual inspection match confirmed. No physical damage detected.',
            photosProof: proofList
          };
        }
      }

      if (checklist !== undefined) {
        if (!Array.isArray(checklist) || checklist.some((entry) => (
          !entry ||
          typeof entry.item !== 'string' ||
          typeof entry.verified !== 'boolean'
        ))) {
          throw bookingError('Handover checklist must be an array of item verification entries.', 400);
        }
        booking.handoverChecklist = checklist;
      }

      const previousStatus = booking.status;
      if (status !== 'approved') {
        const equipmentUpdate = await Equipment.updateOne(
          { _id: booking.equipment },
          { $inc: { bookingVersion: 1 } },
          session ? { session } : {}
        );
        if (equipmentUpdate.matchedCount === 0) {
          throw bookingError('Equipment listing not found.', 404);
        }
      }
      booking.status = status;
      booking.statusHistory.push({
        status,
        changedBy: req.user._id,
        reason: typeof reason === 'string' ? reason.trim().slice(0, 500) : ''
      });
      const saved = await booking.save(session ? { session } : {});
      if (isAdmin) {
        await new AuditLog({
          actor: req.user._id,
          action: `booking.${status}`,
          entityType: 'booking',
          entityId: booking._id,
          details: { previousStatus, status, reason: typeof reason === 'string' ? reason.trim().slice(0, 500) : '' }
        }).save(session ? { session } : {});
      }
      return { updated: saved, previousStatus };
    });

    if (previousStatus !== status) {
      await notifyBookingStatus(updated, req.user._id, req.user.role, status);
    }
    res.json(sanitizeBooking(updated, req.user._id, req.user.role === 'admin'));
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to update booking status',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

export default router;
