import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveImageUrl } from '../services/api';
import { useWishlist } from '../context/WishlistContext';

export default function EquipmentCard({ item, onOpenAuthModal }) {
  const { isSaved, toggleWishlist, busyIds } = useWishlist();
  const [wishlistError, setWishlistError] = useState('');

  const itemId = item._id || item.id;
  const liked = isSaved(itemId);
  const wishlistBusy = busyIds.has(String(itemId));
  const rawImage = item.images && item.images.length > 0 && item.images[0] ? item.images[0] : '';
  const imageSrc = rawImage
    ? resolveImageUrl(rawImage)
    : 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=600&q=80';

  const lenderName =
    item.lender?.name ||
    item.lenderSnapshot?.name ||
    'Community Member';

  const lenderAvatar = resolveImageUrl(
    item.lender?.avatar ||
    item.lenderSnapshot?.avatar ||
    ''
  );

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
      await toggleWishlist(itemId, () => onOpenAuthModal?.('login'));
    } catch (err) {
      setWishlistError(err.message || 'Could not update your wishlist.');
    }
  };
  const isAvailable = item.isAvailable !== false;

  return (
    <article className="equipment-card bg-white rounded-2xl border border-[#E2EAE5] hover:border-[#18A874]/60 shadow-2xs hover:shadow-md transition-all duration-300 overflow-hidden flex flex-col justify-between group">
      {/* Media Showcase */}
      <div className="relative aspect-[4/3] bg-[#F3F7F4] overflow-hidden">
        <Link to={`/equipment/${itemId}`} className="block w-full h-full">
          <img
            src={imageSrc}
            alt={item.title}
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500 ease-out"
          />
        </Link>

        {/* Distance or Location Badge */}
        {(distanceLabel || item.location) && (
          <span className="absolute top-3 left-3 bg-white/95 backdrop-blur-md px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#123C32] flex items-center gap-1 shadow-xs max-w-[72%] truncate border border-[#E2EAE5]">
            <span className="material-symbols-outlined text-[13px] text-[#18A874] flex-shrink-0">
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
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 backdrop-blur-md flex items-center justify-center text-[#ba1a1a] hover:scale-110 transition-transform shadow-xs disabled:opacity-60"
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
          <span role="alert" className="absolute top-12 right-2 max-w-[85%] rounded-lg bg-white px-2 py-1 text-[10px] text-[#93000a] shadow-xs">
            {wishlistError}
          </span>
        )}

        {/* Bottom Badges: Availability & Instant Book */}
        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
          {item.instantBook ? (
            <span className="bg-[#123C32]/90 backdrop-blur-md text-[#E8F5EE] px-2.5 py-0.5 rounded-md text-[10px] font-semibold flex items-center gap-1">
              <span className="material-symbols-outlined text-[12px] text-[#F4C76B]" style={{ fontVariationSettings: "'FILL' 1" }}>bolt</span>
              Instant Book
            </span>
          ) : (
            <span />
          )}
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold backdrop-blur-md ${
              isAvailable
                ? 'bg-[#E8F5EE]/95 text-[#123C32]'
                : 'bg-[#FFF1F0]/95 text-[#BA1A1A]'
            }`}
          >
            {isAvailable ? 'Available' : 'Unavailable'}
          </span>
        </div>
      </div>

      {/* Body Content */}
      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div className="space-y-1.5">
          {/* Category & Rating */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="uppercase tracking-wider font-bold text-[#18A874] text-[10px] truncate">
              {item.category}
            </span>
            {item.reviewsCount > 0 ? (
              <div className="flex items-center gap-1 text-[#202B27] font-bold text-xs flex-shrink-0">
                <span className="material-symbols-outlined text-[#F4C76B] text-[14px]" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                <span>{item.rating}</span>
                <span className="text-[#78857F] font-normal">({item.reviewsCount})</span>
              </div>
            ) : (
              <span className="text-[10px] font-semibold text-[#78857F] bg-[#F3F7F4] px-2 py-0.5 rounded-md flex-shrink-0">
                {item.condition || 'Listed'}
              </span>
            )}
          </div>

          {/* Title */}
          <Link to={`/equipment/${itemId}`} className="block">
            <h3 className="font-display font-bold text-sm text-[#202B27] line-clamp-2 group-hover:text-[#18A874] transition-colors leading-snug">
              {item.title}
            </h3>
          </Link>

          {/* Location line when distance badge is shown */}
          {distanceLabel && item.location && (
            <p className="text-[11px] text-[#78857F] flex items-center gap-1 truncate">
              <span className="material-symbols-outlined text-[13px] text-[#78857F] flex-shrink-0">location_on</span>
              <span className="truncate">{item.location}</span>
            </p>
          )}

          {/* Lender Info */}
          <div className="flex items-center gap-2 pt-2 border-t border-[#F3F7F4]">
            <div className="w-5 h-5 rounded-md bg-[#123C32] text-white flex items-center justify-center text-[10px] font-bold overflow-hidden flex-shrink-0">
              {lenderAvatar ? (
                <img src={lenderAvatar} alt={lenderName} className="w-full h-full object-cover" />
              ) : (
                <span>{lenderInitial}</span>
              )}
            </div>
            <span className="text-xs text-[#78857F] truncate">
              By <strong className="text-[#202B27] font-semibold">{lenderName}</strong>
            </span>
          </div>
        </div>

        {/* Pricing & CTA Footer */}
        <div className="pt-3 border-t border-[#E2EAE5] flex items-center justify-between gap-2 mt-auto">
          <div>
            <div className="flex items-baseline gap-1 tabular-nums">
              <span className="text-lg font-extrabold font-display text-[#202B27]">${item.pricePerDay}</span>
              <span className="text-xs text-[#78857F]">/ day</span>
            </div>
            {item.retailValue > item.pricePerDay && (
              <span className="text-[10px] text-[#18A874] font-semibold block">
                Est. value ${item.retailValue.toLocaleString()}
              </span>
            )}
          </div>

          <Link
            to={`/equipment/${itemId}`}
            className="px-4 py-2 rounded-xl bg-[#E8F5EE] hover:bg-[#123C32] text-[#123C32] hover:text-white text-xs font-bold transition-colors min-h-[36px] inline-flex items-center justify-center"
          >
            Borrow
          </Link>
        </div>
      </div>
    </article>
  );
}
