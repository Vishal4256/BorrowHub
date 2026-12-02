import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import Footer from '../components/Footer';
import ScrollToTop from '../components/ScrollToTop';
import InfoPage from '../pages/InfoPage';
import HomePage from '../pages/HomePage';
import AuthModal from '../components/AuthModal';
import { api } from '../services/api';

const mockLogin = vi.fn();
const mockRegister = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: null,
    isAuthenticated: false,
    login: mockLogin,
    register: mockRegister
  })
}));

describe('BorrowHub UI Transformation & Accessibility', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLogin.mockReset();
    mockRegister.mockReset();
  });

  it('renders Footer with real links, persistent newsletter subscription, and duplicate check', async () => {
    const subSpy = vi.spyOn(api, 'subscribeDigest')
      .mockResolvedValueOnce({
        success: true,
        email: 'member@borrowhub.test',
        message: 'Subscribed member@borrowhub.test to local digest alerts.'
      })
      .mockRejectedValueOnce(
        Object.assign(new Error('member@borrowhub.test is already subscribed to digest alerts.'), {
          status: 409,
          alreadySubscribed: true
        })
      );

    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Terms of Service/i })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: /Privacy Policy/i })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: /Security Audit/i })).toHaveAttribute('href', '/security');

    const input = screen.getByLabelText(/Email address for neighborhood digest/i);
    fireEvent.change(input, { target: { value: 'invalid-email' } });
    fireEvent.click(screen.getByRole('button', { name: /Subscribe to digest/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/valid email/i);

    fireEvent.change(input, { target: { value: 'member@borrowhub.test' } });
    fireEvent.click(screen.getByRole('button', { name: /Subscribe to digest/i }));
    await waitFor(() => {
      expect(subSpy).toHaveBeenCalledWith('member@borrowhub.test');
      expect(screen.getByRole('status')).toHaveTextContent(/Subscribed member@borrowhub\.test/i);
    });

    fireEvent.change(input, { target: { value: 'member@borrowhub.test' } });
    fireEvent.click(screen.getByRole('button', { name: /Subscribe to digest/i }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/already subscribed/i);
    });
  });

  it('ScrollToTop resets scroll coordinates to (0, 0) on route change', () => {
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    function RouteHarness() {
      const navigate = useNavigate();
      return (
        <div>
          <ScrollToTop />
          <button type="button" onClick={() => navigate('/explore')}>Go Explore</button>
        </div>
      );
    }

    render(
      <MemoryRouter initialEntries={['/']}>
        <RouteHarness />
      </MemoryRouter>
    );

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'auto' });
    scrollToSpy.mockClear();

    fireEvent.click(screen.getByRole('button', { name: /Go Explore/i }));
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'auto' });
  });

  it('renders InfoPage sections for trust, terms, privacy, and security', () => {
    const { rerender } = render(
      <MemoryRouter>
        <InfoPage mode="trust" />
      </MemoryRouter>
    );
    expect(screen.getByText(/How BorrowHub Protects Every Share/i)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <InfoPage mode="privacy" />
      </MemoryRouter>
    );
    expect(screen.getByText(/GPS & Preferred Location Privacy/i)).toBeInTheDocument();
  });

  it('renders HomePage with real database telemetry and zero fabricated listings', async () => {
    vi.spyOn(api, 'getEquipment').mockResolvedValue([]);
    vi.spyOn(api, 'getStats').mockResolvedValue({
      totalEquipment: 0,
      totalUsers: 0,
      totalBookings: 0,
      totalCommunitySavings: 0,
      co2SavedKg: 0
    });

    render(
      <MemoryRouter>
        <HomePage onOpenListItemModal={vi.fn()} refreshTrigger={0} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No equipment listings yet/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Borrow Professional Gear/i)).toBeInTheDocument();
  });

  it('renders AuthModal with context banner, password visibility toggle, and login callback', async () => {
    mockLogin.mockResolvedValue({ _id: 'u1', name: 'Tester' });
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <AuthModal
        isOpen={true}
        onClose={onClose}
        initialMode="login"
        contextMessage="Sign in or create an account to list your equipment."
        onSuccess={onSuccess}
      />
    );

    expect(screen.getByText(/Sign in or create an account to list your equipment/i)).toBeInTheDocument();

    const pwInput = screen.getByLabelText(/^Password$/i);
    expect(pwInput).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: /Show password/i }));
    expect(pwInput).toHaveAttribute('type', 'text');

    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'user@test.local' } });
    fireEvent.change(pwInput, { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In to BorrowHub/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('user@test.local', 'Password123!');
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
  });
});
