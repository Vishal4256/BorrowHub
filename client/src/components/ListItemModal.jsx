import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import LocationSelector from './LocationSelector';
import { gsap, prefersReducedMotion } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

function buildDisplayLocation(loc) {
  if (!loc) return '';
  const parts = [loc.city, loc.state].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return loc.label || loc.address || '';
}

function hasValidCoordinates(loc) {
  const coords = loc?.coordinates?.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return (
    typeof lng === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

export default function ListItemModal({ isOpen, onClose, onAddItem, onOpenAuthModal, onOpenVerifyModal, itemToEdit = null }) {
  const { user } = useAuth();

  const [title, setTitle] = useState(() => itemToEdit?.title || '');
  const [category, setCategory] = useState(() => itemToEdit?.category || 'Power Tools');
  const [pricePerDay, setPricePerDay] = useState(() => itemToEdit?.pricePerDay ?? 25);
  const [retailValue, setRetailValue] = useState(() => itemToEdit?.retailValue ?? 350);
  const [location, setLocation] = useState(() => itemToEdit?.location || '');
  const [locationDetails, setLocationDetails] = useState(() =>
    hasValidCoordinates(itemToEdit?.locationDetails) ? itemToEdit.locationDetails : null
  );
  const [imageUrl, setImageUrl] = useState(() => itemToEdit?.images?.[0] || '');
  const [description, setDescription] = useState(() => itemToEdit?.description || '');
  const [condition, setCondition] = useState(() => itemToEdit?.condition || 'Like New');
  const [instantBook, setInstantBook] = useState(() => itemToEdit?.instantBook !== undefined ? itemToEdit.instantBook : true);
  const [aiPricingActive, setAiPricingActive] = useState(false);
  const [priceHint, setPriceHint] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const modalCardRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !modalCardRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      modalCardRef.current,
      { opacity: 0, y: 16, scale: 0.98 },
      { opacity: 1, y: 0, scale: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [isOpen]);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setError('Selected image exceeds the 5MB file size limit.');
      return;
    }

    try {
      setUploadingImage(true);
      setError(null);
      const res = await api.uploadImage(file);
      setImageUrl(res.url);
    } catch (err) {
      setError(err.message || 'Image upload failed');
    } finally {
      setUploadingImage(false);
    }
  };

  if (!isOpen) return null;

  const handleAiSuggestPrice = async () => {
    setAiPricingActive(true);
    setPriceHint(null);
    try {
      const suggestion = await api.suggestSmartPrice({ category, retailValue });
      if (suggestion?.suggestedDailyRate) {
        setPricePerDay(suggestion.suggestedDailyRate);
        setPriceHint(
          `Suggested ${formatCurrency(suggestion.suggestedDailyRate, 0)}/day (range ${formatCurrency(suggestion.suggestedRange?.min, 0)}–${formatCurrency(suggestion.suggestedRange?.max, 0)}; heuristic based on retail value).`
        );
      }
    } catch {
      const fallbackRate = Math.max(10, Math.round((Number(retailValue) || 100) * 0.02));
      setPricePerDay(fallbackRate);
      setPriceHint(`Suggested ${formatCurrency(fallbackRate, 0)}/day (2% of estimated retail value).`);
    } finally {
      setAiPricingActive(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!user) {
      onClose();
      if (onOpenAuthModal) onOpenAuthModal('login');
      return;
    }
    if (!itemToEdit) {
      if (user.role !== 'lender' && user.role !== 'admin') {
        setError('Only lender accounts can create equipment listings.');
        return;
      }
      if (user.isEmailVerified !== true) {
        onClose();
        if (onOpenVerifyModal) onOpenVerifyModal();
        return;
      }
    }

    if (!title.trim()) {
      setError('Equipment title is required.');
      return;
    }

    if (!hasValidCoordinates(locationDetails)) {
      setError('Please detect your current location or select a verified location from the suggestions list.');
      return;
    }

    const displayLoc = buildDisplayLocation(locationDetails) || location.trim();

    try {
      setSubmitting(true);
      const payload = {
        title: title.trim(),
        category,
        pricePerDay: Number(pricePerDay),
        retailValue: Number(retailValue || 0),
        location: displayLoc,
        locationDetails: {
          address: locationDetails.address || displayLoc,
          city: locationDetails.city || '',
          state: locationDetails.state || '',
          country: locationDetails.country || '',
          postalCode: locationDetails.postalCode || '',
          coordinates: {
            type: 'Point',
            coordinates: [
              Number(locationDetails.coordinates.coordinates[0]),
              Number(locationDetails.coordinates.coordinates[1])
            ]
          }
        },
        condition,
        instantBook,
        description: description.trim(),
        images: imageUrl.trim() ? [imageUrl.trim()] : undefined,
        deposit: Math.round(Number(pricePerDay) * 3)
      };

      let result;
      if (itemToEdit) {
        result = await api.updateEquipment(itemToEdit._id || itemToEdit.id, payload);
      } else {
        result = await api.createEquipment(payload);
      }
      if (onAddItem) onAddItem(result);
      onClose();
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        onClose();
        if (onOpenVerifyModal) onOpenVerifyModal();
        return;
      }
      setError(err.message || (itemToEdit ? 'Failed to update equipment' : 'Failed to list equipment'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="list-item-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/55 backdrop-blur-xs"
    >
      <div
        ref={modalCardRef}
        className="bg-surface-bright rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-outline-variant relative max-h-[90vh] overflow-y-auto"
      >
        
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-outline-variant">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary text-primary-container flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">add_circle</span>
            </div>
            <div>
              <h2 id="list-item-modal-title" className="text-lg font-bold font-display text-on-surface">
                {itemToEdit ? 'Edit Equipment Listing' : 'List Equipment for Rent'}
              </h2>
              <p className="text-xs text-on-surface-variant">
                {itemToEdit ? 'Update details, rates, or verified pickup location' : 'Share your gear with verified neighbors and set your daily rate'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close listing modal"
            className="w-9 h-9 rounded-xl hover:bg-primary-soft text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mt-4 p-3 bg-error-container text-error rounded-xl text-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-sm">error</span>
            <span>{error}</span>
          </div>
        )}

        {/* Unauthenticated Notice */}
        {!user && (
          <div className="mt-4 p-3 bg-warning-container border border-warning-container rounded-xl text-xs text-warning flex items-center justify-between">
            <span>You must be signed in to create an equipment listing.</span>
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onOpenAuthModal) onOpenAuthModal('login');
              }}
              className="px-3 py-1 bg-primary text-on-primary rounded-lg font-bold text-[11px]"
            >
              Sign In
            </button>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">Equipment Title</label>
            <input 
              type="text" 
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. DeWalt 20V Cordless Miter Saw"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary text-xs text-on-surface"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-outline-variant focus:outline-none focus:border-primary text-xs text-on-surface bg-surface-bright"
              >
                <option value="Photography & Video">Photography & Video</option>
                <option value="Power Tools">Power Tools</option>
                <option value="Camping & Outdoor">Camping & Outdoor</option>
                <option value="Lawn & Garden">Lawn & Garden</option>
                <option value="Tech & Audio">Tech & Audio</option>
                <option value="Kitchen & Party">Kitchen & Party</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">Condition</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-outline-variant focus:outline-none focus:border-primary text-xs text-on-surface bg-surface-bright"
              >
                <option value="Pristine">Pristine / Unused</option>
                <option value="Like New">Like New</option>
                <option value="Excellent">Excellent</option>
                <option value="Good Functional">Good Functional</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl border border-outline-variant bg-background space-y-2">
            <LocationSelector
              value={locationDetails}
              savedLocation={user?.preferredLocation}
              label="Item Pickup Location (Verified GPS or Search)"
              placeholder="Search city, locality, area, or postal code..."
              onSelect={(loc) => {
                setLocationDetails(loc);
                setLocation(buildDisplayLocation(loc));
                setError(null);
              }}
              onClear={() => {
                setLocationDetails(null);
                setLocation('');
              }}
            />
            {!locationDetails && itemToEdit?.location && (
              <p className="text-[11px] text-warning bg-warning-container/40 px-2.5 py-1.5 rounded-lg">
                Current unverified location: <strong>{itemToEdit.location}</strong>. Please verify with GPS or search suggestions above.
              </p>
            )}
            <span className="text-[10px] text-on-surface-variant block">
              Used for nearby distance search. Exact coordinates are validated as GeoJSON [longitude, latitude].
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">Equipment Photo (Upload or URL)</label>
            <div className="flex gap-2 items-center">
              <input 
                type="text" 
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://... or choose file to upload"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary text-xs text-on-surface"
              />
              <label className="cursor-pointer px-3.5 py-2.5 rounded-xl bg-primary-soft hover:bg-success-container text-primary text-xs font-bold transition-colors flex items-center gap-1.5 flex-shrink-0">
                <span className="material-symbols-outlined text-[16px]">upload_file</span>
                <span>{uploadingImage ? 'Uploading...' : 'Upload'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  disabled={uploadingImage}
                  onChange={handleFileUpload}
                />
              </label>
            </div>
            {imageUrl && (
              <p className="text-[10px] text-primary mt-1 font-semibold flex items-center gap-1">
                <span className="material-symbols-outlined text-[12px]">check_circle</span>
                <span className="truncate max-w-sm">Attached: {imageUrl}</span>
              </p>
            )}
          </div>

          {/* Pricing with AI Suggester */}
          <div className="p-3.5 bg-primary-soft rounded-2xl border border-success-container space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-on-primary-soft flex items-center gap-1">
                <span className="material-symbols-outlined text-[16px] text-primary">price_change</span>
                Daily Rate & Valuation
              </span>
              <button
                type="button"
                onClick={handleAiSuggestPrice}
                disabled={aiPricingActive}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-bright border border-rating text-warning hover:bg-warning-container/30 text-[11px] font-semibold transition-all shadow-2xs"
              >
                <span className="material-symbols-outlined text-[14px] text-warning" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                <span>{aiPricingActive ? 'AI Calculating...' : 'AI Price Suggest'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-on-surface-variant mb-1">Daily Rental Price (₹)</label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs text-on-surface-variant">₹</span>
                  <input 
                    type="number" 
                    min="5"
                    value={pricePerDay}
                    onChange={(e) => setPricePerDay(e.target.value)}
                    className="w-full pl-6 pr-3 py-2 rounded-xl bg-surface-bright border border-outline-variant focus:outline-none focus:border-primary text-xs font-bold text-on-primary-soft"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-on-surface-variant mb-1">Est. Retail Value (₹)</label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs text-on-surface-variant">₹</span>
                  <input 
                    type="number" 
                    min="20"
                    value={retailValue}
                    onChange={(e) => setRetailValue(e.target.value)}
                    className="w-full pl-6 pr-3 py-2 rounded-xl bg-surface-bright border border-outline-variant focus:outline-none focus:border-primary text-xs text-on-surface"
                  />
                </div>
              </div>
            </div>
            {priceHint && (
              <p className="text-[11px] text-primary font-medium">{priceHint}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">Description & Included Items</label>
            <textarea 
              rows="3"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detail what accessories are included, operating instructions, and pickup preferences..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary text-xs text-on-surface"
            ></textarea>
          </div>

          {/* Instant Book Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-primary-soft border border-outline-variant">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>bolt</span>
              <div>
                <p className="text-xs font-bold text-on-surface">Enable Instant Booking</p>
                <p className="text-[11px] text-on-surface-variant">Verified borrowers can book without waiting for manual confirmation.</p>
              </div>
            </div>
            <input 
              type="checkbox"
              checked={instantBook}
              onChange={(e) => setInstantBook(e.target.checked)}
              className="w-4 h-4 text-primary rounded focus:ring-0 cursor-pointer"
            />
          </div>

          {/* Action CTAs */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-outline-variant text-xs font-semibold text-on-surface-variant hover:bg-primary-soft transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-full bg-primary hover:bg-primary text-on-primary text-xs font-bold shadow-xs transition-all active:scale-95 flex items-center gap-1.5 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]">{itemToEdit ? 'save' : 'publish'}</span>
              <span>
                {itemToEdit
                  ? (submitting ? 'Saving Changes...' : 'Save Changes')
                  : (submitting ? 'Publishing to DB...' : 'Publish Listing')}
              </span>
            </button>
          </div>

        </form>

      </div>
    </div>
  );
}
