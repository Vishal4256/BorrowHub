import React, { useState, useEffect, useRef } from 'react';
import LocationSelector from './LocationSelector';
import { useAuth } from '../context/AuthContext';
import { gsap, prefersReducedMotion } from '../utils/gsapAnimations';

export default function PreferredLocationModal({ isOpen, onClose }) {
  const { user, updateUserLocation } = useAuth();
  const [draftLocation, setDraftLocation] = useState(user?.preferredLocation || null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const cardRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !cardRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      cardRef.current,
      { opacity: 0, y: 14, scale: 0.98 },
      { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [isOpen]);

  if (!isOpen || !user) return null;

  const handleSave = async () => {
    if (!draftLocation?.coordinates?.coordinates) {
      setError('Please select a verified location or detect via GPS before saving.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await updateUserLocation({
        address: draftLocation.address || '',
        city: draftLocation.city || '',
        state: draftLocation.state || '',
        country: draftLocation.country || '',
        postalCode: draftLocation.postalCode || '',
        coordinates: draftLocation.coordinates
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save preferred location.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearSaved = async () => {
    try {
      setSaving(true);
      setError(null);
      await updateUserLocation({ clear: true });
      setDraftLocation(null);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to clear preferred location.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pref-location-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/55 backdrop-blur-xs"
    >
      <div
        ref={cardRef}
        className="bg-surface-bright rounded-2xl max-w-md w-full p-6 shadow-2xl border border-outline-variant space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
          <div>
            <h2 id="pref-location-title" className="text-base font-bold font-display text-on-surface">Preferred Location</h2>
            <p className="text-[11px] text-on-surface-variant">
              Your exact coordinates stay private and are only used when you choose to filter nearby gear.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferred location modal"
            className="w-8 h-8 rounded-xl hover:bg-primary-soft text-on-surface-variant flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-error-container text-on-error-container text-xs">{error}</div>
        )}

        <LocationSelector
          value={draftLocation}
          label="Update Preferred Neighborhood or City"
          onSelect={(loc) => {
            setDraftLocation(loc);
            setError(null);
          }}
          onClear={() => setDraftLocation(null)}
        />

        <div className="flex items-center justify-between pt-3 border-t border-outline-variant">
          {user.preferredLocation ? (
            <button
              type="button"
              onClick={handleClearSaved}
              disabled={saving}
              className="text-xs font-semibold text-error hover:underline"
            >
              Remove Saved Location
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-outline-variant text-xs font-semibold text-on-surface-variant"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !draftLocation}
              className="px-4 py-2 rounded-full bg-primary hover:bg-primary text-on-primary text-xs font-bold disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Location'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
