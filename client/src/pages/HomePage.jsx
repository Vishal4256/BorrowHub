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
  const [budgetCap, setBudgetCap] = useState(2500);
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
          y: -18,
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
          animateNumberCount(statRefs.current.co2, stats.co2SavedKg || 0);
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
  const budgetPct = Math.round(((budgetCap - 200) / (10000 - 200)) * 100);

  return (
    <div ref={pageRef} className="flex flex-col pb-20 bg-background">

      {/* 1. HERO SECTION — Editorial Typography + Luminous Lime/Lavender Aura */}
      <section className="hero-section hero-aura-mesh relative border-b border-outline-variant/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 md:pt-16 md:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">

            {/* Hero Left Column */}
            <div className="lg:col-span-6 flex flex-col gap-6">
              <div className="hero-stagger inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-bright/90 border border-outline-variant shadow-2xs w-fit">
                <span className="w-2 h-2 rounded-full bg-tertiary-container border border-tertiary/40" />
                <span className="text-xs font-semibold text-on-surface">Neighborhood &amp; Campus Equipment Sharing</span>
              </div>

              <h1 className="hero-stagger font-editorial text-4xl sm:text-5xl lg:text-[62px] font-semibold text-on-surface leading-[1.04]">
                Good gear.{' '}
                <span className="block text-on-surface/90">Completely hassle-free.</span>
              </h1>

              <p className="hero-stagger text-base sm:text-lg text-on-surface-variant max-w-lg leading-relaxed">
                Borrow pro cameras, workshop tools, audio rigs, and outdoor gear from email-verified neighbors — with transparent daily pricing and protected booking dates.
              </p>

              {/* Pill CTAs matching minimalist reference */}
              <div className="hero-stagger flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/explore"
                  className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full bg-primary hover:bg-[#272B30] text-on-primary font-bold text-sm shadow-sm transition-colors min-h-[46px]"
                >
                  <span>Explore Equipment</span>
                  <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                </Link>

                <button
                  type="button"
                  onClick={onOpenListItemModal}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-surface-bright/95 border border-on-surface/20 hover:border-on-surface text-on-surface font-bold text-sm shadow-2xs transition-colors min-h-[46px] cursor-pointer"
                >
                  <span>Lend an Item</span>
                  <span className="material-symbols-outlined text-[18px]">add_circle</span>
                </button>

                <Link
                  to="/ai-planner"
                  className="inline-flex items-center gap-1.5 px-5 py-3.5 rounded-full bg-secondary-container/60 hover:bg-secondary-container text-on-secondary-container text-xs sm:text-sm font-bold transition-colors min-h-[46px]"
                >
                  <span className="material-symbols-outlined text-[17px]" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                  <span>AI Planner</span>
                </Link>
              </div>

              {/* Clean Checkmark Strip */}
              <div className="hero-stagger pt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-on-surface font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-success">check_circle</span>
                  Email-Verified Members
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-success">check_circle</span>
                  Overlap-Protected Dates
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-success">check_circle</span>
                  GPS Radius Discovery
                </span>
              </div>
            </div>

            {/* Hero Right Column: Interactive Rate Card over Gradient Aura */}
            <div className="lg:col-span-6 hero-showcase hero-parallax flex flex-col items-center lg:items-end">
              <div className="w-full max-w-[440px] space-y-3">
                <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-on-surface">
                  <span className="material-symbols-outlined text-[15px]">verified_user</span>
                  <span>Explore Verified Gear Under Your Budget</span>
                </div>

                <div className="bg-surface-bright rounded-[28px] border border-white p-6 sm:p-7 shadow-[0_24px_60px_rgba(17,19,21,0.12)] space-y-5">
                  <div className="text-center space-y-1.5">
                    <span className="text-xs font-medium text-on-surface-variant">Select Max Daily Rental Rate</span>
                    <div className="font-editorial text-3xl sm:text-4xl font-semibold text-on-surface tabular-nums">
                      Up to {formatCurrency(budgetCap, 0)}
                      <span className="text-sm font-sans font-medium text-on-surface-variant"> / day</span>
                    </div>
                  </div>

                  {/* Interactive Gradient Track Slider matching screenshot */}
                  <div className="space-y-2.5 pt-2">
                    <div className="relative h-5 flex items-center">
                      <div className="w-full h-2 rounded-full slider-rainbow overflow-hidden relative">
                        <div
                          className="absolute inset-y-0 right-0 bg-surface-container-highest/95"
                          style={{ width: `${Math.max(0, 100 - budgetPct)}%` }}
                        />
                      </div>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute w-5 h-5 rounded-full bg-surface-bright border-2 border-primary shadow-md -translate-x-1/2"
                        style={{ left: `${budgetPct}%` }}
                      />
                      <input
                        type="range"
                        min={200}
                        max={10000}
                        step={100}
                        value={budgetCap}
                        onChange={(e) => setBudgetCap(Number(e.target.value))}
                        aria-label="Maximum daily rental budget"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-medium text-on-surface-variant tabular-nums">
                      <span>{formatCurrency(200, 0)}</span>
                      <span>{formatCurrency(10000, 0)}</span>
                    </div>
                  </div>

                  {/* Live Featured Listing Preview from MongoDB */}
                  {featuredPrimary ? (
                    <Link
                      to={`/equipment/${featuredPrimary._id || featuredPrimary.id}`}
                      className="flex items-center gap-3 p-3 rounded-2xl bg-surface-container-low border border-outline-variant hover:border-primary/40 transition-colors group"
                    >
                      <img
                        src={
                          resolveImageUrl(featuredPrimary.images?.[0]) ||
                          'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=400&q=80'
                        }
                        alt={featuredPrimary.title}
                        className="w-14 h-14 rounded-xl object-cover flex-shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-primary-container block truncate">
                          {featuredPrimary.category}
                        </span>
                        <p className="text-xs font-bold text-on-surface truncate group-hover:text-primary-container">
                          {featuredPrimary.title}
                        </p>
                        <span className="text-[11px] text-on-surface-variant truncate block">
                          {featuredPrimary.location || 'Local community pickup'}
                        </span>
                      </div>
                      <span className="text-sm font-extrabold text-on-surface tabular-nums flex-shrink-0">
                        {formatCurrency(featuredPrimary.pricePerDay, 0)}
                      </span>
                    </Link>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-surface-container-low border border-dashed border-outline-variant text-center">
                      <p className="text-xs font-semibold text-on-surface">Live MongoDB Catalog</p>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        Sign in to browse or publish community gear.
                      </p>
                    </div>
                  )}

                  <Link
                    to={`/explore?maxPrice=${budgetCap}`}
                    className="w-full py-3.5 px-6 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    <span>Start Exploring</span>
                    <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
                  </Link>
                </div>

                {/* Live Micro Telemetry Footer Under Card */}
                <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] font-medium text-on-surface pt-1">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span className="material-symbols-outlined text-[14px]">inventory_2</span>
                    {stats.totalEquipment || 0} Equipment Listed
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span className="material-symbols-outlined text-[14px]">group</span>
                    {stats.totalUsers || 0} Community Members
                  </span>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      <div className="flex flex-col gap-20 sm:gap-24 pt-16 sm:pt-20">

        {/* 2. COMMUNITY SHARING TILL TODAY — Stepped Milestone Bars (Real DB Telemetry) */}
        <section ref={statsSectionRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8">
            <div className="space-y-2 max-w-md">
              <span className="text-xs font-bold uppercase tracking-wider text-primary-container">Live Database Telemetry</span>
              <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-on-surface leading-tight">
                Community Sharing Till Today —
              </h2>
              <p className="text-xs sm:text-sm text-on-surface-variant">
                Estimated retail replacement savings calculated strictly from completed MongoDB bookings.
              </p>
            </div>

            <div className="font-editorial text-5xl sm:text-6xl font-semibold text-on-surface tabular-nums">
              <span ref={(el) => { statRefs.current.savings = el; }}>
                {formatCurrency(stats.totalCommunitySavings || 0, 0)}
              </span>
            </div>
          </div>

          {/* 4 Stepped Ascending Color Blocks matching screenshot */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-outline-variant items-end min-h-[260px]">
            <div className="border-r border-outline-variant flex flex-col justify-between h-full pt-4 pr-2 sm:pr-3">
              <span className="text-xs font-semibold text-on-surface-variant">Equipment Listed</span>
              <div className="mt-16 bg-surface-container-low rounded-t-2xl p-5 sm:p-6 min-h-[110px] flex flex-col justify-end border border-b-0 border-outline-variant">
                <div
                  ref={(el) => { statRefs.current.equipment = el; }}
                  className="text-2xl sm:text-3xl font-extrabold text-on-surface tabular-nums"
                >
                  {stats.totalEquipment || 0}
                </div>
                <span className="text-[11px] text-on-surface-variant mt-1">Active DB listings</span>
              </div>
            </div>

            <div className="lg:border-r border-outline-variant flex flex-col justify-between h-full pt-4 px-2 sm:px-3">
              <span className="text-xs font-semibold text-on-surface-variant">Community Members</span>
              <div className="mt-10 bg-secondary-container/45 rounded-t-2xl p-5 sm:p-6 min-h-[145px] flex flex-col justify-end">
                <div
                  ref={(el) => { statRefs.current.users = el; }}
                  className="text-2xl sm:text-3xl font-extrabold text-on-surface tabular-nums"
                >
                  {stats.totalUsers || 0}
                </div>
                <span className="text-[11px] text-on-secondary-container/80 mt-1">Registered neighbors</span>
              </div>
            </div>

            <div className="border-r border-outline-variant flex flex-col justify-between h-full pt-4 pr-2 sm:px-3">
              <span className="text-xs font-semibold text-on-surface-variant">Total Bookings</span>
              <div className="mt-6 bg-secondary-container rounded-t-2xl p-5 sm:p-6 min-h-[180px] flex flex-col justify-end">
                <div
                  ref={(el) => { statRefs.current.bookings = el; }}
                  className="text-2xl sm:text-3xl font-extrabold text-on-secondary-container tabular-nums"
                >
                  {stats.totalBookings || 0}
                </div>
                <span className="text-[11px] text-on-secondary-container/80 mt-1">PIN-protected loans</span>
              </div>
            </div>

            <div className="flex flex-col justify-between h-full pt-4 pl-2 sm:pl-3">
              <span className="text-xs font-semibold text-on-surface-variant">CO₂ Avoided (kg)</span>
              <div className="mt-2 bg-tertiary-container rounded-t-2xl p-5 sm:p-6 min-h-[215px] flex flex-col justify-end">
                <div
                  ref={(el) => { statRefs.current.co2 = el; }}
                  className="text-2xl sm:text-3xl font-extrabold text-on-tertiary-container tabular-nums"
                >
                  {stats.co2SavedKg || 0}
                </div>
                <span className="text-[11px] text-on-tertiary-container/80 mt-1">Reuse sustainability</span>
              </div>
            </div>
          </div>
        </section>

        {/* 3. QUICK SEARCH, CATEGORIES & FEATURED EQUIPMENT */}
        <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-8">
          <form onSubmit={handleSearchSubmit} className="bg-surface-container-low rounded-3xl p-4 sm:p-5 border border-outline-variant">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-center">
              <div className="md:col-span-5 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-surface-bright border border-outline-variant focus-within:border-primary">
                <span className="material-symbols-outlined text-on-surface-variant">search</span>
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

              <div className="md:col-span-4 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-surface-bright border border-outline-variant focus-within:border-primary">
                <span className="material-symbols-outlined text-on-surface-variant">location_on</span>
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
                  className="w-full py-3.5 px-6 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer min-h-[48px]"
                >
                  <span className="material-symbols-outlined text-[18px]">near_me</span>
                  <span>Find Near Me</span>
                </button>
              </div>
            </div>
          </form>

          {/* Category Pills & Grid Header */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-primary-container uppercase tracking-wider">Live Marketplace</span>
                <h2 className="font-editorial text-2xl sm:text-4xl font-semibold text-on-surface mt-0.5">Featured Equipment</h2>
              </div>
              <Link to="/explore" className="text-xs font-bold text-on-surface hover:text-primary-container inline-flex items-center gap-1 w-fit">
                <span>View All ({equipment.length})</span>
                <span className="material-symbols-outlined text-sm">arrow_forward</span>
              </Link>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
              {categoriesList.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`whitespace-nowrap px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer min-h-[38px] ${
                    selectedCategory === cat.id
                      ? 'bg-primary text-on-primary shadow-2xs'
                      : 'bg-surface-bright text-on-surface-variant border border-outline-variant hover:border-primary/40 hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">{cat.icon}</span>
                  <span>{cat.name}</span>
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="bg-surface-container-low rounded-3xl h-72 animate-pulse border border-outline-variant" />
              ))}
            </div>
          ) : filteredEquipment.length === 0 ? (
            <div className="bg-surface-container-low rounded-3xl border border-dashed border-outline-variant p-12 text-center flex flex-col items-center gap-3">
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
                className="mt-2 px-6 py-2.5 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors cursor-pointer"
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

        {/* 4. WHY SHOULD YOU USE BORROWHUB? — Zigzag Aura Feature Cards */}
        <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-14">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">Built for Neighborhood Trust</span>
            <h2 className="font-editorial text-3xl sm:text-5xl font-semibold text-on-surface leading-tight">
              Why Should You Use BorrowHub?
            </h2>
          </div>

          {/* Feature Row 1: Borrowers */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6">
              <div className="feature-aura-lavender-lime rounded-[32px] p-6 sm:p-8 relative overflow-hidden">
                <div className="relative rounded-2xl overflow-hidden shadow-lg aspect-[4/3]">
                  <img
                    src="https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80"
                    alt="Camera gear ready for community rental"
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </div>
                {/* Floating Glass Cards matching screenshot */}
                <div className="mt-4 sm:mt-0 sm:absolute sm:top-6 sm:left-6 bg-surface-bright/95 backdrop-blur-md rounded-2xl px-4 py-3 shadow-lg border border-white flex items-center gap-3 max-w-xs">
                  <span className="w-8 h-8 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-[16px]">near_me</span>
                  </span>
                  <div className="text-xs">
                    <p className="font-bold text-on-surface">GPS Radius Discovery</p>
                    <p className="text-on-surface-variant text-[11px]">Filter 5 km to 100 km locally</p>
                  </div>
                </div>
                <div className="mt-3 sm:mt-0 sm:absolute sm:bottom-6 sm:right-6 bg-surface-bright/95 backdrop-blur-md rounded-2xl px-4 py-3 shadow-lg border border-white flex items-center gap-3">
                  <span className="w-8 h-8 rounded-xl bg-tertiary-container text-on-tertiary-container flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-[16px]">lock</span>
                  </span>
                  <div className="text-xs">
                    <p className="font-bold text-on-surface">Approval-Gated PIN</p>
                    <p className="text-on-surface-variant text-[11px]">Protected date locks</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-4 lg:pl-4">
              <span className="text-xs font-bold uppercase tracking-wider text-primary-container">For Borrowers</span>
              <h3 className="font-editorial text-2xl sm:text-4xl font-semibold text-on-surface leading-tight">
                Refreshingly Fast Local Gear Access
              </h3>
              <p className="text-sm text-on-surface-variant leading-relaxed">
                Rent specialized gear only for the days you need it. Compare transparent daily pricing, refundable deposits, and exact distance in kilometres before submitting a request.
              </p>
              <div className="pt-2">
                <Link
                  to="/explore"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors"
                >
                  <span>Browse Marketplace</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Feature Row 2: Lenders */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 order-2 lg:order-1 space-y-4 lg:pr-4">
              <span className="text-xs font-bold uppercase tracking-wider text-secondary">For Lenders</span>
              <h3 className="font-editorial text-2xl sm:text-4xl font-semibold text-on-surface leading-tight">
                Manage Idle Tools &amp; Earnings with Confidence
              </h3>
              <p className="text-sm text-on-surface-variant leading-relaxed">
                Choose Instant Book or manual request approval per listing, use smart rate estimation, and protect active rentals with transactional conflict locking and handover checklists.
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                <Link
                  to="/lender-dashboard"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors"
                >
                  <span>Open Lender Hub</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </Link>
                <Link
                  to="/trust-safety"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-outline-variant hover:border-primary text-on-surface text-xs font-bold transition-colors"
                >
                  Read Trust &amp; Safety
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6 order-1 lg:order-2">
              <div className="feature-aura-lime-aqua rounded-[32px] p-6 sm:p-8 relative overflow-hidden">
                <div className="relative rounded-2xl overflow-hidden shadow-lg aspect-[4/3]">
                  <img
                    src="https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=900&q=80"
                    alt="Workshop equipment organized for community sharing"
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="mt-4 sm:mt-0 sm:absolute sm:bottom-6 sm:left-6 bg-surface-bright/95 backdrop-blur-md rounded-2xl px-4 py-3 shadow-lg border border-white flex items-center gap-3">
                  <span className="w-8 h-8 rounded-xl bg-primary text-tertiary-container flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-[17px]">verified_user</span>
                  </span>
                  <div className="text-xs">
                    <p className="font-bold text-on-surface">Email Verification Enforced</p>
                    <p className="text-on-surface-variant text-[11px]">Active loans locked against deletion</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. HOW IT WORKS? — Signature Teal, Lavender & Lime 3-Card Trio */}
        <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-10">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <h2 className="font-editorial text-3xl sm:text-5xl font-semibold text-on-surface">How It Works?</h2>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              Three transparent stages from email verification and nearby search to PIN handover and return.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-[28px] bg-[#2EA7C2] text-white p-7 sm:p-8 flex flex-col justify-between min-h-[250px] shadow-sm">
              <div className="w-11 h-11 rounded-2xl bg-white text-[#2EA7C2] flex items-center justify-center shadow-xs">
                <span className="material-symbols-outlined text-[22px]">mark_email_read</span>
              </div>
              <div className="space-y-2 pt-8">
                <span className="text-[10px] font-bold uppercase tracking-widest opacity-85">Step 1</span>
                <h3 className="font-editorial text-2xl font-semibold">Verify &amp; Discover Gear</h3>
                <p className="text-xs opacity-90 leading-relaxed">
                  Verify your email to unlock full marketplace search and filter equipment from 5 km to 100 km locally.
                </p>
              </div>
            </div>

            <div className="rounded-[28px] bg-[#D9C3FF] text-[#111315] p-7 sm:p-8 flex flex-col justify-between min-h-[250px] shadow-sm">
              <div className="w-11 h-11 rounded-2xl bg-white text-[#6D3BE8] flex items-center justify-center shadow-xs">
                <span className="material-symbols-outlined text-[22px]">event_available</span>
              </div>
              <div className="space-y-2 pt-8">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#4A25A6]">Step 2</span>
                <h3 className="font-editorial text-2xl font-semibold">Reserve &amp; Unlock PIN</h3>
                <p className="text-xs text-[#2B1D52] leading-relaxed">
                  Request conflict-free dates, track lender approval, and reveal your dynamic 4-digit handover PIN.
                </p>
              </div>
            </div>

            <div className="rounded-[28px] bg-[#BCEF54] text-[#111315] p-7 sm:p-8 flex flex-col justify-between min-h-[250px] shadow-sm">
              <div className="w-11 h-11 rounded-2xl bg-white text-[#3F6D00] flex items-center justify-center shadow-xs">
                <span className="material-symbols-outlined text-[22px]">task_alt</span>
              </div>
              <div className="space-y-2 pt-8">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#2D4F00]">Step 3</span>
                <h3 className="font-editorial text-2xl font-semibold">Pick Up, Return &amp; Review</h3>
                <p className="text-xs text-[#1E3300] leading-relaxed">
                  Confirm pickup, complete the 3-point return condition checklist, and publish a verified review.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. AI GEAR PLANNER HIGH-CONTRAST SHOWCASE */}
        <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
          <div className="rounded-[32px] bg-primary text-on-primary p-8 md:p-12 shadow-lg relative overflow-hidden grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-8 space-y-4 relative z-10">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-tertiary-container text-xs font-bold w-fit">
                <span className="material-symbols-outlined text-[15px]" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                <span>AI Gear Planner</span>
              </div>

              <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-on-primary leading-tight">
                Describe your project. Match real community inventory automatically.
              </h2>

              <p className="text-sm text-white/75 max-w-xl leading-relaxed">
                Our AI Rig Planner scans live MongoDB listings—never fabricating unavailable items—and organizes a ready-to-rent kit with itemized daily totals.
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                {['Indie dusk shoot', 'Cedar garden planter', 'Alpine camping kit'].map((prompt) => (
                  <Link
                    key={prompt}
                    to="/ai-planner"
                    className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-medium text-on-primary transition-colors"
                  >
                    {prompt}
                  </Link>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 flex lg:justify-end relative z-10">
              <Link
                to="/ai-planner"
                className="px-7 py-4 rounded-full bg-tertiary-container hover:bg-[#cff57a] text-on-tertiary-container font-extrabold text-sm shadow-sm transition-colors inline-flex items-center gap-2"
              >
                <span>Launch AI Planner</span>
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 7. FINAL MINIMALIST CTA */}
        <section className="home-reveal max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
          <div className="bg-surface-container-low rounded-[32px] border border-outline-variant p-8 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-editorial text-2xl sm:text-4xl font-semibold text-on-surface">
                Ready to borrow or share locally?
              </h2>
              <p className="text-sm text-on-surface-variant">
                Browse verified neighborhood gear by distance or publish your own equipment after verifying your email.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 flex-shrink-0">
              <Link
                to="/explore"
                className="px-6 py-3.5 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs sm:text-sm font-bold transition-colors"
              >
                Browse Marketplace
              </Link>
              <button
                type="button"
                onClick={onOpenListItemModal}
                className="px-6 py-3.5 rounded-full bg-surface-bright border border-on-surface/20 hover:border-on-surface text-on-surface text-xs sm:text-sm font-bold transition-colors cursor-pointer"
              >
                List Your Gear
              </button>
            </div>
          </div>
        </section>

      </div>
    </div>
  );
}
