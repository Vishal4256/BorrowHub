import React from 'react';
import { resolveImageUrl } from '../services/api';
import StarRating from './StarRating';
import ReportForm from './ReportForm';

const reviewTypeLabel = (reviewType) => {
  if (reviewType === 'lender') return 'Lender review';
  if (reviewType === 'borrower') return 'Borrower review';
  return 'Equipment review';
};

export default function ReviewCard({ review, currentUserId, onEdit, onDelete }) {
  const isOwner = String(review.reviewer?._id || '') === String(currentUserId || '');
  const reviewerName = review.reviewer?.name || review.reviewerName || 'BorrowHub member';
  const reviewerAvatar = resolveImageUrl(review.reviewer?.avatar || '');
  const date = review.createdAt
    ? new Date(review.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : '';

  return (
    <article className="rounded-2xl border border-outline-variant bg-surface-bright p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary text-on-primary flex items-center justify-center font-bold overflow-hidden">
            {reviewerAvatar ? (
              <img src={reviewerAvatar} alt="" className="w-full h-full object-cover" />
            ) : (
              reviewerName.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-on-primary-soft">{reviewerName}</p>
            <p className="text-[11px] text-on-surface-variant">{date}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-primary-soft px-2.5 py-1 text-[10px] font-bold text-primary">
          {reviewTypeLabel(review.reviewType)}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <StarRating rating={review.rating} size="text-base" />
        {review.verifiedRental && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary">
            <span className="material-symbols-outlined text-[14px]">verified</span>
            Verified Rental
          </span>
        )}
      </div>

      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-on-surface-variant">{review.comment}</p>
      {!isOwner && <div className="mt-3"><ReportForm targetType="review" targetId={review._id} /></div>}

      {isOwner && (onEdit || onDelete) && (
        <div className="mt-3 flex gap-3 border-t border-outline-variant pt-3">
          {onEdit && (
            <button type="button" onClick={() => onEdit(review)} className="text-xs font-bold text-primary hover:underline">
              Edit
            </button>
          )}
          {onDelete && (
            <button type="button" onClick={() => onDelete(review)} className="text-xs font-bold text-error hover:underline">
              Delete
            </button>
          )}
        </div>
      )}
    </article>
  );
}
