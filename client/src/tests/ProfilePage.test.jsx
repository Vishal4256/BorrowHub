import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProfilePage from '../pages/ProfilePage';
import { api } from '../services/api';

let mockUser;
const mockUpdateProfile = vi.fn();
const mockLogout = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    updateProfile: mockUpdateProfile,
    logout: mockLogout
  })
}));

describe('ProfilePage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUser = {
      _id: 'borrower-1',
      name: 'Borrower User',
      email: 'borrower@example.test',
      role: 'borrower',
      avatar: '',
      phone: '',
      gender: '',
      bio: 'BorrowHub community member.',
      preferredLocation: null,
      isEmailVerified: true,
      createdAt: '2026-01-15T00:00:00.000Z',
      rating: 4.5,
      reviewsCount: 1,
      trustTier: 'Community Member'
    };
    mockUpdateProfile.mockReset().mockResolvedValue(mockUser);
    mockLogout.mockReset();
    vi.spyOn(api, 'getBookings').mockResolvedValue([]);
    vi.spyOn(api, 'getUserReviews').mockResolvedValue({ reviews: [], summary: { averageRating: 0, reviewCount: 0, distribution: {} } });
  });

  it('shows account details and saves the editable profile fields', async () => {
    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );

    expect(screen.getByDisplayValue('borrower@example.test')).toHaveAttribute('readonly');
    expect(screen.getByDisplayValue('Borrower')).toHaveAttribute('readonly');
    expect(screen.getByText('Email verified')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Updated Borrower' } });
    fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: '555-0101' } });
    fireEvent.change(screen.getByLabelText(/Gender/), { target: { value: 'Prefer not to say' } });
    fireEvent.change(screen.getByLabelText(/Biography/), { target: { value: 'Updated profile biography.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith({
        name: 'Updated Borrower',
        avatar: '',
        phone: '555-0101',
        gender: 'Prefer not to say',
        bio: 'Updated profile biography.',
        preferredLocation: null
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Your profile was updated.');
  });

  it('changes the password and signs out after success', async () => {
    vi.spyOn(api, 'changePassword').mockResolvedValue({
      success: true,
      message: 'Password changed successfully. Please log in again.'
    });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'OldPassword123!' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'NewPassword123!' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'NewPassword123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change Password' }));

    await waitFor(() => {
      expect(api.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldPassword123!',
        newPassword: 'NewPassword123!',
        confirmNewPassword: 'NewPassword123!'
      });
      expect(mockLogout).toHaveBeenCalledOnce();
    });
  });
});
