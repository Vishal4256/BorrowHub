import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import Footer from '../components/Footer';
import ScrollToTop from '../components/ScrollToTop';
import InfoPage from '../pages/InfoPage';
import TrustSafetyTopicPage from '../pages/TrustSafetyTopicPage';
import HomePage from '../pages/HomePage';
import AuthModal from '../components/AuthModal';
import VerifyAccountModal from '../components/VerifyAccountModal';
import ResetPasswordPage from '../pages/ResetPasswordPage';
import VerifyEmailPage from '../pages/VerifyEmailPage';
import { api } from '../services/api';
import { formatCurrency } from '../utils/formatCurrency';
import { animateNumberCount } from '../utils/gsapAnimations';

const mockLogin = vi.fn();
const mockRegister = vi.fn();
const mockRefreshUser = vi.fn();
let mockUserValue = null;

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUserValue,
    isAuthenticated: Boolean(mockUserValue),
    login: mockLogin,
    register: mockRegister,
    refreshUser: mockRefreshUser
  })
}));

describe('BorrowHub UI Transformation & Accessibility', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLogin.mockReset();
    mockRegister.mockReset();
    mockRefreshUser.mockReset();
    mockUserValue = null;
  });

  it('formats currency with Indian rupee grouping', () => {
    expect(formatCurrency(123456.78)).toBe('₹1,23,456.78');
    expect(formatCurrency(1250, 0)).toBe('₹1,250');
  });

  it('uses Indian grouping for animated rupee amounts', () => {
    const element = document.createElement('span');

    animateNumberCount(element, 123456, { prefix: '₹' });

    expect(element).toHaveTextContent('₹1,23,456');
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

    expect(screen.getByRole('link', { name: /BorrowGuard™ Escrow$/i })).toHaveAttribute('href', '/trust-safety/borrowguard');
    expect(screen.getByRole('link', { name: /Account Verification/i })).toHaveAttribute('href', '/trust-safety/account-verification');
    expect(screen.getByRole('link', { name: /Smart Locker Handover/i })).toHaveAttribute('href', '/trust-safety/smart-locker');
    expect(screen.getByRole('link', { name: /Deposit & Condition Check/i })).toHaveAttribute('href', '/trust-safety/deposit-condition');
    expect(screen.getByRole('link', { name: /Community Guidelines/i })).toHaveAttribute('href', '/trust-safety/community-guidelines');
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
    expect(screen.getByText(/Good gear\./i)).toBeInTheDocument();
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

  it('supports AuthModal forgot password mode and VerifyAccountModal resend verification', async () => {
    const forgotSpy = vi.spyOn(api, 'forgotPassword').mockResolvedValue({
      success: true,
      message: 'If an account exists with this email address, a password reset link will be sent.'
    });

    const { unmount } = render(<AuthModal isOpen={true} onClose={vi.fn()} initialMode="login" onSuccess={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Forgot Password\?/i }));
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'member@test.local' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Reset Link/i }));

    await waitFor(() => {
      expect(forgotSpy).toHaveBeenCalledWith('member@test.local');
      expect(screen.getByRole('status')).toHaveTextContent(/password reset link will be sent/i);
    });

    unmount();
    const resendSpy = vi.spyOn(api, 'resendVerification').mockResolvedValue({ success: true });
    const onOpenLogin = vi.fn();

    render(
      <VerifyAccountModal
        isOpen={true}
        email="unverified@test.local"
        onClose={vi.fn()}
        onOpenLogin={onOpenLogin}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Send Verification Email/i }));

    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith('unverified@test.local');
      expect(screen.getByRole('status')).toHaveTextContent(/Verification email sent successfully/i);
    });

    fireEvent.click(screen.getByRole('button', { name: /Go to Sign In/i }));
    expect(onOpenLogin).toHaveBeenCalledTimes(1);
  });

  it('supports VerifyEmailPage and ResetPasswordPage submission', async () => {
    const verifySpy = vi.spyOn(api, 'verifyEmail').mockResolvedValue({
      success: true,
      message: 'Your email has been verified successfully. You can now log in to BorrowHub.'
    });
    const resetSpy = vi.spyOn(api, 'resetPassword').mockResolvedValue({
      success: true,
      message: 'Password reset successfully. You can now log in with your new password.'
    });
    const onOpenAuthModal = vi.fn();

    const { unmount } = render(
      <MemoryRouter initialEntries={['/verify-email/abc123']}>
        <Routes>
          <Route path="/verify-email/:token" element={<VerifyEmailPage onOpenAuthModal={onOpenAuthModal} />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Confirm Email Verification/i }));
    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith('abc123');
      expect(screen.getByRole('status')).toHaveTextContent(/Your email has been verified successfully/i);
    });
    fireEvent.click(screen.getByRole('button', { name: /Log In to BorrowHub/i }));
    expect(onOpenAuthModal).toHaveBeenCalledWith('login', null, expect.any(String));

    unmount();
    render(
      <MemoryRouter initialEntries={['/reset-password/xyz999']}>
        <Routes>
          <Route path="/reset-password/:token" element={<ResetPasswordPage onOpenAuthModal={onOpenAuthModal} />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/^New Password$/i), { target: { value: 'UpdatedPass99!' } });
    fireEvent.change(screen.getByLabelText(/^Confirm Password$/i), { target: { value: 'UpdatedPass99!' } });
    fireEvent.click(screen.getByRole('button', { name: /Reset Password/i }));

    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(/Password reset successfully/i);
    });
  });

  it('renders dedicated Trust & Safety topic pages with truthful prototype disclosures', () => {
    const topics = [
      { key: 'borrowguard', heading: /BorrowGuard™ Escrow Workflow/i, text: /simulated sandbox mode/i },
      { key: 'account-verification', heading: /Account & Email Verification/i, text: /EMAIL_NOT_VERIFIED/i },
      { key: 'smart-locker', heading: /Smart Locker Handover Workflow/i, text: /simulated in prototype software/i },
      { key: 'deposit-condition', heading: /Deposit & Condition Check/i, text: /3-point handover checklist/i },
      { key: 'community-guidelines', heading: /Community Guidelines/i, text: /trustTier: Suspended/i }
    ];

    const { rerender } = render(
      <MemoryRouter>
        <TrustSafetyTopicPage topic={topics[0].key} />
      </MemoryRouter>
    );

    for (const entry of topics) {
      rerender(
        <MemoryRouter>
          <TrustSafetyTopicPage topic={entry.key} />
        </MemoryRouter>
      );
      expect(screen.getByRole('heading', { name: entry.heading })).toBeInTheDocument();
      expect(screen.getByText(entry.text)).toBeInTheDocument();
    }
  });
});
