import React, { useState, useEffect, useRef } from 'react';
import { api } from '../services/api';

function formatShortPlace(loc) {
  if (!loc) return '';
  const parts = [loc.city, loc.state].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return loc.label || loc.address || '';
}

function getGeolocationErrorMessage(err) {
  if (!err) return 'Unable to detect your location. Please enter your location manually.';
  switch (err.code) {
    case 1:
      return 'Location permission was denied. Please allow location access in your browser or enter your location manually below.';
    case 2:
      return 'Your location is currently unavailable. Please try again or enter your location manually.';
    case 3:
      return 'Location detection timed out. Please try again or enter your location manually.';
    default:
      return err.message || 'Could not detect current location. Please enter your location manually.';
  }
}

export default function LocationSelector({
  value = null,
  onSelect,
  onClear,
  savedLocation = null,
  label = 'Location',
  placeholder = 'Search city, area, locality, or postal code...',
  compact = false
}) {
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsError, setGpsError] = useState(null);
  const [pendingGpsLocation, setPendingGpsLocation] = useState(null);

  const [showManualInput, setShowManualInput] = useState(!value);
  const searchReqIdRef = useRef(0);

  const hasSavedLocation = Boolean(
    savedLocation &&
    savedLocation.coordinates &&
    Array.isArray(savedLocation.coordinates.coordinates) &&
    savedLocation.coordinates.coordinates.length === 2
  );

  // Debounced manual location search
  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      return;
    }

    const reqId = ++searchReqIdRef.current;
    const timer = setTimeout(async () => {
      try {
        setSearching(true);
        setSearchError(null);
        const data = await api.searchLocations(trimmed, 5);
        if (searchReqIdRef.current !== reqId) return;
        setSuggestions(Array.isArray(data?.results) ? data.results : []);
        setHasSearched(true);
      } catch (err) {
        if (searchReqIdRef.current !== reqId) return;
        setSuggestions([]);
        setHasSearched(true);
        setSearchError(err.message || 'Failed to look up locations. Please try again.');
      } finally {
        if (searchReqIdRef.current === reqId) {
          setSearching(false);
        }
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [searchText]);

  const handleSearchTextChange = (nextValue) => {
    setSearchText(nextValue);
    if (nextValue.trim().length < 2) {
      searchReqIdRef.current += 1;
      setSuggestions([]);
      setSearchError(null);
      setHasSearched(false);
    }
  };

  const handleManualSearchNow = async () => {
    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      setSearchError('Enter at least 2 characters (city, locality, area, or postal code).');
      return;
    }

    const reqId = ++searchReqIdRef.current;
    try {
      setSearching(true);
      setSearchError(null);
      const data = await api.searchLocations(trimmed, 5);
      if (searchReqIdRef.current !== reqId) return;
      setSuggestions(Array.isArray(data?.results) ? data.results : []);
      setHasSearched(true);
    } catch (err) {
      if (searchReqIdRef.current !== reqId) return;
      setSuggestions([]);
      setHasSearched(true);
      setSearchError(err.message || 'Location search failed.');
    } finally {
      if (searchReqIdRef.current === reqId) {
        setSearching(false);
      }
    }
  };

  const handleUseCurrentLocation = () => {
    setGpsError(null);
    setSearchError(null);
    setPendingGpsLocation(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation is not supported by your browser. Please enter your location manually.');
      setShowManualInput(true);
      return;
    }

    setDetectingGps(true);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const lat = position?.coords?.latitude;
          const lng = position?.coords?.longitude;

          if (
            typeof lat !== 'number' ||
            typeof lng !== 'number' ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lng)
          ) {
            throw new Error('Received invalid GPS coordinates from browser.');
          }

          const data = await api.reverseGeocode(lat, lng);
          if (!data?.location) {
            throw new Error('Could not resolve address for your coordinates.');
          }

          setPendingGpsLocation(data.location);
        } catch (err) {
          setGpsError(err.message || 'Failed to resolve address from GPS coordinates. Please enter manually.');
          setShowManualInput(true);
        } finally {
          setDetectingGps(false);
        }
      },
      (err) => {
        setDetectingGps(false);
        setGpsError(getGeolocationErrorMessage(err));
        setShowManualInput(true);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000
      }
    );
  };

  const handleConfirmGps = () => {
    if (!pendingGpsLocation) return;
    const confirmed = pendingGpsLocation;
    setPendingGpsLocation(null);
    setShowManualInput(false);
    setSearchText('');
    setSuggestions([]);
    setGpsError(null);
    setSearchError(null);
    if (onSelect) onSelect(confirmed);
  };

  const handleChangeGps = () => {
    setPendingGpsLocation(null);
    setShowManualInput(true);
  };

  const handleSelectSuggestion = (loc) => {
    if (!loc?.coordinates?.coordinates || loc.coordinates.coordinates.length !== 2) {
      setSearchError('Selected location is missing verified coordinates.');
      return;
    }
    setPendingGpsLocation(null);
    setShowManualInput(false);
    setSearchText('');
    setSuggestions([]);
    setHasSearched(false);
    setSearchError(null);
    setGpsError(null);
    if (onSelect) onSelect(loc);
  };

  const handleClear = () => {
    setPendingGpsLocation(null);
    setSearchText('');
    setSuggestions([]);
    setHasSearched(false);
    setGpsError(null);
    setSearchError(null);
    setShowManualInput(true);
    if (onClear) onClear();
  };

  const activeLabel = formatShortPlace(value);

  return (
    <div className="space-y-2.5" data-testid="location-selector">
      {label && (
        <div className="flex items-center justify-between">
          <label className="block text-xs font-bold text-on-surface">{label}</label>
          {value && (
            <button
              type="button"
              onClick={() => setShowManualInput((prev) => !prev)}
              className="text-[11px] font-semibold text-primary hover:underline"
            >
              {showManualInput ? 'Hide Search' : 'Change Location'}
            </button>
          )}
        </div>
      )}

      {/* Confirmed Selected Location Pill */}
      {value && !pendingGpsLocation && (
        <div className="p-3 rounded-xl bg-primary-soft border border-primary/30 flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <span className="material-symbols-outlined text-primary text-[18px] mt-0.5 flex-shrink-0">
              location_on
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-on-primary-soft truncate">{activeLabel || 'Selected Location'}</p>
              {value.address && value.address !== activeLabel && (
                <p className="text-[11px] text-on-surface-variant line-clamp-1">{value.address}</p>
              )}
              {value.postalCode && (
                <p className="text-[10px] text-on-surface-variant">Postal Code: {value.postalCode}</p>
              )}
            </div>
          </div>

          {onClear && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear location"
              className="px-2.5 py-1 rounded-full border border-outline-variant bg-surface-bright text-[11px] font-semibold text-on-surface-variant hover:bg-error-container/40 hover:text-error transition-colors flex-shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* GPS Confirmation Card */}
      {pendingGpsLocation && (
        <div
          className="p-3.5 rounded-xl bg-primary-soft border border-primary space-y-2.5"
          data-testid="gps-confirmation-card"
        >
          <div className="flex items-start gap-2">
            <span className="material-symbols-outlined text-primary text-[18px] mt-0.5 flex-shrink-0">
              my_location
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                Detected Current Location
              </p>
              <p className="text-xs font-bold text-on-primary-soft">
                {formatShortPlace(pendingGpsLocation)}
              </p>
              <p className="text-[11px] text-on-surface-variant leading-snug mt-0.5">
                {pendingGpsLocation.address}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmGps}
              className="px-3.5 py-1.5 rounded-full bg-primary hover:bg-primary text-on-primary text-xs font-bold transition-colors"
            >
              Confirm Location
            </button>
            <button
              type="button"
              onClick={handleChangeGps}
              className="px-3.5 py-1.5 rounded-full bg-surface-bright border border-outline-variant text-on-surface-variant hover:bg-background text-xs font-semibold transition-colors"
            >
              Change
            </button>
          </div>
        </div>
      )}

      {/* Action Buttons Row: GPS & Saved Location */}
      <div className={`flex flex-wrap items-center gap-2 ${compact ? '' : 'pt-0.5'}`}>
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={detectingGps}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-soft hover:bg-success-container border border-primary-container/30 text-primary text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer min-h-[38px]"
        >
          <span className="material-symbols-outlined text-[16px] text-primary-container">
            {detectingGps ? 'progress_activity' : 'my_location'}
          </span>
          <span>{detectingGps ? 'Detecting location...' : 'Use Current Location'}</span>
        </button>

        {hasSavedLocation && (
          <button
            type="button"
            onClick={() => handleSelectSuggestion(savedLocation)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-bright hover:bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold transition-colors cursor-pointer min-h-[38px]"
          >
            <span className="material-symbols-outlined text-[15px] text-primary-container">bookmark</span>
            <span>Use Saved: {formatShortPlace(savedLocation)}</span>
          </button>
        )}
      </div>

      {/* GPS Error Notice */}
      {gpsError && (
        <div
          role="alert"
          className="p-2.5 rounded-xl bg-error-container/70 border border-error/30 text-[11px] text-on-error-container flex items-start gap-2"
        >
          <span className="material-symbols-outlined text-[16px] flex-shrink-0">location_off</span>
          <span>{gpsError}</span>
        </div>
      )}

      {/* Manual Location Search Input */}
      {(showManualInput || !value) && !pendingGpsLocation && (
        <div className="space-y-1.5 relative">
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <span className="material-symbols-outlined absolute left-3 top-2.5 text-[15px] text-on-surface-variant">
                search
              </span>
              <input
                type="text"
                value={searchText}
                onChange={(e) => handleSearchTextChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleManualSearchNow();
                  }
                }}
                placeholder={placeholder}
                aria-label="Enter location manually"
                className="w-full bg-background border border-outline-variant rounded-xl pl-8 pr-3 py-2 text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary"
              />
            </div>

            <button
              type="button"
              onClick={handleManualSearchNow}
              disabled={searching || searchText.trim().length < 2}
              className="px-3 py-2 rounded-xl bg-primary hover:bg-primary text-on-primary text-xs font-bold transition-colors disabled:opacity-50"
            >
              {searching ? '...' : 'Find'}
            </button>
          </div>

          <p className="text-[10px] text-on-surface-variant">
            Enter a city, area, or postal code and choose a verified match from suggestions.
          </p>

          {/* Search Error */}
          {searchError && (
            <div
              role="alert"
              className="p-2 rounded-xl bg-error-container/70 border border-error/30 text-[11px] text-on-error-container"
            >
              {searchError}
            </div>
          )}

          {/* Suggestions Dropdown */}
          {suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="Location suggestions"
              className="bg-surface-bright border border-outline-variant rounded-xl shadow-lg divide-y divide-primary-soft max-h-52 overflow-y-auto z-30"
            >
              {suggestions.map((loc, idx) => (
                <li key={loc.id || idx}>
                  <button
                    type="button"
                    role="option"
                    onClick={() => handleSelectSuggestion(loc)}
                    className="w-full text-left px-3 py-2.5 hover:bg-primary-soft transition-colors flex items-start gap-2"
                  >
                    <span className="material-symbols-outlined text-[16px] text-primary mt-0.5 flex-shrink-0">
                      location_on
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-on-primary-soft truncate">{loc.label || loc.city || loc.address}</p>
                      <p className="text-[11px] text-on-surface-variant line-clamp-1">{loc.address}</p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Empty Suggestions State */}
          {!searching && hasSearched && suggestions.length === 0 && !searchError && (
            <div className="p-2.5 rounded-xl bg-background border border-outline-variant text-[11px] text-on-surface-variant">
              No matching verified locations found for "{searchText.trim()}". Try a nearby city or postal code.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
