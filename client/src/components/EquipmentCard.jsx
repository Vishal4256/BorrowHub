import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useWishlist } from '../context/WishlistContext';
import { resolveImageUrl } from '../services/api';
import { formatCurrency } from '../utils/formatCurrency';

export default function EquipmentCard({ item, onOpenAuthModal }) {
  const { isSaved, toggleWishlist, busyIds } = useWishlist();
  const [wishlistError, setWishlistError] = useState('');

  if (!item) return null;

  const itemId = item._id || item.id;
  const liked = isSaved(itemId);
  const wishlistBusy = busyIds.has(String(itemId));
  const imageSrc =
    resolveImageUrl(item.images?.[0]) ||
    'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80';

  const lenderName =
    typeof item.lender === 'object' && item.lender?.name
      ? item.lender.name
      : item.lenderName || 'Community Member';

  const lenderAvatar =
    typeof item.lender === 'object' && item.lender?.avatar
      ? resolveImageUrl(item.lender.avatar)
      : '';

  const lenderInitial = lenderName.charAt(0).toUpperCase();
  const distanceLabel =
    typeof item.distanceKm === 'number' && Number.isFinite(item.distanceKm)
      ? `${item.distanceKm.toFixed(1)} km away`
      : item.distance || '';

  const handleWishlistClick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    setWishlistError('');
    try {
      await toggleWishlist(
        itemId,
        () => onOpenAuthModal?.('login', null, 'Please log in or create an account to access this feature.')
      );
    } catch (err) {
      setWishlistError(err.message || 'Could not update your wishlist.');
    }
  };
  const isAvailable = item.isAvailable !== false;

  return (
    <article className="equipment-card bg-surface-bright rounded-3xl border border-outline-variant hover:border-primary/40 shadow-2xs hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col justify-between group">
      {/* Media Showcase */}
      <div className="relative aspect-[4/3] bg-surface-container-low overflow-hidden">
        <Link to={`/equipment/${itemId}`} className="block w-full h-full">
          <img
            src={imageSrc}
            alt={item.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500 ease-out"
          />
        </Link>

        {/* Distance or Location Badge */}
        {(distanceLabel || item.location) && (
          <span className="absolute top-3 left-3 bg-surface-bright/95 backdrop-blur-md px-3 py-1 rounded-full text-[11px] font-semibold text-on-surface flex items-center gap-1 shadow-xs max-w-[72%] truncate border border-outline-variant">
            <span className="material-symbols-outlined text-[13px] text-primary-container flex-shrink-0">
              {distanceLabel ? 'near_me' : 'location_on'}
            </span>
            <span className="truncate">{distanceLabel || item.location}</span>
          </span>
        )}

        {/* Wishlist Toggle */}
        <button
          type="button"
          onClick={handleWishlistClick}
          disabled={wishlistBusy}
          aria-label={liked ? 'Remove from wishlist' : 'Save to wishlist'}
          aria-pressed={liked}
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-surface-bright/95 backdrop-blur-md flex items-center justify-center text-error hover:scale-110 transition-transform shadow-xs disabled:opacity-60 border border-outline-variant/60 cursor-pointer"
          title={liked ? 'Remove from Wishlist' : 'Save to Wishlist'}
        >
          <span
            className="material-symbols-outlined text-[17px]"
            style={{ fontVariationSettings: liked ? "'FILL' 1" : "'FILL' 0" }}
          >
            favorite
          </span>
        </button>
        {wishlistError && (
          <span role="alert" className="absolute top-12 right-2 max-w-[85%] rounded-lg bg-surface-bright px-2 py-1 text-[10px] text-on-error-container shadow-xs">
            {wishlistError}
          </span>
        )}

        {/* Bottom Badges: Availability & Instant Book */}
        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
          {item.instantBook ? (
            <span className="bg-tertiary-container text-on-tertiary-container px-2.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 shadow-2xs">
              <span className="material-symbols-outlined text-[12px]" style={{ fontVariationSettings: "'FILL' 1" }}>bolt</span>
              Instant Book
            </span>
          ) : (
            <span />
          )}
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold backdrop-blur-md ${
              isAvailable
                ? 'bg-surface-bright/95 text-success border border-outline-variant/70'
                : 'bg-error-container/95 text-error'
            }`}
          >
            {isAvailable ? 'Available' : 'Unavailable'}
          </span>
        </div>
      </div>

      {/* Body Content */}
      <div className="p-4 sm:p-5 flex flex-col flex-1 justify-between gap-3">
        <div className="space-y-1.5">
          {/* Category & Rating */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="uppercase tracking-wider font-bold text-primary-container text-[10px] truncate">
              {item.category}
            </span>
            {item.reviewsCount > 0 ? (
              <div className="flex items-center gap-1 text-on-surface font-bold text-xs flex-shrink-0">
                <span className="material-symbols-outlined text-rating text-[14px]" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                <span>{item.rating}</span>
                <span className="text-on-surface-variant font-normal">({item.reviewsCount})</span>
              </div>
            ) : (
              <span className="text-[10px] font-semibold text-on-surface-variant bg-surface-container-low px-2.5 py-0.5 rounded-full flex-shrink-0 border border-outline-variant/60">
                {item.condition || 'Listed'}
              </span>
            )}
          </div>

          {/* Title */}
          <Link to={`/equipment/${itemId}`} className="block">
            <h3 className="font-display font-bold text-sm text-on-surface line-clamp-2 group-hover:text-primary-container transition-colors leading-snug">
              {item.title}
            </h3>
          </Link>

          {/* Location line when distance badge is shown */}
          {distanceLabel && item.location && (
            <p className="text-[11px] text-on-surface-variant flex items-center gap-1 truncate">
              <span className="material-symbols-outlined text-[13px] text-on-surface-variant flex-shrink-0">location_on</span>
              <span className="truncate">{item.location}</span>
            </p>
          )}

          {/* Lender Info */}
          <div className="flex items-center gap-2 pt-2 border-t border-surface-container-low">
            <div className="w-5 h-5 rounded-full bg-primary text-on-primary flex items-center justify-center text-[10px] font-bold overflow-hidden flex-shrink-0">
              {lenderAvatar ? (
                <img src={lenderAvatar} alt={lenderName} className="w-full h-full object-cover" />
              ) : (
                <span>{lenderInitial}</span>
              )}
            </div>
            <span className="text-xs text-on-surface-variant truncate">
              By <strong className="text-on-surface font-semibold">{lenderName}</strong>
            </span>
          </div>
        </div>

        {/* Pricing & CTA Footer */}
        <div className="pt-3 border-t border-outline-variant flex items-center justify-between gap-2 mt-auto">
          <div>
            <div className="flex items-baseline gap-1 tabular-nums">
              <span className="text-lg font-extrabold font-display text-on-surface">{formatCurrency(item.pricePerDay, 0)}</span>
              <span className="text-xs text-on-surface-variant">/ day</span>
            </div>
            {item.retailValue > item.pricePerDay && (
              <span className="text-[10px] text-on-surface-variant font-medium block">
                Est. value {formatCurrency(item.retailValue, 0)}
              </span>
            )}
          </div>

          <Link
            to={`/equipment/${itemId}`}
            className="px-4 py-2 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors min-h-[36px] inline-flex items-center justify-center"
          >
            Borrow
          </Link>
        </div>
      </div>
    </article>
  );
}
