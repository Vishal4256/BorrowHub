import express from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import AuditLog from '../models/AuditLog.js';
import Equipment from '../models/Equipment.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import { adminOnly, protect, requireVerifiedEmail } from '../middleware/auth.js';
import { createTransactionRunner } from '../utils/transactionRunner.js';
import { notifyModeration, notifyReviewCreated } from '../utils/notifications.js';

const router = express.Router();
const MAX_LIMIT = 50;
const withReviewTransaction = createTransactionRunner();

const toObjectId = (id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id)));

const equipmentReviewsFilter = (equipmentId) => ({
  equipment: toObjectId(equipmentId),
  isHidden: { $ne: true },
  $or: [{ reviewType: 'equipment' }, { reviewType: { $exists: false } }]
});

const userReviewsFilter = (userId) => ({
  reviewedUser: toObjectId(userId),
  reviewType: { $in: ['lender', 'borrower'] },
  isHidden: { $ne: true }
});

function isValidId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 10 : Number(query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return null;
  }
  return { page, limit };
}

function serializeReview(review) {
  const reviewer = review.reviewer && typeof review.reviewer === 'object'
    ? review.reviewer
    : null;
  return {
    _id: review._id,
    reviewer: reviewer
      ? {
          _id: reviewer._id,
          name: reviewer.name,
          avatar: reviewer.avatar || '',
          trustTier: reviewer.trustTier || 'Community Member'
        }
      : { _id: review.reviewer, name: review.reviewerName, avatar: '' },
    reviewerName: review.reviewerName,
    rating: review.rating,
    comment: review.comment,
    reviewType: review.reviewType || 'equipment',
    reviewedUser: review.reviewedUser,
    verifiedRental: true,
    isHidden: review.isHidden === true,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt
  };
}

