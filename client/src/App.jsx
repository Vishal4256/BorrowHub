import React, { lazy, Suspense, useState, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WishlistProvider } from './context/WishlistContext';
import { NotificationProvider } from './context/NotificationContext';
import { SocketProvider } from './context/SocketContext';

// Layout components
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';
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

function AppContent() {
  const { user, refreshUser } = useAuth();
  const [isListItemModalOpen, setIsListItemModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [authContextMessage, setAuthContextMessage] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const pendingActionRef = useRef(null);
  const afterVerifyActionRef = useRef(null);

  const handleOpenAuthModal = (mode = 'login', pendingAction = null, message = '') => {
    setAuthModalMode(mode);
    setAuthContextMessage(
      message ||
        (pendingAction === 'openListItemModal'
          ? 'Sign in or create an account to list your equipment.'
          : '')
    );
    pendingActionRef.current =
      typeof pendingAction === 'string' || typeof pendingAction === 'function'
        ? pendingAction
        : null;
    setIsAuthModalOpen(true);
  };

  const handleOpenVerifyModal = (afterVerify = null) => {
    afterVerifyActionRef.current = typeof afterVerify === 'function' ? afterVerify : null;
    setIsVerifyModalOpen(true);
  };

  const handleOpenListItemModal = (item = null) => {
    if (!item) {
      if (!user) {
        handleOpenAuthModal('login', 'openListItemModal');
        return;
      }
      if ((user.role === 'lender' || user.role === 'admin') && user.isEmailVerified !== true) {
        handleOpenVerifyModal(() => {
          setItemToEdit(null);
          setIsListItemModalOpen(true);
        });
        return;
      }
    }
    setItemToEdit(item);
    setIsListItemModalOpen(true);
  };

  const handleCloseListItemModal = () => {
    setItemToEdit(null);
    setIsListItemModalOpen(false);
  };

  const handleAddItem = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const handleAuthSuccess = async () => {
    setRefreshTrigger((prev) => prev + 1);
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    setAuthContextMessage('');

    let latestUser = user;
    try {
      latestUser = (await refreshUser()) || user;
    } catch {
      // Optional refresh if profile call fails transiently
    }

    if (pending === 'openListItemModal') {
      if (latestUser && (latestUser.role === 'lender' || latestUser.role === 'admin') && latestUser.isEmailVerified !== true) {
        handleOpenVerifyModal(() => {
          setItemToEdit(null);
          setIsListItemModalOpen(true);
        });
      } else {
        setItemToEdit(null);
        setIsListItemModalOpen(true);
      }
      return;
    }

    if (typeof pending === 'function') {
      pending();
      return;
    }

    if (latestUser && latestUser.isEmailVerified !== true) {
      setIsVerifyModalOpen(true);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <Navbar
        onOpenListItemModal={() => handleOpenListItemModal(null)}
        onOpenAuthModal={handleOpenAuthModal}
        onOpenVerifyModal={() => handleOpenVerifyModal()}
      />

          {/* Dynamic Route View */}
          <div className="flex-1">
            <Routes>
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
              <Route
                path="/explore"
                element={
                  <ExplorePage
                    onOpenListItemModal={() => handleOpenListItemModal(null)}
                    refreshTrigger={refreshTrigger}
                  />
                }
              />
              <Route
                path="/equipment/:id"
                element={
                  <EquipmentDetailsPage
                    onOpenAuthModal={handleOpenAuthModal}
                    onOpenListItemModal={handleOpenListItemModal}
                    onOpenVerifyModal={handleOpenVerifyModal}
                  />
                }
              />
              <Route
                path="/booking/:id"
                element={<BookingFlowPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/ai-planner"
                element={
                  <AIAssistantPage
                    onOpenListItemModal={() => handleOpenListItemModal(null)}
                  />
                }
              />
              <Route
                path="/borrower-dashboard"
                element={<BorrowerDashboardPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/lender-dashboard"
                element={
                  <LenderDashboardPage
                    onOpenListItemModal={handleOpenListItemModal}
                    onOpenAuthModal={handleOpenAuthModal}
                    refreshTrigger={refreshTrigger}
                  />
                }
              />
              <Route
                path="/messages"
                element={<CommunityMessagingPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/profile"
                element={<ProfilePage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/wishlist"
                element={<WishlistPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/notifications"
                element={<NotificationsPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/admin"
                element={<AdminDashboardPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route
                path="/admin-dashboard"
                element={<AdminDashboardPage onOpenAuthModal={handleOpenAuthModal} />}
              />
              <Route path="/verify-email/:token" element={<VerifyEmailPage />} />
              <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
              <Route path="/trust-safety" element={<InfoPage mode="trust" />} />
              <Route path="/trust-safety/borrowguard" element={<TrustSafetyTopicPage topic="borrowguard" />} />
              <Route
                path="/trust-safety/account-verification"
                element={
                  <TrustSafetyTopicPage
                    topic="account-verification"
                    onOpenAuthModal={handleOpenAuthModal}
                    onOpenVerifyModal={() => handleOpenVerifyModal()}
                  />
                }
              />
              <Route path="/trust-safety/smart-locker" element={<TrustSafetyTopicPage topic="smart-locker" />} />
              <Route path="/trust-safety/deposit-condition" element={<TrustSafetyTopicPage topic="deposit-condition" />} />
              <Route path="/trust-safety/community-guidelines" element={<TrustSafetyTopicPage topic="community-guidelines" />} />
              <Route path="/terms" element={<InfoPage mode="terms" />} />
              <Route path="/privacy" element={<InfoPage mode="privacy" />} />
              <Route path="/security" element={<InfoPage mode="security" />} />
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
        onOpenVerifyModal={() => handleOpenVerifyModal()}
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
        onClose={() => {
          afterVerifyActionRef.current = null;
          setIsVerifyModalOpen(false);
        }}
        onVerified={() => {
          const next = afterVerifyActionRef.current;
          afterVerifyActionRef.current = null;
          if (typeof next === 'function') next();
        }}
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
