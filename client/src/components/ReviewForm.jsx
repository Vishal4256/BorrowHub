import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import StarRating from './StarRating';

const reviewTypesForRole = (role) => {
  if (role === 'borrower') {
    return [
      { value: 'equipment', label: 'Review the equipment' },
      { value: 'lender', label: 'Review the lender' }
    ];
  }
  if (role === 'lender') {
    return [{ value: 'borrower', label: 'Review the borrower' }];
  }
  return [];
};

export default function ReviewForm({
  bookingId,
  initialReview = null,
  onClose,
  onSaved,
  onOpenVerifyModal
}) {
  const { user } = useAuth();
  const options = reviewTypesForRole(user?.role);
  const [reviewType, setReviewType] = useState(initialReview?.reviewType || options[0]?.value || '');
  const [existingReviews, setExistingReviews] = useState([]);
  const [editingReview, setEditingReview] = useState(initialReview);
  const [rating, setRating] = useState(initialReview?.rating || 0);
  const [comment, setComment] = useState(initialReview?.comment || '');
  const [loadingExisting, setLoadingExisting] = useState(Boolean(bookingId && !initialReview));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!bookingId || initialReview || !user) return undefined;
    let active = true;
    api.getBookingReviews(bookingId)
      .then((data) => {
        if (!active) return;
        const ownReviews = (data.reviews || []).filter(
          (review) => String(review.reviewer?._id) === String(user._id)
        );
        setExistingReviews(ownReviews);
        const existing = ownReviews.find((review) => review.reviewType === reviewType);
        if (existing) {
          setEditingReview(existing);
          setRating(existing.rating);
          setComment(existing.comment);
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load your existing reviews.');
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });

    return () => {
      active = false;
    };
  }, [bookingId, initialReview, user]);

  const handleReviewTypeChange = (event) => {
    const nextType = event.target.value;
    const existing = existingReviews.find((review) => review.reviewType === nextType) || null;
    setReviewType(nextType);
    setEditingReview(existing);
    setRating(existing?.rating || 0);
    setComment(existing?.comment || '');
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!user?.isEmailVerified) {
      setError('Verify your email address before submitting a review.');
      return;
    }
    if (options.length === 0) {
      setError('Only borrowers and lenders who participated in the booking may submit reviews.');
      return;
    }
    if (rating < 1 || rating > 5) {
      setError('Choose a rating from 1 to 5 stars.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = { rating, comment };
      const result = editingReview
        ? await api.updateReview(editingReview._id, payload)
        : await api.createReview({ ...payload, bookingId, reviewType });
      onSaved?.(result);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Failed to save your review.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-on-primary-soft/60 p-4 backdrop-blur-xs">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-form-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-outline-variant bg-surface-bright p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
          <div>
            <h2 id="review-form-title" className="font-display text-lg font-bold text-on-primary-soft">
              {editingReview ? 'Edit your review' : 'Write a review'}
            </h2>
            <p className="mt-1 text-xs text-on-surface-variant">Your review is linked to a completed rental.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close review form" className="rounded-full p-1 text-on-surface-variant hover:bg-primary-soft">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {error && <p role="alert" className="mb-4 rounded-xl bg-error-container p-3 text-xs text-on-error-container">{error}</p>}

        {!user?.isEmailVerified ? (
          <div className="space-y-3">
            <p className="text-sm text-on-surface-variant">Email verification is required before reviewing a rental.</p>
            {onOpenVerifyModal && (
              <button
                type="button"
                onClick={onOpenVerifyModal}
                className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-on-primary"
              >
                Verify account
              </button>
            )}
          </div>
        ) : loadingExisting ? (
          <p className="py-6 text-sm text-on-surface-variant">Checking this booking for an existing review...</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {options.length > 1 && (
              <label className="block text-xs font-bold text-on-surface">
                Review
                <select
                  value={reviewType}
                  onChange={handleReviewTypeChange}
                  className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal"
                >
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            )}

            <fieldset>
              <legend className="mb-1.5 text-xs font-bold text-on-surface">Your rating</legend>
              <StarRating rating={rating} onChange={setRating} interactive />
            </fieldset>

            <label className="block text-xs font-bold text-on-surface">
              Comment
              <textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                maxLength={2000}
                rows={5}
                required
                placeholder="Share your experience with this rental..."
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-background px-3 py-2.5 text-sm font-normal focus:border-primary focus:outline-none"
              />
              <span className="mt-1 block text-right text-[11px] font-normal text-on-surface-variant">{comment.length}/2000</span>
            </label>

            <div className="flex justify-end gap-2 border-t border-outline-variant pt-4">
              <button type="button" onClick={onClose} className="rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold text-on-surface-variant">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || options.length === 0}
                className="rounded-full bg-primary px-5 py-2 text-xs font-bold text-on-primary disabled:opacity-50"
              >
                {submitting ? 'Saving...' : editingReview ? 'Save Changes' : 'Submit Review'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
