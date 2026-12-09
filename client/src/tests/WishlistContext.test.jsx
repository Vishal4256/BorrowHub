import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../services/api';
import { WishlistProvider, useWishlist } from '../context/WishlistContext';

let mockAuthState;

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState
}));

function WishlistProbe({ equipmentId, onAuthenticationRequired }) {
  const { count, error, isSaved, loading, toggleWishlist } = useWishlist();
  return (
    <div>
      <span>{loading ? 'Loading wishlist' : `Saved count: ${count}`}</span>
      <span>{isSaved(equipmentId) ? 'Saved' : 'Not saved'}</span>
      {error && <span role="alert">{error}</span>}
      <button onClick={() => toggleWishlist(equipmentId, onAuthenticationRequired)}>Toggle saved</button>
    </div>
  );
}

describe('WishlistContext', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockAuthState = {
      user: { _id: 'borrower-1', role: 'borrower', isEmailVerified: true },
      loading: false
    };
  });

  it('loads all saved IDs in one request and synchronizes removals', async () => {
    vi.spyOn(api, 'getWishlist').mockResolvedValue({
      items: [],
      savedIds: ['equipment-1'],
      pagination: { total: 1, page: 1, limit: 12, totalPages: 1 }
    });
    const removeSpy = vi.spyOn(api, 'removeFromWishlist').mockResolvedValue({ success: true });
    const statusSpy = vi.spyOn(api, 'getWishlistStatus');

    render(
      <WishlistProvider>
        <WishlistProbe equipmentId="equipment-1" />
      </WishlistProvider>
    );

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByText('Saved count: 1')).toBeInTheDocument();
    expect(api.getWishlist).toHaveBeenCalledTimes(1);
    expect(statusSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Toggle saved' }));
    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledWith('equipment-1');
      expect(screen.getByText('Not saved')).toBeInTheDocument();
      expect(screen.getByText('Saved count: 0')).toBeInTheDocument();
    });
  });

  it('allows a verified signed-in user to save equipment', async () => {
    vi.spyOn(api, 'getWishlist').mockResolvedValue({
      items: [],
      savedIds: [],
      pagination: { total: 0, page: 1, limit: 12, totalPages: 1 }
    });
    const addSpy = vi.spyOn(api, 'addToWishlist').mockResolvedValue({
      success: true,
      item: { _id: 'wishlist-1', equipment: { _id: 'equipment-2' } }
    });

    render(
      <WishlistProvider>
        <WishlistProbe equipmentId="equipment-2" />
      </WishlistProvider>
    );

    await screen.findByText('Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle saved' }));

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith('equipment-2');
      expect(screen.getByText('Saved')).toBeInTheDocument();
      expect(screen.getByText('Saved count: 1')).toBeInTheDocument();
    });
  });

  it('requests login instead of calling the wishlist API for guests', async () => {
    mockAuthState = { user: null, loading: false };
    const onAuthenticationRequired = vi.fn();
    const getWishlistSpy = vi.spyOn(api, 'getWishlist');

    render(
      <WishlistProvider>
        <WishlistProbe equipmentId="equipment-3" onAuthenticationRequired={onAuthenticationRequired} />
      </WishlistProvider>
    );

    await screen.findByText('Saved count: 0');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle saved' }));

    expect(onAuthenticationRequired).toHaveBeenCalledOnce();
    expect(getWishlistSpy).not.toHaveBeenCalled();
  });

  it('blocks unverified users from loading or mutating wishlist state', async () => {
    mockAuthState = {
      user: { _id: 'borrower-unverified', role: 'borrower', isEmailVerified: false },
      loading: false
    };
    const onAuthenticationRequired = vi.fn();
    const getWishlistSpy = vi.spyOn(api, 'getWishlist');

    render(
      <WishlistProvider>
        <WishlistProbe equipmentId="equipment-4" onAuthenticationRequired={onAuthenticationRequired} />
      </WishlistProvider>
    );

    await screen.findByText('Saved count: 0');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle saved' }));

    expect(onAuthenticationRequired).toHaveBeenCalledOnce();
    expect(getWishlistSpy).not.toHaveBeenCalled();
  });
});
