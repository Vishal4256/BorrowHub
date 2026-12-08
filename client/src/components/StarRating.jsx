import React from 'react';

export default function StarRating({ rating = 0, onChange, interactive = false, size = 'text-xl' }) {
  return (
    <div
      className="inline-flex items-center gap-0.5"
      role={interactive ? 'radiogroup' : 'img'}
      aria-label={interactive ? `Choose a rating, current rating ${rating} of 5` : `${rating} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const content = (
          <span
            className={`material-symbols-outlined ${size} ${star <= rating ? 'text-rating' : 'text-outline-variant'}`}
            style={{ fontVariationSettings: star <= rating ? "'FILL' 1" : "'FILL' 0" }}
          >
            star
          </span>
        );
        return interactive ? (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={rating === star}
            aria-label={`${star} star${star === 1 ? '' : 's'}`}
            onClick={() => onChange(star)}
            className="rounded focus:outline-none focus:ring-2 focus:ring-primary"
          >
            {content}
          </button>
        ) : (
          <span key={star}>{content}</span>
        );
      })}
    </div>
  );
}
