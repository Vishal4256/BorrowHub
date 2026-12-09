import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { api } from '../services/api';

const WishlistContext = createContext(null);
const PAGE_SIZE = 12;

export function WishlistProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const isVerifiedUser = user?.isEmailVerified === true;
  const userId = isVerifiedUser && user?._id ? user._id : '';
  const [savedIds, setSavedIds] = useState(() => new Set());
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: PAGE_SIZE,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyIds, setBusyIds] = useState(() => new Set());

  const loadWishlist = useCallback(async (page = 1) => {
    if (!userId) {
      setSavedIds(new Set());
      setItems([]);
      setPagination((current) => ({ ...current, total: 0, page: 1, totalPages: 1 }));
      setLoading(false);
      setError('');
      return null;
    }

    setLoading(true);
    setError('');
    try {
      const data = await api.getWishlist({ page, limit: PAGE_SIZE });
      setSavedIds(new Set(data.savedIds || []));
      setItems(data.items || []);
      setPagination(data.pagination);
      return data;
    } catch (err) {
      setError(err.message || 'Failed to load your wishlist.');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setSavedIds(new Set());
      setItems([]);
      setPagination((current) => ({ ...current, total: 0, page: 1, totalPages: 1 }));
      setLoading(false);
      setError('');
      return;
    }
    loadWishlist(1).catch(() => {});
  }, [authLoading, loadWishlist, userId]);

  const toggleWishlist = useCallback(async (equipmentId, onAuthenticationRequired) => {
    const id = String(equipmentId || '');
    if (!userId) {
      onAuthenticationRequired?.();
      return false;
    }
    if (!id) {
      throw new Error('Equipment ID is required to update your wishlist.');
    }
    if (busyIds.has(id)) return false;

    setBusyIds((current) => new Set(current).add(id));
    setError('');
    try {
      if (savedIds.has(id)) {
        await api.removeFromWishlist(id);
        setSavedIds((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
        setItems((current) => current.filter((entry) => String(entry.equipment?._id) !== id));
        setPagination((current) => {
          const total = Math.max(0, current.total - 1);
          return { ...current, total, totalPages: Math.ceil(total / current.limit) || 1 };
        });
      } else {
        const result = await api.addToWishlist(id);
        setSavedIds((current) => new Set(current).add(id));
        if (result.item && pagination.page === 1) {
          setItems((current) => [
            result.item,
            ...current.filter((entry) => String(entry.equipment?._id) !== id)
          ].slice(0, pagination.limit));
        }
        setPagination((current) => {
          const total = current.total + 1;
          return { ...current, total, totalPages: Math.ceil(total / current.limit) || 1 };
        });
      }
      return true;
    } catch (err) {
      setError(err.message || 'Failed to update your wishlist.');
      throw err;
    } finally {
      setBusyIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }, [busyIds, pagination.limit, pagination.page, savedIds, userId]);

  const value = useMemo(() => ({
    savedIds,
    count: savedIds.size,
    items,
    pagination,
    loading,
    error,
    busyIds,
    isSaved: (equipmentId) => savedIds.has(String(equipmentId)),
    toggleWishlist,
    loadWishlist
  }), [savedIds, items, pagination, loading, error, busyIds, toggleWishlist, loadWishlist]);

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const context = useContext(WishlistContext);
  if (!context) throw new Error('useWishlist must be used within a WishlistProvider');
  return context;
}
