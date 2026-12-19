import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Equipment from '../models/Equipment.js';
import { createBookingNotification } from '../utils/notifications.js';
import { createTransactionRunner } from '../utils/transactionRunner.js';

const withBookingTransaction = createTransactionRunner();

export function bookingError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Shared atomic transactional booking creation used by both direct POST /api/bookings
 * and human-approved multi-agent agreements (READY_FOR_BOOKING -> BOOKING_CREATED).
 * Always validates availability, ownership, conflicts, and calculates totals on the server.
 */
export async function createBookingTransactional({
  borrowerUser,
  equipmentId,
  startDate,
  endDate,
  pickupDate,
  returnDate,
  handoverMethod = 'locker',
  negotiatedOffer = null,
  negotiationId = null,
  forceApproved = false
}) {
  if (!equipmentId || !mongoose.Types.ObjectId.isValid(equipmentId)) {
    throw bookingError('A valid equipmentId is required.', 400);
  }
  if (handoverMethod !== undefined && !['locker', 'delivery'].includes(handoverMethod)) {
    throw bookingError('handoverMethod must be locker or delivery.', 400);
  }
  if (!startDate || !endDate) {
    throw bookingError('startDate and endDate are required.', 400);
  }

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw bookingError('Invalid start or end date.', 400);
  }

  const saved = await withBookingTransaction(async (session) => {
    if (negotiationId) {
      const existingQuery = Booking.findOne({ negotiation: negotiationId });
      if (session) existingQuery.session(session);
      const existingForNegotiation = await existingQuery;
      if (existingForNegotiation) {
        return existingForNegotiation;
      }
    }

    const equipmentQuery = Equipment.findById(equipmentId).populate('lender');
    if (session) equipmentQuery.session(session);
    const equipment = await equipmentQuery;
    if (!equipment) {
      throw bookingError('Equipment listing not found', 404);
    }
    if (!equipment.lender || equipment.lender.isSuspended === true) {
      throw bookingError('Equipment lender could not be found.', 409);
    }

    if (String(equipment.lender._id) === String(borrowerUser._id)) {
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

    // Server-authoritative price & fee calculation (never trust client or LLM math)
    const diffMs = Math.max(1, end.getTime() - start.getTime());
    const days = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    const dailyRate = negotiatedOffer
      ? Math.max(0, Number(negotiatedOffer.dailyPrice))
      : Number(equipment.pricePerDay);
    const deliveryFee = negotiatedOffer && handoverMethod === 'delivery'
      ? Math.max(0, Number(negotiatedOffer.deliveryFee || 0))
      : 0;
    const subtotal = Math.round(dailyRate * days * 100) / 100;
    const serviceFee = Math.round((subtotal + deliveryFee) * 0.08 * 100) / 100;
    const insuranceFee = 5.0;
    const depositHeld = negotiatedOffer
      ? Math.max(0, Number(negotiatedOffer.securityDeposit ?? equipment.deposit ?? 0))
      : Number(equipment.deposit || 0);
    const totalPaid = Math.round((subtotal + deliveryFee + serviceFee + insuranceFee) * 100) / 100;

    const shouldApprove = Boolean(forceApproved || equipment.instantBook);
    const initialStatus = shouldApprove ? 'approved' : 'pending';
    const generatedPin = shouldApprove ? String(Math.floor(1000 + Math.random() * 9000)) : undefined;
    const pickupLoc = equipment.location
      ? `${equipment.location} — Designated Locker Point`
      : 'Designated Locker Point';

    const booking = new Booking({
      bookingCode: 'BH-' + Math.floor(10000 + Math.random() * 90000),
      equipment: equipment._id,
      equipmentTitle: equipment.title,
      equipmentImage: equipment.images?.[0] || '',
      borrower: borrowerUser._id,
      borrowerName: borrowerUser.name,
      lender: equipment.lender._id,
      lenderName: equipment.lender.name || equipment.lenderSnapshot?.name || 'Community Lender',
      status: initialStatus,
      statusHistory: [
        {
          status: initialStatus,
          changedBy: borrowerUser._id,
          reason: negotiationId
            ? 'Booking created after dual-party multi-agent negotiation approval'
            : initialStatus === 'approved'
              ? 'Instant booking confirmed'
              : 'Booking request created'
        }
      ],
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
      deliveryFee,
      totalPaid,
      ...(negotiationId ? { negotiation: negotiationId } : {}),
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
    saved.status === 'approved' ? (negotiationId ? 'Negotiated booking confirmed' : 'Instant booking received') : 'New booking request',
    `${saved.borrowerName} ${saved.status === 'approved' ? 'booked' : 'requested'} ${saved.equipmentTitle}.`
  );

  return saved;
}
