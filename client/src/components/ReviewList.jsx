import React from 'react';
import ReviewCard from './ReviewCard';

export default function ReviewList({
  reviews = [],
  summary,
  currentUserId,
  onEdit,
  onDelete,
  loading = false,
  error = ''
}) {
  if (loading) {
    return <p className="py-4 text-sm text-on-surface-variant">Loading reviews...</p>;
  }
  if (error) {
    return <p role="alert" className="py-4 text-sm text-on-error-container">{error}</p>;
  }

  const distribution = summary?.distribution || {};
  const reviewCount = summary?.reviewCount || 0;

  return (
    <div className="space-y-4">
      {summary && (
        <div className="grid gap-4 rounded-2xl bg-primary-soft p-4 sm:grid-cols-[auto_1fr] sm:items-center">
          <div>
            <p className="text-2xl font-bold text-on-primary-soft">
              {reviewCount ? Number(summary.averageRating).toFixed(1) : 'New'}
              {reviewCount > 0 && <span className="ml-1 text-sm font-normal text-on-surface-variant">/ 5</span>}
            </p>
            <p className="text-xs text-on-surface-variant">{reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}</p>
          </div>
          <div className="space-y-1">
            {[5, 4, 3, 2, 1].map((star) => {
              const value = distribution[star] || 0;
              const percent = reviewCount ? (value / reviewCount) * 100 : 0;
              return (
                <div key={star} className="flex items-center gap-2 text-[10px] text-on-surface-variant">
                  <span className="w-3 text-right">{star}</span>
                  <span className="material-symbols-outlined text-[13px] text-rating" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-bright">
                    <div className="h-full rounded-full bg-rating" style={{ width: `${percent}%` }} />
                  </div>
                  <span className="w-5">{value}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {reviews.length === 0 ? (
        <p className="rounded-xl border border-dashed border-outline-variant p-5 text-center text-sm text-on-surface-variant">
          No reviews yet.
        </p>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
            <ReviewCard
              key={review._id}
              review={review}
              currentUserId={currentUserId}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}
