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
    <article className="rounded-2xl border border-[#dbe5dc] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#123c32] text-white flex items-center justify-center font-bold overflow-hidden">
            {reviewerAvatar ? (
              <img src={reviewerAvatar} alt="" className="w-full h-full object-cover" />
            ) : (
              reviewerName.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[#00261d]">{reviewerName}</p>
            <p className="text-[11px] text-[#717975]">{date}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-[#e6f1e7] px-2.5 py-1 text-[10px] font-bold text-[#006c48]">
          {reviewTypeLabel(review.reviewType)}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <StarRating rating={review.rating} size="text-base" />
        {review.verifiedRental && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#006c48]">
            <span className="material-symbols-outlined text-[14px]">verified</span>
            Verified Rental
          </span>
        )}
      </div>

      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[#414845]">{review.comment}</p>
      {!isOwner && <div className="mt-3"><ReportForm targetType="review" targetId={review._id} /></div>}

      {isOwner && (onEdit || onDelete) && (
        <div className="mt-3 flex gap-3 border-t border-[#e1ebe1] pt-3">
          {onEdit && (
            <button type="button" onClick={() => onEdit(review)} className="text-xs font-bold text-[#006c48] hover:underline">
              Edit
            </button>
          )}
          {onDelete && (
            <button type="button" onClick={() => onDelete(review)} className="text-xs font-bold text-[#ba1a1a] hover:underline">
              Delete
            </button>
          )}
        </div>
      )}
    </article>
  );
}
