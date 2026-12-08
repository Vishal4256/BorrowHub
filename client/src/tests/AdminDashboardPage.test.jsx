import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminDashboardPage from '../pages/AdminDashboardPage';
import { api } from '../services/api';

const mocks = vi.hoisted(() => ({ user: null }));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mocks.user })
}));

describe('AdminDashboardPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.user = { _id: 'admin-1', role: 'admin' };
    vi.spyOn(api, 'getAdminOverview').mockResolvedValue({
      counts: { totalUsers: 4, totalListings: 2 },
      recentBookings: []
    });
    vi.spyOn(api, 'getAdminUsers').mockResolvedValue({
      users: [],
      pagination: { page: 1, totalPages: 1, total: 0 }
    });
    vi.spyOn(api, 'getAdminListings').mockResolvedValue({
      listings: [{
        _id: 'listing-1',
        title: 'Camera tripod',
        category: 'Photography',
        isAvailable: true,
        lender: { name: 'Lender' }
      }],
      pagination: { page: 1, totalPages: 1, total: 1 }
    });
    vi.spyOn(api, 'getAdminReviews').mockResolvedValue({
      reviews: [],
      pagination: { page: 1, totalPages: 1, total: 0 }
    });
    vi.spyOn(api, 'getAdminBookings').mockResolvedValue({
      bookings: [],
      pagination: { page: 1, totalPages: 1, total: 0 }
    });
    vi.spyOn(api, 'getAdminReports').mockResolvedValue({
      reports: [],
      pagination: { page: 1, totalPages: 1, total: 0 }
    });
    vi.spyOn(api, 'getAdminAuditLogs').mockResolvedValue({
      auditLogs: [],
      pagination: { page: 1, totalPages: 1, total: 0 }
    });
    vi.spyOn(api, 'updateAdminReport').mockResolvedValue({ success: true });
    vi.spyOn(api, 'setAdminListingAvailability').mockResolvedValue({
      listing: {
        _id: 'listing-1',
        title: 'Camera tripod',
        category: 'Photography',
        isAvailable: false
      }
    });
    vi.spyOn(api, 'moderateReview').mockResolvedValue({ success: true });
  });

  it('loads admin metrics and lets an admin change listing availability', async () => {
    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('4')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Listings' }));
    expect(await screen.findByText('Camera tripod')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark unavailable' }));

    await waitFor(() => {
      expect(api.setAdminListingAvailability).toHaveBeenCalledWith('listing-1', false);
      expect(screen.getByText('Unavailable')).toBeInTheDocument();
    });
  });

  it('does not request admin data for a non-admin user', () => {
    mocks.user = { _id: 'borrower-1', role: 'borrower' };

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(screen.getByText('Administrator access required')).toBeInTheDocument();
    expect(api.getAdminOverview).not.toHaveBeenCalled();
  });

  it('requires a reason before hiding a review and sends moderation updates', async () => {
    api.getAdminReviews.mockResolvedValueOnce({
      reviews: [{
        _id: 'review-1',
        rating: 1,
        comment: 'Review text',
        reviewer: { name: 'Borrower' },
        equipment: { title: 'Camera tripod' },
        isHidden: false
      }],
      pagination: { page: 1, totalPages: 1, total: 1 }
    });

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reviews' }));
    expect(await screen.findByText('Review text')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide review' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason for hiding'), {
      target: { value: 'Violates review policy' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Hide review' }));

    await waitFor(() => {
      expect(api.moderateReview).toHaveBeenCalledWith('review-1', true, 'Violates review policy');
      expect(screen.getByText('Hidden')).toBeInTheDocument();
    });
  });

  it('lets administrators review and update a submitted report', async () => {
    api.updateAdminReport.mockResolvedValue({
      success: true,
      report: {
        _id: 'report-1',
        targetType: 'equipment',
        targetId: 'listing-1',
        reason: 'Misleading details',
        description: 'The listing information is inaccurate.',
        status: 'in_review',
        reporter: { name: 'Borrower' },
        adminNotes: 'Checking listing evidence.'
      }
    });
    api.getAdminReports.mockResolvedValueOnce({
      reports: [{
        _id: 'report-1',
        targetType: 'equipment',
        targetId: 'listing-1',
        reason: 'Misleading details',
        description: 'The listing information is inaccurate.',
        status: 'open',
        reporter: { name: 'Borrower' },
        adminNotes: ''
      }],
      pagination: { page: 1, totalPages: 1, total: 1 }
    });

    render(
      <MemoryRouter initialEntries={['/admin?section=reports']}>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('The listing information is inaccurate.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'in_review' } });
    fireEvent.change(screen.getByLabelText('Admin notes'), { target: { value: 'Checking listing evidence.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save report' }));

    await waitFor(() => {
      expect(api.updateAdminReport).toHaveBeenCalledWith(
        'report-1',
        'in_review',
        'Checking listing evidence.'
      );
    });
  });
});
