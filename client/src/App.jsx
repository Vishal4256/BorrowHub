import React, { useState, useRef, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WishlistProvider } from './context/WishlistContext';
import { NotificationProvider } from './context/NotificationContext';
import { SocketProvider } from './context/SocketContext';

// Layout components
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute, { LOGIN_REQUIRED_MESSAGE, getDashboardPathForRole } from './components/ProtectedRoute';
import ListItemModal from './components/ListItemModal';
import AuthModal from './components/AuthModal';
import VerifyAccountModal from './components/VerifyAccountModal';
import VerifyEmailPage from './pages/VerifyEmailPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import ProfilePage from './pages/ProfilePage';
import WishlistPage from './pages/WishlistPage';
import NotificationsPage from './pages/NotificationsPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import InfoPage from './pages/InfoPage';
import TrustSafetyTopicPage from './pages/TrustSafetyTopicPage';

// Pages
import HomePage from './pages/HomePage';
import ExplorePage from './pages/ExplorePage';
import EquipmentDetailsPage from './pages/EquipmentDetailsPage';
import BookingFlowPage from './pages/BookingFlowPage';
import AIAssistantPage from './pages/AIAssistantPage';
import BorrowerDashboardPage from './pages/BorrowerDashboardPage';
import LenderDashboardPage from './pages/LenderDashboardPage';
import CommunityMessagingPage from './pages/CommunityMessagingPage';

function isPathAllowedForRole(path, role) {
  if (!path || typeof path !== 'string') return false;
  if (path.startsWith('/admin')) return role === 'admin';
  if (path.startsWith('/lender-dashboard')) return role === 'lender' || role === 'admin';
  if (path.startsWith('/borrower-dashboard')) return role === 'borrower' || role === 'admin';
  return true;
}

