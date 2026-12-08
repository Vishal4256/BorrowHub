import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import EquipmentCard from '../components/EquipmentCard';
import { api, resolveImageUrl } from '../services/api';
import { categoriesList } from '../data/equipmentData';
import { runGsapContext, animateNumberCount, isSmallViewport } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

export default function HomePage({ onOpenListItemModal, onOpenAuthModal, refreshTrigger }) {
  const navigate = useNavigate();
  const pageRef = useRef(null);
  const statsSectionRef = useRef(null);
  const statRefs = useRef({});

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLocation, setSearchLocation] = useState('');
  const [equipment, setEquipment] = useState([]);
  const [stats, setStats] = useState({
    totalEquipment: 0,
    totalUsers: 0,
    totalBookings: 0,
    totalCommunitySavings: 0,
    co2SavedKg: 0
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [items, statsData] = await Promise.all([
          api.getEquipment(),
          api.getStats().catch(() => ({
            totalEquipment: 0,
            totalUsers: 0,
            totalBookings: 0,
            totalCommunitySavings: 0,
            co2SavedKg: 0
          }))
        ]);
        setEquipment(Array.isArray(items) ? items : []);
        setStats(statsData || {});
      } catch (err) {
        console.error('Failed to load homepage data:', err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [refreshTrigger]);

  // Hero entrance, scroll reveals, and desktop-only subtle parallax
  useEffect(() => {
    return runGsapContext(pageRef, (gsap) => {
      const heroTl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      heroTl
        .from('.hero-stagger', {
          y: 22,
          opacity: 0,
          duration: 0.55,
          stagger: 0.09,
          clearProps: 'transform,opacity'
        })
        .from(
          '.hero-showcase',
          {
            y: 24,
            opacity: 0,
            scale: 0.98,
            duration: 0.6,
            clearProps: 'transform,opacity'
          },
          '-=0.35'
        );

      if (!isSmallViewport()) {
        gsap.to('.hero-parallax', {
          y: -22,
          ease: 'none',
          scrollTrigger: {
            trigger: '.hero-section',
            start: 'top top',
            end: 'bottom top',
            scrub: 0.6
          }
        });
      }

      gsap.utils.toArray('.home-reveal').forEach((section) => {
        gsap.from(section, {
          y: 24,
          opacity: 0,
          duration: 0.55,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: section,
            start: 'top 86%',
            once: true
          }
        });
      });
    });
  }, []);

  // Scroll-triggered count-up for real MongoDB community stats
  useEffect(() => {
    if (!statsSectionRef.current) return;
    return runGsapContext(statsSectionRef, (_gsap, ScrollTrigger) => {
      ScrollTrigger.create({
        trigger: statsSectionRef.current,
        start: 'top 88%',
        once: true,
        onEnter: () => {
          animateNumberCount(statRefs.current.equipment, stats.totalEquipment || 0);
          animateNumberCount(statRefs.current.users, stats.totalUsers || 0);
          animateNumberCount(statRefs.current.bookings, stats.totalBookings || 0);
          animateNumberCount(statRefs.current.savings, stats.totalCommunitySavings || 0, { prefix: '₹' });
        }
      });
    });
  }, [stats]);

  const dynamicLocations = useMemo(() => {
    const locSet = new Set();
    equipment.forEach((item) => {
      if (item.location) locSet.add(item.location.trim());
    });
    return Array.from(locSet);
  }, [equipment]);

  const filteredEquipment = useMemo(() => {
    if (selectedCategory === 'all') return equipment;
    return equipment.filter((item) => item.category === selectedCategory);
  }, [equipment, selectedCategory]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.append('search', searchQuery.trim());
    if (searchLocation.trim()) params.append('location', searchLocation.trim());
    const qs = params.toString();
    navigate(`/explore${qs ? `?${qs}` : ''}`);
  };

  const featuredPrimary = equipment[0] || null;
  const featuredSecondary = equipment[1] || null;

  return (
    <div ref={pageRef} className="flex flex-col gap-16 sm:gap-20 pb-20">
      
      {/* 1. HERO SECTION */}
      <section className="hero-section max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 md:pt-14 w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          
          {/* Hero Left Column */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            <div className="hero-stagger inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-primary-soft border border-outline-variant w-fit">
              <span className="material-symbols-outlined text-primary-container text-[16px]" style={{ fontVariationSettings: "'FILL' 1" }}>eco</span>
              <span className="text-xs font-semibold text-primary">Neighborhood & Campus Equipment Sharing</span>
            </div>

            <h1 className="hero-stagger text-[32px] sm:text-5xl lg:text-[54px] font-display font-bold text-on-surface tracking-tight leading-[1.08]">
              Good gear.{' '}
              <span className="text-primary-container">Closer than you think.</span>
            </h1>

            <p className="hero-stagger text-base sm:text-lg text-on-surface-variant max-w-xl leading-relaxed">
              Find cameras, workshop tools, audio rigs and outdoor gear shared by people nearby, with clear rental details and protected booking dates.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="hero-stagger flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/explore"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary font-bold text-sm shadow-sm transition-colors min-h-[46px]"
              >
                <span>Explore Equipment</span>
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </Link>

              <button
                type="button"
                onClick={onOpenListItemModal}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-surface-bright border border-outline-variant hover:border-primary text-on-surface font-bold text-sm shadow-2xs transition-colors min-h-[46px] cursor-pointer"
              >
                <span>Lend an Item</span>
                <span className="material-symbols-outlined text-[18px] text-primary-container">add_circle</span>
              </button>

              <Link
                to="/ai-planner"
                className="inline-flex items-center gap-1.5 px-4 py-3.5 rounded-xl bg-secondary-container/25 hover:bg-secondary-container/40 border border-secondary-container/70 text-on-surface text-xs sm:text-sm font-bold transition-colors min-h-[46px]"
              >
                <span className="material-symbols-outlined text-[17px] text-secondary" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                <span>AI Rig Planner</span>
              </Link>
            </div>

            {/* Honest Trust Indicators */}
            <div className="hero-stagger pt-5 border-t border-outline-variant flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-on-surface-variant">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-primary-soft text-primary-container flex items-center justify-center">
                  <span className="material-symbols-outlined text-[16px]">lock</span>
                </span>
                <span className="font-semibold text-on-surface">Approval-Gated Locker PINs</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-primary-soft text-primary-container flex items-center justify-center">
                  <span className="material-symbols-outlined text-[16px]">location_on</span>
                </span>
                <span className="font-semibold text-on-surface">GPS & Radius Discovery</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-primary-soft text-primary-container flex items-center justify-center">
                  <span className="material-symbols-outlined text-[16px]">event_available</span>
                </span>
                <span className="font-semibold text-on-surface">Overlap-Protected Dates</span>
              </div>
            </div>
          </div>

          {/* Hero Right Column: Composed Showcase */}
          <div className="lg:col-span-5 hero-showcase hero-parallax relative">
            <div className="bg-surface-bright rounded-2xl border border-outline-variant p-4 sm:p-5 shadow-md space-y-4">
              {featuredPrimary ? (
                <>
                  <Link
                    to={`/equipment/${featuredPrimary._id || featuredPrimary.id}`}
                    className="block group rounded-xl overflow-hidden bg-surface-container-low border border-outline-variant"
                  >
                    <div className="relative aspect-[16/10] overflow-hidden">
                      <img
                        src={resolveImageUrl(featuredPrimary.images?.[0]) || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80'}
                        alt={featuredPrimary.title}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                      />
                      {featuredPrimary.location && (
                        <span className="absolute top-3 left-3 bg-surface-bright/95 backdrop-blur-md px-2.5 py-1 rounded-lg text-[11px] font-semibold text-primary flex items-center gap-1 shadow-xs">
                          <span className="material-symbols-outlined text-[14px] text-primary-container">location_on</span>
                          <span className="truncate max-w-[180px]">{featuredPrimary.location}</span>
                        </span>
                      )}
                    </div>
                    <div className="p-3.5 flex items-center justify-between gap-3 bg-surface-bright">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-primary-container">{featuredPrimary.category}</span>
                        <h3 className="text-sm font-bold text-on-surface truncate">{featuredPrimary.title}</h3>
                      </div>
                      <div className="text-right flex-shrink-0 tabular-nums">
                        <span className="text-base font-extrabold text-primary">{formatCurrency(featuredPrimary.pricePerDay, 0)}</span>
                        <span className="text-[11px] text-on-surface-variant block">/ day</span>
                      </div>
                    </div>
                  </Link>

                  <div className="grid grid-cols-2 gap-3">
                    {featuredSecondary ? (
                      <Link
                        to={`/equipment/${featuredSecondary._id || featuredSecondary.id}`}
                        className="p-3 rounded-xl bg-background border border-outline-variant hover:border-primary-container transition-colors flex flex-col justify-between"
                      >
                        <span className="text-[10px] font-bold uppercase text-on-surface-variant truncate">{featuredSecondary.category}</span>
                        <p className="text-xs font-bold text-on-surface line-clamp-1 mt-1">{featuredSecondary.title}</p>
                        <p className="text-xs font-extrabold text-primary-container mt-1 tabular-nums">{formatCurrency(featuredSecondary.pricePerDay, 0)}/day</p>
                      </Link>
                    ) : (
                      <Link
                        to="/explore"
                        className="p-3 rounded-xl bg-background border border-outline-variant hover:border-primary-container transition-colors flex flex-col justify-between"
                      >
                        <span className="material-symbols-outlined text-primary-container text-lg">explore</span>
                        <p className="text-xs font-bold text-on-surface mt-1">Explore Hub</p>
                        <span className="text-[11px] text-on-surface-variant">Filter by km</span>
                      </Link>
                    )}

                    <Link
                      to="/ai-planner"
                      className="p-3 rounded-xl bg-primary text-on-primary hover:bg-primary-container transition-colors flex flex-col justify-between"
                    >
                      <span className="material-symbols-outlined text-secondary text-lg" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                      <p className="text-xs font-bold mt-1">AI Rig Planner</p>
                      <span className="text-[11px] text-primary-soft">Match live gear</span>
                    </Link>
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl bg-surface-container-low border border-dashed border-outline-variant p-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-xl bg-primary-soft text-primary-container flex items-center justify-center mx-auto">
                      <span className="material-symbols-outlined text-2xl">inventory_2</span>
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-on-surface">Community Catalog Ready</h3>
                      <p className="text-xs text-on-surface-variant mt-1">
                        No listings are currently published. Be the first neighbor to list equipment in MongoDB.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenListItemModal}
                      className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors cursor-pointer"
                    >
                      List First Item
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Link
                      to="/explore"
                      className="p-3 rounded-xl bg-background border border-outline-variant hover:border-primary-container transition-colors"
                    >
                      <span className="material-symbols-outlined text-primary-container text-lg">my_location</span>
                      <p className="text-xs font-bold text-on-surface mt-1">Nearby Search</p>
                      <span className="text-[11px] text-on-surface-variant">5 km – 100 km</span>
                    </Link>
                    <Link
                      to="/ai-planner"
                      className="p-3 rounded-xl bg-primary text-on-primary hover:bg-primary-container transition-colors"
                    >
                      <span className="material-symbols-outlined text-secondary text-lg" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                      <p className="text-xs font-bold mt-1">AI Rig Planner</p>
                      <span className="text-[11px] text-primary-soft">Build gear kits</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. QUICK SEARCH & CATEGORY BAR */}
      <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-6">
        <form onSubmit={handleSearchSubmit} className="bg-surface-bright rounded-2xl p-4 sm:p-5 shadow-2xs border border-outline-variant">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-5 flex items-center gap-3 px-3 py-2 rounded-xl bg-background border border-outline-variant focus-within:border-primary-container">
              <span className="material-symbols-outlined text-primary-container">search</span>
              <div className="w-full min-w-0">
                <label htmlFor="home-search-input" className="block text-[10px] font-bold text-on-surface-variant uppercase">
                  What do you need?
                </label>
                <input
                  id="home-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="e.g. Cinema rig, hammer drill, tent"
                  className="w-full bg-transparent text-xs font-semibold text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                />
              </div>
            </div>

            <div className="md:col-span-4 flex items-center gap-3 px-3 py-2 rounded-xl bg-background border border-outline-variant focus-within:border-primary-container">
              <span className="material-symbols-outlined text-primary-container">location_on</span>
              <div className="w-full min-w-0">
                <label htmlFor="home-location-input" className="block text-[10px] font-bold text-on-surface-variant uppercase">
                  City or Area
                </label>
                <input
                  id="home-location-input"
                  type="text"
                  list="homepage-locations"
                  value={searchLocation}
                  onChange={(e) => setSearchLocation(e.target.value)}
                  placeholder={dynamicLocations.length > 0 ? 'All locations or enter city...' : 'Enter city or neighborhood...'}
                  className="w-full bg-transparent text-xs font-semibold text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                />
                {dynamicLocations.length > 0 && (
                  <datalist id="homepage-locations">
                    {dynamicLocations.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                )}
              </div>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full py-3.5 px-5 rounded-xl bg-primary-container hover:bg-primary text-on-primary text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-2xs cursor-pointer min-h-[46px]"
              >
                <span className="material-symbols-outlined text-[18px]">near_me</span>
                <span>Find Near Me</span>
              </button>
            </div>
          </div>
        </form>

        {/* Browse by Category */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-on-surface uppercase tracking-wider">Browse by Category</h2>
            <Link to="/explore" className="text-xs font-semibold text-primary-container hover:underline">
              Open Full Filters
            </Link>
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto pb-2 scrollbar-none">
            {categoriesList.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`whitespace-nowrap px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer min-h-[40px] ${
                  selectedCategory === cat.id
                    ? 'bg-primary text-on-primary shadow-2xs'
                    : 'bg-surface-bright text-on-surface-variant border border-outline-variant hover:border-primary-container/50 hover:bg-primary-soft/50'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">{cat.icon}</span>
                <span>{cat.name}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 3. FEATURED EQUIPMENT */}
      <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
          <div>
            <span className="text-xs font-bold text-primary-container uppercase tracking-wider">Live Marketplace</span>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-on-surface mt-0.5">Featured Equipment</h2>
            <p className="text-xs sm:text-sm text-on-surface-variant mt-1">
              Real listings stored in MongoDB and shared by verified community members.
            </p>
          </div>
          <Link to="/explore" className="text-xs font-bold text-primary hover:text-primary-container inline-flex items-center gap-1 w-fit">
            <span>View All ({equipment.length})</span>
            <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="bg-surface-bright rounded-2xl h-72 animate-pulse border border-outline-variant" />
            ))}
          </div>
        ) : filteredEquipment.length === 0 ? (
          <div className="bg-surface-bright rounded-2xl border border-dashed border-outline-variant p-12 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-4xl text-on-surface-variant">inventory_2</span>
            <h3 className="text-base font-bold text-on-surface">
              {equipment.length === 0 ? 'No equipment listings yet' : 'No listings in this category'}
            </h3>
            <p className="text-xs text-on-surface-variant max-w-sm">
              {equipment.length === 0
                ? 'Be the first in your neighborhood to share cameras, tools, or outdoor equipment.'
                : 'Select another category or browse the full marketplace.'}
            </p>
            <button
              type="button"
              onClick={equipment.length === 0 ? onOpenListItemModal : () => setSelectedCategory('all')}
              className="mt-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors cursor-pointer"
            >
              {equipment.length === 0 ? 'List an Item Now' : 'Show All Categories'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {filteredEquipment.slice(0, 8).map((item) => (
              <EquipmentCard
                key={item._id || item.id}
                item={item}
                onOpenAuthModal={onOpenAuthModal}
              />
            ))}
          </div>
        )}
      </section>

      {/* 4. HOW BORROWHUB WORKS */}
      <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <span className="text-xs font-bold text-primary-container uppercase tracking-wider">Simple End-to-End Flow</span>
          <h2 className="text-2xl sm:text-3xl font-display font-bold text-on-surface mt-1">How BorrowHub Works</h2>
          <p className="text-xs sm:text-sm text-on-surface-variant mt-1.5">
            Four clear steps from discovering nearby gear to safe pickup and return.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { num: '01', icon: 'my_location', title: 'Discover Nearby', desc: 'Search with GPS or manual city selection and filter by 5 km to 100 km radius.' },
            { num: '02', icon: 'event_available', title: 'Reserve Dates', desc: 'Pick your pickup and return dates with automatic double-booking conflict protection.' },
            { num: '03', icon: 'pin', title: 'Unlock with PIN', desc: 'Once approved by the lender, retrieve your dynamic locker passcode for pickup.' },
            { num: '04', icon: 'task_alt', title: 'Return & Settle', desc: 'Complete the handover checklist and return inspection to close the rental cleanly.' }
          ].map((step) => (
            <div key={step.num} className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px] text-primary-container">{step.icon}</span>
                </div>
                <span className="text-xs font-extrabold text-on-surface-variant tabular-nums">{step.num}</span>
              </div>
              <h3 className="font-bold text-sm text-on-surface">{step.title}</h3>
              <p className="text-xs text-on-surface-variant leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. BENEFITS FOR BORROWERS & LENDERS + TRUST & SAFETY */}
      <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-surface-bright rounded-2xl border border-outline-variant p-6 sm:p-8 shadow-2xs space-y-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-primary-soft text-primary text-xs font-bold">
              <span className="material-symbols-outlined text-[15px] text-primary-container">shopping_bag</span>
              For Borrowers
            </span>
            <h3 className="text-xl font-bold text-on-surface">Use pro equipment without buying retail</h3>
            <ul className="space-y-2.5 text-xs sm:text-sm text-on-surface-variant">
              <li className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary-container flex-shrink-0">check_circle</span>
                <span>Compare daily rates and refundable deposits upfront before booking.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary-container flex-shrink-0">check_circle</span>
                <span>See exact distance in kilometres from your chosen neighborhood or GPS point.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary-container flex-shrink-0">check_circle</span>
                <span>Coordinate pickup details securely via private in-app messaging.</span>
              </li>
            </ul>
          </div>

          <div className="bg-surface-bright rounded-2xl border border-outline-variant p-6 sm:p-8 shadow-2xs space-y-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-secondary-container/25 text-on-surface text-xs font-bold">
              <span className="material-symbols-outlined text-[15px] text-secondary">storefront</span>
              For Lenders
            </span>
            <h3 className="text-xl font-bold text-on-surface">Put idle tools and cameras to work safely</h3>
            <ul className="space-y-2.5 text-xs sm:text-sm text-on-surface-variant">
              <li className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary-container flex-shrink-0">check_circle</span>
                <span>Choose Instant Book or manual request approval per equipment listing.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary-container flex-shrink-0">check_circle</span>
                <span>Get smart daily rate suggestions and track active/completed payouts in Lender Hub.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary-container flex-shrink-0">check_circle</span>
                <span>Protect active bookings with deletion locks and return condition checklists.</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Trust & Safety Strip */}
        <div className="bg-surface-container-low rounded-2xl border border-outline-variant p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-primary text-primary-container flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined text-[22px]" style={{ fontVariationSettings: "'FILL' 1" }}>verified_user</span>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-on-surface">Built-In Trust, Privacy & Security</h3>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Bcrypt password hashing, JWT role guards, private coordinate isolation, and approval-gated locker PINs.
              </p>
            </div>
          </div>
          <Link
            to="/trust-safety"
            className="px-4 py-2.5 rounded-xl bg-surface-bright border border-outline-variant hover:border-primary text-xs font-bold text-on-surface transition-colors w-fit flex-shrink-0"
          >
            Read Trust & Safety
          </Link>
        </div>
      </section>

      {/* 6. AI GEAR PLANNER INTRODUCTION */}
      <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="rounded-2xl bg-primary text-on-primary p-8 md:p-12 shadow-md border border-primary grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-secondary-container/20 border border-secondary-container/60 text-secondary text-xs font-bold w-fit">
              <span className="material-symbols-outlined text-[15px]" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
              <span>AI Gear Planner</span>
            </div>

            <h2 className="text-2xl sm:text-3xl md:text-4xl font-display font-bold text-on-primary leading-tight">
              Describe your project. Match real community inventory automatically.
            </h2>

            <p className="text-sm text-primary-soft/90 max-w-xl leading-relaxed">
              Our AI Rig Planner scans live MongoDB listings—never fabricating unavailable items—and organizes a ready-to-rent kit with itemized daily totals.
            </p>

            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                to="/ai-planner"
                className="px-3.5 py-1.5 rounded-lg bg-surface-bright/10 hover:bg-surface-bright/20 border border-surface-bright/15 text-xs font-medium text-on-primary transition-colors"
              >
                Indie dusk shoot
              </Link>
              <Link
                to="/ai-planner"
                className="px-3.5 py-1.5 rounded-lg bg-surface-bright/10 hover:bg-surface-bright/20 border border-surface-bright/15 text-xs font-medium text-on-primary transition-colors"
              >
                Cedar garden planter
              </Link>
              <Link
                to="/ai-planner"
                className="px-3.5 py-1.5 rounded-lg bg-surface-bright/10 hover:bg-surface-bright/20 border border-surface-bright/15 text-xs font-medium text-on-primary transition-colors"
              >
                Alpine camping kit
              </Link>
            </div>
          </div>

          <div className="lg:col-span-4 flex lg:justify-end">
            <Link
              to="/ai-planner"
              className="px-7 py-4 rounded-xl bg-secondary-container hover:bg-warning-container text-on-surface font-extrabold text-sm shadow-sm transition-colors inline-flex items-center gap-2"
            >
              <span>Launch AI Planner</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 7. REAL DATABASE COMMUNITY STATISTICS */}
      <section ref={statsSectionRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="bg-surface-bright rounded-2xl border border-outline-variant p-6 sm:p-8 shadow-2xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-primary-container uppercase tracking-wider">Live Platform Telemetry</span>
              <h2 className="text-xl sm:text-2xl font-bold text-on-surface">Community Sharing Snapshot</h2>
            </div>
            <span className="text-[11px] text-on-surface-variant">Calculated directly from MongoDB records</span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-background border border-outline-variant">
              <span className="text-xs text-on-surface-variant font-semibold">Equipment Listed</span>
              <div
                ref={(el) => { statRefs.current.equipment = el; }}
                className="text-2xl sm:text-3xl font-extrabold text-primary mt-1 tabular-nums"
              >
                {stats.totalEquipment || 0}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-background border border-outline-variant">
              <span className="text-xs text-on-surface-variant font-semibold">Community Members</span>
              <div
                ref={(el) => { statRefs.current.users = el; }}
                className="text-2xl sm:text-3xl font-extrabold text-primary mt-1 tabular-nums"
              >
                {stats.totalUsers || 0}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-background border border-outline-variant">
              <span className="text-xs text-on-surface-variant font-semibold">Total Bookings</span>
              <div
                ref={(el) => { statRefs.current.bookings = el; }}
                className="text-2xl sm:text-3xl font-extrabold text-primary mt-1 tabular-nums"
              >
                {stats.totalBookings || 0}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-primary-soft/70 border border-primary-container/30">
              <span className="text-xs text-primary font-semibold">Est. Community Savings</span>
              <div
                ref={(el) => { statRefs.current.savings = el; }}
                className="text-2xl sm:text-3xl font-extrabold text-primary-container mt-1 tabular-nums"
              >
                {formatCurrency(stats.totalCommunitySavings || 0, 0)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. FINAL CTA */}
      <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="bg-primary-soft rounded-2xl border border-outline-variant p-8 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-primary">Ready to borrow or share locally?</h2>
            <p className="text-sm text-on-surface-variant">
              Browse verified neighborhood gear by distance or publish your own equipment in under two minutes.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 flex-shrink-0">
            <Link
              to="/explore"
              className="px-6 py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs sm:text-sm font-bold transition-colors"
            >
              Browse Marketplace
            </Link>
            <button
              type="button"
              onClick={onOpenListItemModal}
              className="px-6 py-3.5 rounded-xl bg-surface-bright border border-outline-variant hover:border-primary text-on-surface text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              List Your Gear
            </button>
          </div>
        </div>
      </section>

    </div>
  );
}
