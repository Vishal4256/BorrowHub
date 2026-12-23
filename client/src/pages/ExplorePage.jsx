import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import EquipmentCard from '../components/EquipmentCard';
import LocationSelector from '../components/LocationSelector';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { categoriesList } from '../data/equipmentData';
import { runGsapContext } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

const RADIUS_OPTIONS = [5, 10, 25, 50, 100];

function getPlaceName(loc) {
  if (!loc) return '';
  const parts = [loc.city, loc.state].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return loc.label || loc.address || '';
}

export default function ExplorePage({ onOpenListItemModal, onOpenAuthModal, refreshTrigger }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, updateUserLocation } = useAuth();
  const resultsGridRef = useRef(null);

  const parseMaxPriceParam = (rawVal) => {
    const parsed = Number(rawVal);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(10000, Math.max(100, parsed)) : 10000;
  };

  const resolveCategoryParam = (rawCategory) => {
    if (!rawCategory || !rawCategory.trim()) return 'all';
    const trimmed = rawCategory.trim();
    if (trimmed.toLowerCase() === 'all') return 'all';
    const match = categoriesList.find(
      (cat) => cat.id.toLowerCase() === trimmed.toLowerCase() || cat.name.toLowerCase() === trimmed.toLowerCase()
    );
    return match ? (match.id === 'all' ? 'all' : match.name) : trimmed;
  };

  const initialSearch = searchParams.get('search') || '';
  const initialLocation = searchParams.get('location') || '';
  const initialMaxPrice = parseMaxPriceParam(searchParams.get('maxPrice'));
  const initialCategory = resolveCategoryParam(searchParams.get('category'));

  const [equipmentList, setEquipmentList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [locationFilter, setLocationFilter] = useState(initialLocation);
  const [selectedGeoLocation, setSelectedGeoLocation] = useState(null);
  const [radiusKm, setRadiusKm] = useState(25);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);

  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [maxPrice, setMaxPrice] = useState(initialMaxPrice);
  const [instantOnly, setInstantOnly] = useState(false);
  const [selectedCondition, setSelectedCondition] = useState('all');
  const [sortBy, setSortBy] = useState('recommended');
  const [viewMode, setViewMode] = useState('grid');
  const [activePin, setActivePin] = useState(null);

  const [showSavePrompt, setShowSavePrompt] = useState(false);
  const [savingPreferred, setSavingPreferred] = useState(false);
  const [saveMessage, setSaveMessage] = useState(null);

  const searchParamsString = searchParams.toString();
  const prevSearchParamsRef = useRef(searchParamsString);
  useEffect(() => {
    if (prevSearchParamsRef.current === searchParamsString) return;
    prevSearchParamsRef.current = searchParamsString;
    const params = new URLSearchParams(searchParamsString);
    setSearchQuery(params.get('search') || '');
    setLocationFilter(params.get('location') || '');
    setMaxPrice(parseMaxPriceParam(params.get('maxPrice')));
    setSelectedCategory(resolveCategoryParam(params.get('category')));
    setPage(1);
  }, [searchParamsString]);

  const hasGeoActive = Boolean(
    selectedGeoLocation?.coordinates?.coordinates &&
    selectedGeoLocation.coordinates.coordinates.length === 2
  );

  // Fetch equipment from MongoDB (nearby geospatial query when location selected, else standard explore)
  useEffect(() => {
    let cancelled = false;

    const fetchEquipment = async () => {
      try {
        setLoading(true);
        setFetchError(null);

        if (hasGeoActive) {
          const [lng, lat] = selectedGeoLocation.coordinates.coordinates;
          const nearbySort = sortBy === 'recommended' ? 'distance' : sortBy;
          const data = await api.getNearbyEquipment({
            lat,
            lng,
            radius: radiusKm,
            search: searchQuery.trim() || undefined,
            category: selectedCategory !== 'all' ? selectedCategory : undefined,
            maxPrice: maxPrice < 10000 ? maxPrice : undefined,
            instantBook: instantOnly ? true : undefined,
            condition: selectedCondition !== 'all' ? selectedCondition : undefined,
            sortBy: nearbySort,
            page,
            limit: 12
          });
          if (cancelled) return;
          setEquipmentList(Array.isArray(data?.items) ? data.items : []);
          setPagination(data?.pagination || null);
        } else {
          const data = await api.getEquipment({
            search: searchQuery,
            category: selectedCategory !== 'all' ? selectedCategory : undefined,
            maxPrice: maxPrice < 10000 ? maxPrice : undefined,
            instantBook: instantOnly ? true : undefined,
            location: locationFilter.trim() || undefined
          });
          if (cancelled) return;
          setEquipmentList(Array.isArray(data) ? data : []);
          setPagination(null);
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to fetch equipment listings:', err.message);
        setFetchError(err.message || 'Failed to fetch equipment listings.');
        setEquipmentList([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchEquipment();
    return () => {
      cancelled = true;
    };
  }, [
    hasGeoActive,
    selectedGeoLocation,
    radiusKm,
    page,
    searchQuery,
    locationFilter,
    selectedCategory,
    maxPrice,
    instantOnly,
    selectedCondition,
    sortBy,
    refreshTrigger
  ]);

  // Client-side sort and condition refinement (for standard non-geo mode; geo mode sorts on backend)
  const filteredEquipment = useMemo(() => {
    if (hasGeoActive) return equipmentList;

    return equipmentList
      .filter((item) => {
        if (
          selectedCondition !== 'all' &&
          item.condition &&
          !item.condition.toLowerCase().includes(selectedCondition.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price-low') return a.pricePerDay - b.pricePerDay;
        if (sortBy === 'price-high') return b.pricePerDay - a.pricePerDay;
        if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
        return 0;
      });
  }, [equipmentList, hasGeoActive, selectedCondition, sortBy]);

  // GSAP staggered entrance for marketplace cards & empty state
  useEffect(() => {
    if (loading || !resultsGridRef.current) return;
    return runGsapContext(resultsGridRef, (gsap) => {
      if (filteredEquipment.length > 0 && viewMode === 'grid') {
        gsap.from('.equipment-card', {
          y: 16,
          opacity: 0,
          duration: 0.38,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'transform,opacity'
        });
      } else if (filteredEquipment.length === 0) {
        gsap.from('.explore-empty-state', {
          y: 14,
          opacity: 0,
          duration: 0.35,
          ease: 'power2.out',
          clearProps: 'transform,opacity'
        });
      }
    });
  }, [loading, filteredEquipment.length, viewMode, hasGeoActive, radiusKm]);

  const handleSelectGeoLocation = (loc) => {
    setSelectedGeoLocation(loc);
    setLocationFilter('');
    setPage(1);
    setSortBy('recommended');
    setSaveMessage(null);

    if (user) {
      const existingCoords = user.preferredLocation?.coordinates?.coordinates;
      const newCoords = loc?.coordinates?.coordinates;
      const isDifferent =
        !existingCoords ||
        !newCoords ||
        existingCoords[0] !== newCoords[0] ||
        existingCoords[1] !== newCoords[1];
      setShowSavePrompt(isDifferent);
    } else {
      setShowSavePrompt(false);
    }
  };

  const handleClearGeoLocation = () => {
    setSelectedGeoLocation(null);
    setShowSavePrompt(false);
    setSaveMessage(null);
    setPage(1);
    setPagination(null);
  };

  const handleSavePreferredLocation = async () => {
    if (!selectedGeoLocation || !user) return;
    try {
      setSavingPreferred(true);
      await updateUserLocation({
        address: selectedGeoLocation.address || getPlaceName(selectedGeoLocation),
        city: selectedGeoLocation.city || '',
        state: selectedGeoLocation.state || '',
        country: selectedGeoLocation.country || '',
        postalCode: selectedGeoLocation.postalCode || '',
        coordinates: selectedGeoLocation.coordinates
      });
      setShowSavePrompt(false);
      setSaveMessage('Preferred location saved to your profile.');
    } catch (err) {
      setSaveMessage(err.message || 'Could not save preferred location.');
    } finally {
      setSavingPreferred(false);
    }
  };

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setMaxPrice(10000);
    setInstantOnly(false);
    setSelectedCondition('all');
    setSearchQuery('');
    setLocationFilter('');
    setSelectedGeoLocation(null);
    setRadiusKm(25);
    setPage(1);
    setPagination(null);
    setSortBy('recommended');
    setShowSavePrompt(false);
    setSaveMessage(null);
    setSearchParams({});
  };

  const activePlaceName = getPlaceName(selectedGeoLocation);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-6">
      
      {/* Top Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-outline-variant">
        <div>
          <span className="text-xs font-bold text-primary-container uppercase tracking-wider">Community Marketplace</span>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-on-surface mt-0.5">
            Explore Equipment Marketplace
          </h1>
          <p className="text-xs text-on-surface-variant mt-1">
            {hasGeoActive ? (
              <span>
                Showing equipment near <strong className="text-on-surface">{activePlaceName}</strong> within{' '}
                <strong className="text-primary-container">{radiusKm} km</strong> ({pagination?.total ?? filteredEquipment.length}{' '}
                {(pagination?.total ?? filteredEquipment.length) === 1 ? 'item' : 'items'})
              </span>
            ) : (
              <span>
                Showing <strong className="text-on-surface">{filteredEquipment.length}</strong>{' '}
                {filteredEquipment.length === 1 ? 'item' : 'items'} from MongoDB
                {locationFilter ? <span> matching <strong>{locationFilter}</strong></span> : ''}
              </span>
            )}
          </p>
        </div>

        {/* View Switcher, Mobile Filter Trigger & Sort */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-bright border border-outline-variant text-xs font-bold text-on-surface min-h-[38px]"
          >
            <span className="material-symbols-outlined text-[16px] text-primary-container">tune</span>
            <span>{mobileFiltersOpen ? 'Hide Filters' : 'Filters'}</span>
          </button>

          {/* Sort Dropdown */}
          <div className="flex items-center gap-1.5 text-xs text-on-surface-variant">
            <label htmlFor="explore-sort" className="font-semibold">Sort:</label>
            <select
              id="explore-sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              className="bg-surface-bright border border-outline-variant rounded-xl px-3 py-2 text-xs font-semibold text-on-surface focus:outline-none focus:border-primary-container cursor-pointer min-h-[38px]"
            >
              <option value="recommended">{hasGeoActive ? 'Nearest First' : 'Recommended'}</option>
              <option value="price-low">Price: Low to High</option>
              <option value="price-high">Price: High to Low</option>
              <option value="rating">Highest Rated</option>
            </select>
          </div>

          {/* Grid vs Map Toggle */}
          <div className="inline-flex p-1 rounded-xl bg-surface-container-low border border-outline-variant">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid View"
              title="Grid View"
              className={`p-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-surface-bright text-primary shadow-2xs' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">grid_view</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              aria-label="Map View"
              title="Map View"
              className={`p-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'map' ? 'bg-surface-bright text-primary shadow-2xs' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">map</span>
            </button>
          </div>
        </div>
      </div>

      {/* Smart Location & Distance Bar */}
      <section className="bg-surface-bright rounded-2xl border border-outline-variant p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7">
            <LocationSelector
              value={selectedGeoLocation}
              savedLocation={user?.preferredLocation}
              label="Search Near a Location"
              placeholder="Enter city, area, locality, or postal code (e.g. Phagwara, Punjab)..."
              onSelect={handleSelectGeoLocation}
              onClear={handleClearGeoLocation}
              compact
            />
          </div>

          <div className="lg:col-span-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-on-surface">Distance Radius</span>
              {!hasGeoActive && (
                <span className="text-[11px] text-on-surface-variant">Select a location to filter by km</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Distance filter">
              {RADIUS_OPTIONS.map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => {
                    setRadiusKm(km);
                    setPage(1);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors border cursor-pointer min-h-[36px] ${
                    radiusKm === km
                      ? 'bg-primary text-on-primary border-primary shadow-2xs'
                      : 'bg-background text-on-surface-variant border-outline-variant hover:border-primary-container'
                  }`}
                >
                  {km} km
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Permission Prompt to Save Preferred Location */}
        {showSavePrompt && selectedGeoLocation && user && (
          <div className="p-3 rounded-xl bg-primary-soft border border-primary-container/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs text-on-surface">
              Save <strong>{activePlaceName}</strong> as your preferred BorrowHub location?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSavePreferredLocation}
                disabled={savingPreferred}
                className="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingPreferred ? 'Saving...' : 'Save Location'}
              </button>
              <button
                type="button"
                onClick={() => setShowSavePrompt(false)}
                className="px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-bright text-xs font-semibold text-on-surface-variant hover:bg-background cursor-pointer"
              >
                Not now
              </button>
            </div>
          </div>
        )}

        {saveMessage && (
          <p className="text-xs font-semibold text-primary-container flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px]">check_circle</span>
            <span>{saveMessage}</span>
          </p>
        )}
      </section>

      {/* Main Grid: Left Filter Sidebar + Right Results Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT FILTER SIDEBAR */}
        <aside className={`${mobileFiltersOpen ? 'block' : 'hidden'} lg:block lg:col-span-3 bg-surface-bright rounded-2xl border border-outline-variant p-5 shadow-2xs space-y-6`}>
          <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
            <span className="font-display font-bold text-sm text-on-surface flex items-center gap-1.5">
              <span className="material-symbols-outlined text-base text-primary-container">tune</span>
              <span>Filters</span>
            </span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-[11px] font-bold text-primary-container hover:underline cursor-pointer"
            >
              Reset All
            </button>
          </div>

          <div>
            <label htmlFor="explore-keyword" className="block text-xs font-bold text-on-surface mb-1.5">Keyword Search</label>
            <div className="relative">
              <span className="material-symbols-outlined absolute left-3 top-2.5 text-[16px] text-on-surface-variant">search</span>
              <input
                id="explore-keyword"
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Filter by name or tag..."
                className="w-full bg-background border border-outline-variant rounded-xl pl-9 pr-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary-container"
              />
            </div>
          </div>

          {!hasGeoActive && (
            <div>
              <label htmlFor="explore-area-text" className="block text-xs font-bold text-on-surface mb-1.5">Filter by Area Text</label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-2.5 text-[16px] text-on-surface-variant">location_on</span>
                <input
                  id="explore-area-text"
                  type="text"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  placeholder="City, area, or neighborhood..."
                  className="w-full bg-background border border-outline-variant rounded-xl pl-9 pr-3 py-2 text-xs text-on-surface focus:outline-none focus:border-primary-container"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-on-surface mb-2">Category</label>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setPage(1);
                }}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  selectedCategory === 'all' ? 'bg-primary-soft text-primary font-bold' : 'text-on-surface-variant hover:bg-surface-container-low'
                }`}
              >
                <span>All Equipment</span>
              </button>
              {categoriesList.filter((c) => c.id !== 'all').map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.name);
                    setPage(1);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                    selectedCategory === cat.name ? 'bg-primary-soft text-primary font-bold' : 'text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[16px] text-primary-container">{cat.icon}</span>
                    <span>{cat.name}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-bold text-on-surface mb-2">
              <span>Max Daily Price</span>
              <span className="text-primary-container font-extrabold tabular-nums">{formatCurrency(maxPrice, 0)}/day</span>
            </div>
            <input
              type="range"
              min="100"
              max="10000"
              step="100"
              value={maxPrice}
              aria-label="Maximum daily price"
              onChange={(e) => {
                setMaxPrice(Number(e.target.value));
                setPage(1);
              }}
              className="w-full accent-primary-container cursor-pointer"
            />
          </div>

          <div className="pt-2 border-t border-outline-variant">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-bold text-on-surface flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-secondary" style={{ fontVariationSettings: "'FILL' 1" }}>bolt</span>
                <span>Instant Book Only</span>
              </span>
              <input
                type="checkbox"
                checked={instantOnly}
                onChange={(e) => {
                  setInstantOnly(e.target.checked);
                  setPage(1);
                }}
                className="w-4 h-4 accent-primary-container rounded cursor-pointer"
              />
            </label>
          </div>
        </aside>

        {/* RIGHT RESULTS CONTENT */}
        <main ref={resultsGridRef} className="lg:col-span-9 flex flex-col gap-6">
          {fetchError && (
            <div role="alert" className="p-4 rounded-2xl bg-error-container border border-error/25 text-xs text-error flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-base">error</span>
                <span>{fetchError}</span>
              </div>
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-1.5 rounded-lg bg-surface-bright text-error font-bold border border-error/20"
              >
                Reset
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="bg-surface-bright rounded-2xl h-72 animate-pulse border border-outline-variant" />
              ))}
            </div>
          ) : viewMode === 'grid' ? (
            filteredEquipment.length === 0 ? (
              <div className="explore-empty-state bg-surface-bright rounded-2xl border border-dashed border-outline-variant p-12 text-center flex flex-col items-center gap-3">
                <span className="material-symbols-outlined text-5xl text-on-surface-variant">search_off</span>
                <h3 className="text-base font-bold text-on-surface">
                  {hasGeoActive
                    ? `No equipment found within ${radiusKm} km of ${activePlaceName}`
                    : 'No listings match your criteria'}
                </h3>
                <p className="text-xs text-on-surface-variant max-w-sm">
                  {hasGeoActive
                    ? 'Try expanding your search radius or clearing filters to discover gear nearby.'
                    : equipmentList.length === 0
                    ? 'No equipment has been listed in the database yet. Create the first listing!'
                    : 'Try clearing your filters or keyword search to see more equipment.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2.5 mt-2">
                  {hasGeoActive && radiusKm < 100 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRadiusKm(100);
                        setPage(1);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-primary-container text-on-primary text-xs font-bold hover:bg-primary transition-colors cursor-pointer"
                    >
                      Expand to 100 km
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-4 py-2.5 rounded-xl border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                  >
                    Reset Filters
                  </button>
                  {onOpenListItemModal && (
                    <button
                      type="button"
                      onClick={onOpenListItemModal}
                      className="px-5 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-bold hover:bg-primary-container transition-colors cursor-pointer"
                    >
                      List Equipment
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredEquipment.map((item) => (
                    <EquipmentCard
                      key={item._id || item.id}
                      item={item}
                      onOpenAuthModal={onOpenAuthModal}
                    />
                  ))}
                </div>

                {pagination && pagination.totalPages > 1 && (
                  <div className="flex items-center justify-between pt-4 border-t border-outline-variant text-xs">
                    <span className="text-on-surface-variant">
                      Page <strong className="text-on-surface">{pagination.page}</strong> of{' '}
                      <strong className="text-on-surface">{pagination.totalPages}</strong> ({pagination.total} results)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!pagination.hasPrevPage}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="px-3.5 py-2 rounded-xl border border-outline-variant font-semibold text-on-surface hover:bg-surface-container-low disabled:opacity-40 cursor-pointer"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={!pagination.hasNextPage}
                        onClick={() => setPage((p) => p + 1)}
                        className="px-3.5 py-2 rounded-xl bg-primary text-on-primary font-semibold hover:bg-primary-container disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          ) : (
            /* Map View */
            <div className="bg-surface-bright rounded-2xl border border-outline-variant overflow-hidden shadow-2xs relative h-[520px] flex flex-col">
              <div className="p-3.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between text-xs">
                <span className="font-bold text-primary flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-primary-container">hub</span>
                  <span>
                    {hasGeoActive ? `Nearby Pin View (${activePlaceName} • ${radiusKm} km)` : 'Community Pin View'}
                  </span>
                </span>
                <span className="text-on-surface-variant">{filteredEquipment.length} equipment listings</span>
              </div>

              <div className="flex-1 bg-primary-soft/50 relative overflow-hidden flex items-center justify-center">
                <div
                  className="absolute inset-0 opacity-25 pointer-events-none"
                  style={{ backgroundImage: 'radial-gradient(var(--color-primary) 1px, transparent 1px)', backgroundSize: '24px 24px' }}
                />

                {filteredEquipment.length === 0 ? (
                  <div className="text-center p-6 text-xs text-on-surface-variant">
                    <span className="material-symbols-outlined text-4xl mb-1 text-on-surface-variant">map</span>
                    <p className="font-bold text-on-surface">No equipment pins to display</p>
                    <p>Pins appear here as listings match your filters.</p>
                  </div>
                ) : (
                  filteredEquipment.map((item, idx) => {
                    const itemId = item._id || item.id;
                    const leftPos = 18 + ((idx * 27) % 64);
                    const topPos = 22 + ((idx * 31) % 56);
                    const isSelected = activePin?._id === itemId || activePin?.id === itemId;
                    return (
                      <button
                        key={itemId}
                        type="button"
                        onClick={() => setActivePin(item)}
                        className={`absolute transform -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl shadow-md font-bold text-xs flex items-center gap-1 transition-transform hover:scale-105 cursor-pointer tabular-nums ${
                          isSelected
                            ? 'bg-primary-container text-on-primary ring-2 ring-surface-bright z-20'
                            : 'bg-primary text-on-primary z-10'
                        }`}
                        style={{ left: `${leftPos}%`, top: `${topPos}%` }}
                      >
                        <span className="material-symbols-outlined text-[14px]">sell</span>
                        <span>{formatCurrency(item.pricePerDay, 0)}</span>
                      </button>
                    );
                  })
                )}

                {activePin && (
                  <div className="absolute bottom-5 left-5 right-5 max-w-sm bg-surface-bright rounded-2xl p-4 shadow-xl border border-outline-variant z-30">
                    <div className="flex justify-between items-start gap-3">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-primary-container uppercase tracking-wider">{activePin.category}</span>
                        <h4 className="text-xs font-bold text-on-surface truncate">{activePin.title}</h4>
                        <p className="text-xs font-extrabold text-primary mt-1">
                          {formatCurrency(activePin.pricePerDay, 0)}/day •{' '}
                          {typeof activePin.distanceKm === 'number'
                            ? `${activePin.distanceKm.toFixed(1)} km away (${activePin.location})`
                            : activePin.location}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActivePin(null)}
                        aria-label="Close selected pin details"
                        className="text-on-surface-variant hover:text-on-surface cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-sm">close</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
