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
    return <p className="py-4 text-sm text-[#717975]">Loading reviews...</p>;
  }
  if (error) {
    return <p role="alert" className="py-4 text-sm text-[#93000a]">{error}</p>;
  }

  const distribution = summary?.distribution || {};
  const reviewCount = summary?.reviewCount || 0;

  return (
    <div className="space-y-4">
      {summary && (
        <div className="grid gap-4 rounded-2xl bg-[#f2fcf2] p-4 sm:grid-cols-[auto_1fr] sm:items-center">
          <div>
            <p className="text-2xl font-bold text-[#00261d]">
              {reviewCount ? Number(summary.averageRating).toFixed(1) : 'New'}
              {reviewCount > 0 && <span className="ml-1 text-sm font-normal text-[#717975]">/ 5</span>}
            </p>
            <p className="text-xs text-[#717975]">{reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}</p>
          </div>
          <div className="space-y-1">
            {[5, 4, 3, 2, 1].map((star) => {
              const value = distribution[star] || 0;
              const percent = reviewCount ? (value / reviewCount) * 100 : 0;
              return (
                <div key={star} className="flex items-center gap-2 text-[10px] text-[#717975]">
                  <span className="w-3 text-right">{star}</span>
                  <span className="material-symbols-outlined text-[13px] text-[#edc065]" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white">
                    <div className="h-full rounded-full bg-[#edc065]" style={{ width: `${percent}%` }} />
                  </div>
                  <span className="w-5">{value}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {reviews.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#c0c8c4] p-5 text-center text-sm text-[#717975]">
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
