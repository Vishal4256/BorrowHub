import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import EquipmentCard from '../components/EquipmentCard';

export default function WishlistPage({ onOpenAuthModal }) {
  const { user, loading: authLoading } = useAuth();
  const { items, count, pagination, loading, error, loadWishlist } = useWishlist();

  const changePage = async (page) => {
    try {
      await loadWishlist(page);
    } catch {
      // The context keeps the error visible for the retry state.
    }
  };

  if (authLoading || loading) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-12 w-full">
        <div className="h-8 w-48 rounded bg-[#e6f1e7] animate-pulse mb-6" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((key) => (
            <div key={key} className="h-72 rounded-2xl bg-[#e6f1e7] animate-pulse" />
          ))}
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <span className="material-symbols-outlined text-5xl text-[#ba1a1a]">favorite</span>
        <h1 className="text-xl font-bold font-display text-[#00261d]">Sign in to view your wishlist</h1>
        <p className="text-xs text-[#717975]">Save equipment to keep a personal list across visits and devices.</p>
        <button
          type="button"
          onClick={() => onOpenAuthModal?.('login')}
          className="px-6 py-2.5 rounded-full bg-[#006c48] text-white text-xs font-bold hover:bg-[#123c32]"
        >
          Sign In
        </button>
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 md:px-8 py-8 w-full flex flex-col gap-6">
      <header className="bg-white rounded-3xl p-6 border border-[#dbe5dc] shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#006c48]">Your saved equipment</p>
          <h1 className="text-2xl font-display font-bold text-[#00261d] mt-1">Wishlist</h1>
          <p className="text-sm text-[#717975] mt-1">{count} {count === 1 ? 'item' : 'items'} saved</p>
        </div>
        <Link
          to="/explore"
          className="w-fit px-4 py-2.5 rounded-full bg-[#006c48] hover:bg-[#123c32] text-white text-xs font-bold"
        >
          Explore equipment
        </Link>
      </header>

      {error && (
        <section className="rounded-2xl border border-[#ba1a1a]/30 bg-[#ffdad6]/50 p-4 text-sm text-[#93000a]">
          <p role="alert">{error}</p>
          <button
            type="button"
            onClick={() => changePage(pagination.page)}
            className="mt-2 font-bold underline"
          >
            Try again
          </button>
        </section>
      )}

      {!error && items.length === 0 ? (
        <section className="bg-white rounded-3xl border border-dashed border-[#c0c8c4] p-12 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-4xl text-[#717975]">favorite</span>
          <h2 className="text-base font-bold text-[#151e18]">Your wishlist is empty</h2>
          <p className="text-xs text-[#717975] max-w-sm">Tap the heart on equipment you want to save for later.</p>
          <Link to="/explore" className="mt-2 px-5 py-2.5 rounded-full bg-[#123c32] text-white text-xs font-bold">
            Browse equipment
          </Link>
        </section>
      ) : (
        <>
          <section aria-label="Saved equipment" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {items.map((entry) => (
              <div key={entry._id} className="flex flex-col gap-2">
                <EquipmentCard item={entry.equipment} onOpenAuthModal={onOpenAuthModal} />
                {entry.equipment?.isAvailable === false && (
                  <p className="px-2 text-xs text-[#93000a]">This listing is currently unavailable. It remains saved in your wishlist.</p>
                )}
              </div>
            ))}
          </section>

          {pagination.totalPages > 1 && (
            <nav aria-label="Wishlist pages" className="flex items-center justify-center gap-3">
              <button
                type="button"
                disabled={!pagination.hasPrevPage || loading}
                onClick={() => changePage(pagination.page - 1)}
                className="px-4 py-2 rounded-full border border-[#c0c8c4] text-xs font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-xs text-[#414845]">Page {pagination.page} of {pagination.totalPages}</span>
              <button
                type="button"
                disabled={!pagination.hasNextPage || loading}
                onClick={() => changePage(pagination.page + 1)}
                className="px-4 py-2 rounded-full border border-[#c0c8c4] text-xs font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