function AppContent() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [isListItemModalOpen, setIsListItemModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [authContextMessage, setAuthContextMessage] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [verifyTargetEmail, setVerifyTargetEmail] = useState('');
  const pendingActionRef = useRef(null);
  const intendedPathRef = useRef('');

  const handleOpenAuthModal = useCallback((mode = 'login', pendingAction = null, message = '') => {
    setAuthModalMode(mode);
    setAuthContextMessage(
      message ||
        (pendingAction === 'openListItemModal'
          ? LOGIN_REQUIRED_MESSAGE
          : '')
    );
    if (typeof pendingAction === 'string' && pendingAction.startsWith('/')) {
      intendedPathRef.current = pendingAction;
      pendingActionRef.current = null;
    } else {
      pendingActionRef.current =
        typeof pendingAction === 'string' || typeof pendingAction === 'function'
          ? pendingAction
          : null;
    }
    setIsAuthModalOpen(true);
  }, []);

  const handleRequireAuth = useCallback((intendedPath) => {
    if (intendedPath && intendedPath.startsWith('/')) {
      intendedPathRef.current = intendedPath;
    }
    setAuthModalMode('login');
    setAuthContextMessage(LOGIN_REQUIRED_MESSAGE);
    setIsAuthModalOpen(true);
  }, []);

  const handleOpenVerifyModal = useCallback((email = '') => {
    setVerifyTargetEmail(typeof email === 'string' ? email : '');
    setIsVerifyModalOpen(true);
  }, []);

  const handleOpenListItemModal = useCallback((item = null) => {
    if (!item) {
      if (!user || user.isEmailVerified !== true) {
        handleOpenAuthModal('login', 'openListItemModal', LOGIN_REQUIRED_MESSAGE);
        return;
      }
    }
    setItemToEdit(item);
    setIsListItemModalOpen(true);
  }, [user, handleOpenAuthModal]);

  const handleCloseListItemModal = () => {
    setItemToEdit(null);
    setIsListItemModalOpen(false);
  };

  const handleAddItem = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const handleAuthSuccess = async (authenticatedUser = null) => {
    setRefreshTrigger((prev) => prev + 1);
    const pending = pendingActionRef.current;
    const intendedPath = intendedPathRef.current;
    pendingActionRef.current = null;
    intendedPathRef.current = '';
    setAuthContextMessage('');

    let latestUser = authenticatedUser || user;
    try {
      latestUser = (await refreshUser()) || latestUser;
    } catch {
      // Optional refresh if profile call fails transiently
    }

    if (!latestUser || latestUser.isEmailVerified !== true) {
      return;
    }

    if (pending === 'openListItemModal') {
      if (latestUser.role === 'lender' || latestUser.role === 'admin') {
        setItemToEdit(null);
        setIsListItemModalOpen(true);
      } else {
        navigate(getDashboardPathForRole(latestUser.role), { replace: true });
      }
      return;
    }

    if (typeof pending === 'function') {
      pending(latestUser);
      return;
    }

    if (intendedPath && isPathAllowedForRole(intendedPath, latestUser.role)) {
      navigate(intendedPath, { replace: true });
      return;
    }

    navigate(getDashboardPathForRole(latestUser.role), { replace: true });
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <Navbar
        onOpenListItemModal={() => handleOpenListItemModal(null)}
        onOpenAuthModal={handleOpenAuthModal}
        onOpenVerifyModal={() => handleOpenVerifyModal(user?.email || '')}
      />

      {/* Dynamic Route View */}
      <div className="flex-1">
        <Routes>
          {/* Public Informational & Authentication Routes */}
          <Route
            path="/"
            element={
              <HomePage
                onOpenListItemModal={() => handleOpenListItemModal(null)}
                onOpenAuthModal={handleOpenAuthModal}
                refreshTrigger={refreshTrigger}
              />
            }
          />
          <Route path="/verify-email" element={<VerifyEmailPage onOpenAuthModal={handleOpenAuthModal} />} />
          <Route path="/verify-email/:token" element={<VerifyEmailPage onOpenAuthModal={handleOpenAuthModal} />} />
          <Route path="/reset-password/:token" element={<ResetPasswordPage onOpenAuthModal={handleOpenAuthModal} />} />
          <Route path="/trust-safety" element={<InfoPage mode="trust" />} />
          <Route path="/trust-safety/borrowguard" element={<TrustSafetyTopicPage topic="borrowguard" />} />
          <Route
            path="/trust-safety/account-verification"
            element={
              <TrustSafetyTopicPage
                topic="account-verification"
                onOpenAuthModal={handleOpenAuthModal}
                onOpenVerifyModal={() => handleOpenVerifyModal(user?.email || '')}
              />
            }
          />
          <Route path="/trust-safety/smart-locker" element={<TrustSafetyTopicPage topic="smart-locker" />} />
          <Route path="/trust-safety/deposit-condition" element={<TrustSafetyTopicPage topic="deposit-condition" />} />
          <Route path="/trust-safety/community-guidelines" element={<TrustSafetyTopicPage topic="community-guidelines" />} />
          <Route path="/terms" element={<InfoPage mode="terms" />} />
          <Route path="/privacy" element={<InfoPage mode="privacy" />} />
          <Route path="/security" element={<InfoPage mode="security" />} />

          {/* Protected Authenticated + Email-Verified Routes */}
          <Route
            path="/explore"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <ExplorePage
                  onOpenListItemModal={() => handleOpenListItemModal(null)}
                  onOpenAuthModal={handleOpenAuthModal}
                  refreshTrigger={refreshTrigger}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/equipment/:id"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <EquipmentDetailsPage
                  onOpenAuthModal={handleOpenAuthModal}
                  onOpenListItemModal={handleOpenListItemModal}
                  onOpenVerifyModal={() => handleOpenVerifyModal(user?.email || '')}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/booking/:id"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <BookingFlowPage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/ai-planner"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <AIAssistantPage
                  onOpenListItemModal={() => handleOpenListItemModal(null)}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/borrower-dashboard"
            element={
              <ProtectedRoute
                allowedRoles={['borrower', 'admin']}
                onRequireAuth={handleRequireAuth}
                onRequireVerify={handleOpenVerifyModal}
              >
                <BorrowerDashboardPage
                  onOpenAuthModal={handleOpenAuthModal}
                  onOpenVerifyModal={() => handleOpenVerifyModal(user?.email || '')}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/lender-dashboard"
            element={
              <ProtectedRoute
                allowedRoles={['lender', 'admin']}
                onRequireAuth={handleRequireAuth}
                onRequireVerify={handleOpenVerifyModal}
              >
                <LenderDashboardPage
                  onOpenListItemModal={handleOpenListItemModal}
                  onOpenAuthModal={handleOpenAuthModal}
                  onOpenVerifyModal={() => handleOpenVerifyModal(user?.email || '')}
                  refreshTrigger={refreshTrigger}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/messages"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <CommunityMessagingPage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <ProfilePage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/wishlist"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <WishlistPage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/notifications"
            element={
              <ProtectedRoute onRequireAuth={handleRequireAuth} onRequireVerify={handleOpenVerifyModal}>
                <NotificationsPage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute
                allowedRoles={['admin']}
                onRequireAuth={handleRequireAuth}
                onRequireVerify={handleOpenVerifyModal}
              >
                <AdminDashboardPage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-dashboard"
            element={
              <ProtectedRoute
                allowedRoles={['admin']}
                onRequireAuth={handleRequireAuth}
                onRequireVerify={handleOpenVerifyModal}
              >
                <AdminDashboardPage onOpenAuthModal={handleOpenAuthModal} />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>

      <Footer />

      <ListItemModal
        key={itemToEdit ? (itemToEdit._id || itemToEdit.id) : (isListItemModalOpen ? 'open' : 'closed')}
        isOpen={isListItemModalOpen}
        onClose={handleCloseListItemModal}
        onAddItem={handleAddItem}
        onOpenAuthModal={handleOpenAuthModal}
        onOpenVerifyModal={() => handleOpenVerifyModal(user?.email || '')}
        itemToEdit={itemToEdit}
      />

      <AuthModal
        key={`${isAuthModalOpen ? 'open' : 'closed'}-${authModalMode}`}
        isOpen={isAuthModalOpen}
        onClose={() => {
          pendingActionRef.current = null;
          setAuthContextMessage('');
          setIsAuthModalOpen(false);
        }}
        initialMode={authModalMode}
        contextMessage={authContextMessage}
        onSuccess={handleAuthSuccess}
      />

      <VerifyAccountModal
        isOpen={isVerifyModalOpen}
        email={verifyTargetEmail}
        onClose={() => {
          setVerifyTargetEmail('');
          setIsVerifyModalOpen(false);
        }}
        onOpenLogin={() => handleOpenAuthModal('login')}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <WishlistProvider>
          <NotificationProvider>
            <Router>
              <ScrollToTop />
              <AppContent />
            </Router>
          </NotificationProvider>
        </WishlistProvider>
      </SocketProvider>
    </AuthProvider>
  );
}
