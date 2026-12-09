import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProtectedRoute, { LOGIN_REQUIRED_MESSAGE } from '../components/ProtectedRoute';
import AuthModal from '../components/AuthModal';
import { api } from '../services/api';

let mockAuthState;
const mockLogin = vi.fn();
const mockRegister = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    ...mockAuthState,
    login: mockLogin,
    register: mockRegister
  })
}));

describe('BorrowHub Login-First & Mandatory Verification Frontend Flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLogin.mockReset();
    mockRegister.mockReset();
    mockAuthState = {
      user: null,
      isAuthenticated: false,
      isVerifiedUser: false,
      loading: false
    };
  });

  it('ProtectedRoute never flashes protected UI while loading and blocks unauthenticated users', () => {
    const onRequireAuth = vi.fn();

    mockAuthState = { user: null, isAuthenticated: false, loading: true };
    const { rerender } = render(
      <MemoryRouter initialEntries={['/explore']}>
        <Routes>
          <Route
            path="/explore"
            element={
              <ProtectedRoute onRequireAuth={onRequireAuth}>
                <div>Secret Explore Marketplace</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('Secret Explore Marketplace')).not.toBeInTheDocument();
    expect(screen.getByText(/Checking your BorrowHub session/i)).toBeInTheDocument();
    expect(onRequireAuth).not.toHaveBeenCalled();

    mockAuthState = { user: null, isAuthenticated: false, loading: false };
    rerender(
      <MemoryRouter initialEntries={['/explore']}>
        <Routes>
          <Route
            path="/explore"
            element={
              <ProtectedRoute onRequireAuth={onRequireAuth}>
                <div>Secret Explore Marketplace</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('Secret Explore Marketplace')).not.toBeInTheDocument();
    expect(screen.getByText(LOGIN_REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(onRequireAuth).toHaveBeenCalledWith('/explore');
  });

  it('ProtectedRoute blocks unverified users and restricts unauthorized roles', () => {
    mockAuthState = {
      user: { _id: 'u1', email: 'unverified@test.local', role: 'borrower', isEmailVerified: false },
      isAuthenticated: false,
      loading: false
    };

    const { unmount } = render(
      <MemoryRouter initialEntries={['/borrower-dashboard']}>
        <Routes>
          <Route
            path="/borrower-dashboard"
            element={
              <ProtectedRoute allowedRoles={['borrower', 'admin']}>
                <div>Borrower Dashboard Private Content</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('Borrower Dashboard Private Content')).not.toBeInTheDocument();
    unmount();

    mockAuthState = {
      user: { _id: 'u2', email: 'verified.borrower@test.local', role: 'borrower', isEmailVerified: true },
      isAuthenticated: true,
      loading: false
    };

    render(
      <MemoryRouter initialEntries={['/lender-dashboard']}>
        <Routes>
          <Route
            path="/lender-dashboard"
            element={
              <ProtectedRoute allowedRoles={['lender', 'admin']}>
                <div>Lender Studio Secret Content</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('Lender Studio Secret Content')).not.toBeInTheDocument();
    expect(screen.getByText(/Role Access Restricted/i)).toBeInTheDocument();
  });

  it('AuthModal registration does not log in and shows verification-required instructions with resend', async () => {
    mockRegister.mockResolvedValue({
      success: true,
      requiresEmailVerification: true,
      emailSent: false,
      message: 'Your account has been created, but verification email delivery failed.',
      user: { _id: 'u-new', email: 'newuser@test.local', isEmailVerified: false }
    });
    const resendSpy = vi.spyOn(api, 'resendVerification').mockResolvedValue({
      success: true,
      message: 'Verification email sent successfully. Please check your inbox or spam folder.'
    });
    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(
      <AuthModal
        isOpen={true}
        initialMode="register"
        contextMessage={LOGIN_REQUIRED_MESSAGE}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'New User' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'newuser@test.local' } });
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'SecurePass123!' } });
    fireEvent.change(screen.getByLabelText(/^Confirm Password$/i), { target: { value: 'SecurePass123!' } });
    const createAccountButtons = screen.getAllByRole('button', { name: /Create Account/i });
    fireEvent.click(createAccountButtons[createAccountButtons.length - 1]);

    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalled();
      expect(screen.getByText(/Verify Your Email/i)).toBeInTheDocument();
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('newuser@test.local')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Send Verification Email/i }));
    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith('newuser@test.local');
      expect(screen.getByRole('status')).toHaveTextContent(/Verification email sent successfully/i);
    });
  });

  it('AuthModal handles EMAIL_NOT_VERIFIED login rejection cleanly without authenticating', async () => {
    const verifyErr = Object.assign(new Error('Please verify your email address before logging in.'), {
      code: 'EMAIL_NOT_VERIFIED',
      email: 'pending@test.local'
    });
    mockLogin.mockRejectedValue(verifyErr);
    const onSuccess = vi.fn();

    render(<AuthModal isOpen={true} initialMode="login" onClose={vi.fn()} onSuccess={onSuccess} />);

    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'pending@test.local' } });
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In to BorrowHub/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Please verify your email address before logging in/i);
      expect(screen.getByRole('button', { name: /Send Verification Email/i })).toBeInTheDocument();
    });
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