async function updateEquipmentRating(equipmentId, session) {
  if (!equipmentId) return;
  const aggregation = Review.aggregate([
    { $match: equipmentReviewsFilter(equipmentId) },
    { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  if (session) aggregation.session(session);
  const [result] = await aggregation;
  await Equipment.updateOne(
    { _id: equipmentId },
    {
      $set: {
        rating: result ? Number(result.average.toFixed(2)) : 0,
        reviewsCount: result?.count || 0
      }
    },
    session ? { session } : {}
  );
}

async function updateUserRating(userId, session) {
  if (!userId) return;
  const aggregation = Review.aggregate([
    { $match: userReviewsFilter(userId) },
    { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  if (session) aggregation.session(session);
  const [result] = await aggregation;
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        rating: result ? Number(result.average.toFixed(2)) : 0,
        reviewsCount: result?.count || 0
      }
    },
    session ? { session } : {}
  );
}

async function updateRatingsForReview(review, session) {
  const type = review.reviewType || 'equipment';
  if (type === 'equipment') {
    await updateEquipmentRating(review.equipment, session);
  } else {
    await updateUserRating(review.reviewedUser, session);
  }
}

router.post('/', protect, requireVerifiedEmail, async (req, res) => {
  const { bookingId, reviewType, rating, comment } = req.body || {};
  if (!isValidId(bookingId)) {
    return res.status(400).json({ error: 'A valid completed booking ID is required.' });
  }
  if (!['equipment', 'lender', 'borrower'].includes(reviewType)) {
    return res.status(400).json({ error: 'Review type must be equipment, lender, or borrower.' });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be a whole number from 1 to 5.' });
  }
  if (typeof comment !== 'string' || !comment.trim() || comment.trim().length > 2000) {
    return res.status(400).json({ error: 'Review comment must be between 1 and 2000 characters.' });
  }

  try {
    const { review, recipientIds } = await withReviewTransaction(async (session) => {
      const bookingQuery = Booking.findById(bookingId);
      if (session) bookingQuery.session(session);
      const booking = await bookingQuery;
      if (!booking) {
        const error = new Error('Booking not found.');
        error.statusCode = 404;
        throw error;
      }
      if (booking.status !== 'completed') {
        const error = new Error('Only completed bookings can be reviewed.');
        error.statusCode = 400;
        throw error;
      }

      const reviewerId = String(req.user._id);
      const borrowerId = String(booking.borrower);
      const lenderId = String(booking.lender);
      let reviewedUser = null;
      if (reviewerId === borrowerId && ['equipment', 'lender'].includes(reviewType)) {
        if (reviewType === 'lender') reviewedUser = booking.lender;
      } else if (reviewerId === lenderId && reviewType === 'borrower') {
        reviewedUser = booking.borrower;
      } else {
        const error = new Error('You are not allowed to submit this review for the booking.');
        error.statusCode = 403;
        throw error;
      }

      if (reviewedUser && String(reviewedUser) === reviewerId) {
        const error = new Error('You cannot review your own account.');
        error.statusCode = 400;
        throw error;
      }

      const duplicateFilter = {
        booking: booking._id,
        ...(reviewType === 'equipment'
          ? { $or: [{ reviewType: 'equipment' }, { reviewType: { $exists: false } }] }
          : { reviewType })
      };
      const duplicateQuery = Review.exists(duplicateFilter);
      if (session) duplicateQuery.session(session);
      if (await duplicateQuery) {
        const error = new Error('A review of this type has already been submitted for this booking.');
        error.statusCode = 409;
        throw error;
      }

      const created = new Review({
        booking: booking._id,
        equipment: booking.equipment,
        reviewer: req.user._id,
        reviewerName: req.user.name,
        reviewType,
        ...(reviewedUser ? { reviewedUser } : {}),
        rating,
        comment: comment.trim()
      });
      await created.save(session ? { session } : {});
      await updateRatingsForReview(created, session);
      return {
        review: created,
        recipientIds: [reviewType === 'equipment' ? booking.lender : reviewedUser]
      };
    });

    await notifyReviewCreated(review, recipientIds);
    res.status(201).json({ success: true, review: serializeReview(review) });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'A review of this type has already been submitted for this booking.' });
    }
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to submit review',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

async function listPublicReviews(req, res, resource) {
  const id = resource === 'equipment' ? req.params.equipmentId : req.params.userId;
  if (!isValidId(id)) {
    return res.status(400).json({ error: `Invalid ${resource} ID format.` });
  }
  const pagination = parsePagination(req.query);
  if (!pagination) {
    return res.status(400).json({ error: `Pagination values must be positive integers and limit cannot exceed ${MAX_LIMIT}.` });
  }

  try {
    const exists = resource === 'equipment'
      ? await Equipment.exists({ _id: id })
      : await User.exists({ _id: id });
    if (!exists) {
      return res.status(404).json({ error: `${resource === 'equipment' ? 'Equipment listing' : 'User'} not found.` });
    }

    const filter = resource === 'equipment'
      ? equipmentReviewsFilter(id)
      : userReviewsFilter(id);
    const skip = (pagination.page - 1) * pagination.limit;
    const [reviews, [summary], distribution, total] = await Promise.all([
      Review.find(filter)
        .populate('reviewer', 'name avatar trustTier')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(pagination.limit),
      Review.aggregate([
        { $match: filter },
        { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }
      ]),
      Review.aggregate([
        { $match: filter },
        { $group: { _id: '$rating', count: { $sum: 1 } } }
      ]),
      Review.countDocuments(filter)
    ]);

    const ratingDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    distribution.forEach((item) => {
      ratingDistribution[item._id] = item.count;
    });

    res.json({
      reviews: reviews.map(serializeReview),
      summary: {
        averageRating: summary ? Number(summary.average.toFixed(2)) : 0,
        reviewCount: summary?.count || 0,
        distribution: ratingDistribution
      },
      pagination: {
        total,
        page: pagination.page,
        limit: pagination.limit,
        totalPages: Math.ceil(total / pagination.limit) || 1
      }
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to retrieve ${resource} reviews`, details: err.message });
  }
}

router.get('/equipment/:equipmentId', protect, (req, res) => listPublicReviews(req, res, 'equipment'));
router.get('/user/:userId', protect, (req, res) => listPublicReviews(req, res, 'user'));

router.get('/booking/:bookingId', protect, async (req, res) => {
  if (!isValidId(req.params.bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID format.' });
  }

  try {
    const booking = await Booking.findById(req.params.bookingId);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    const isParticipant =
      String(booking.borrower) === String(req.user._id) ||
      String(booking.lender) === String(req.user._id);
    if (!isParticipant && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not allowed to view reviews for this booking.' });
    }

    const reviews = await Review.find({ booking: booking._id })
      .populate('reviewer', 'name avatar trustTier')
      .sort({ createdAt: 1 });
    res.json({ reviews: reviews.map(serializeReview) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve booking reviews', details: err.message });
  }
});

router.patch('/:reviewId', protect, async (req, res) => {
  if (!isValidId(req.params.reviewId)) {
    return res.status(400).json({ error: 'Invalid review ID format.' });
  }
  const keys = Object.keys(req.body || {});
  if (keys.length === 0 || keys.some((key) => !['rating', 'comment'].includes(key))) {
    return res.status(400).json({ error: 'Only rating and comment may be edited.' });
  }
  if (
    (Object.hasOwn(req.body, 'rating') && (!Number.isInteger(req.body.rating) || req.body.rating < 1 || req.body.rating > 5)) ||
    (Object.hasOwn(req.body, 'comment') &&
      (typeof req.body.comment !== 'string' || !req.body.comment.trim() || req.body.comment.trim().length > 2000))
  ) {
    return res.status(400).json({ error: 'Rating must be 1 to 5 and comment must be between 1 and 2000 characters.' });
  }

  try {
    const review = await withReviewTransaction(async (session) => {
      const reviewQuery = Review.findById(req.params.reviewId);
      if (session) reviewQuery.session(session);
      const current = await reviewQuery;
      if (!current) {
        const error = new Error('Review not found.');
        error.statusCode = 404;
        throw error;
      }
      if (String(current.reviewer) !== String(req.user._id)) {
        const error = new Error('Only the original reviewer may edit this review.');
        error.statusCode = 403;
        throw error;
      }

      if (Object.hasOwn(req.body, 'rating')) current.rating = req.body.rating;
      if (Object.hasOwn(req.body, 'comment')) current.comment = req.body.comment.trim();
      await current.save(session ? { session } : {});
      await updateRatingsForReview(current, session);
      return current;
    });

    res.json({ success: true, review: serializeReview(review) });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to update review',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

router.delete('/:reviewId', protect, async (req, res) => {
  if (!isValidId(req.params.reviewId)) {
    return res.status(400).json({ error: 'Invalid review ID format.' });
  }

  try {
    await withReviewTransaction(async (session) => {
      const reviewQuery = Review.findById(req.params.reviewId);
      if (session) reviewQuery.session(session);
      const review = await reviewQuery;
      if (!review) {
        const error = new Error('Review not found.');
        error.statusCode = 404;
        throw error;
      }
      if (String(review.reviewer) !== String(req.user._id)) {
        const error = new Error('Only the original reviewer may delete this review.');
        error.statusCode = 403;
        throw error;
      }
      await review.deleteOne(session ? { session } : {});
      await updateRatingsForReview(review, session);
    });
    res.json({ success: true });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to delete review',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

router.patch('/:reviewId/moderate', protect, adminOnly, async (req, res) => {
  if (!isValidId(req.params.reviewId)) {
    return res.status(400).json({ error: 'Invalid review ID format.' });
  }
  const { hidden, reason } = req.body || {};
  if (typeof hidden !== 'boolean') {
    return res.status(400).json({ error: 'A boolean hidden value is required.' });
  }
  if (hidden && (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500)) {
    return res.status(400).json({ error: 'A moderation reason of at most 500 characters is required to hide a review.' });
  }

  try {
    const review = await withReviewTransaction(async (session) => {
      const reviewQuery = Review.findById(req.params.reviewId);
      if (session) reviewQuery.session(session);
      const current = await reviewQuery;
      if (!current) {
        const error = new Error('Review not found.');
        error.statusCode = 404;
        throw error;
      }
      if (current.isHidden !== hidden || current.moderationReason !== (hidden ? reason.trim() : '')) {
        current.isHidden = hidden;
        current.moderationReason = hidden ? reason.trim() : '';
        await current.save(session ? { session } : {});
        await updateRatingsForReview(current, session);
        await new AuditLog({
          actor: req.user._id,
          action: hidden ? 'review.hide' : 'review.restore',
          entityType: 'review',
          entityId: current._id,
          details: { reason: hidden ? reason.trim() : '' }
        }).save(session ? { session } : {});
      }
      return current;
    });
    await notifyModeration(
      review.reviewer,
      'review',
      review._id,
      hidden ? 'hidden' : 'restored',
      hidden ? reason.trim() : ''
    );
    res.json({ success: true, review: serializeReview(review) });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.statusCode ? err.message : 'Failed to moderate review',
      ...(err.statusCode ? {} : { details: err.message })
    });
  }
});

export default router;
