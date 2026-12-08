import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReviewForm from '../components/ReviewForm';
import { api } from '../services/api';

let mockUser;

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser })
}));

describe('ReviewForm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUser = {
      _id: 'borrower-1',
      role: 'borrower',
      isEmailVerified: true
    };
  });

  it('loads prior booking reviews and submits a separate lender review', async () => {
    vi.spyOn(api, 'getBookingReviews').mockResolvedValue({
      reviews: [
        {
          _id: 'review-equipment',
          reviewer: { _id: 'borrower-1' },
          reviewType: 'equipment',
          rating: 4,
          comment: 'Equipment was in good condition.'
        }
      ]
    });
    const createSpy = vi.spyOn(api, 'createReview').mockResolvedValue({ success: true });
    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <ReviewForm
        bookingId="booking-1"
        onSaved={onSaved}
        onClose={onClose}
      />
    );

    expect(await screen.findByRole('button', { name: 'Save Changes' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Review'), { target: { value: 'lender' } });
    fireEvent.click(screen.getByRole('radio', { name: '5 stars' }));
    fireEvent.change(screen.getByPlaceholderText('Share your experience with this rental...'), {
      target: { value: 'The lender was helpful and responsive.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Review' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        bookingId: 'booking-1',
        reviewType: 'lender',
        rating: 5,
        comment: 'The lender was helpful and responsive.'
      });
      expect(onSaved).toHaveBeenCalledOnce();
      expect(onClose).toHaveBeenCalledOnce();
    });
  });

  it('requires email verification before showing the review form', () => {
    mockUser.isEmailVerified = false;
    render(<ReviewForm onOpenVerifyModal={vi.fn()} />);

    expect(screen.getByText(/Email verification is required/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify account' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit Review' })).not.toBeInTheDocument();
  });
});
