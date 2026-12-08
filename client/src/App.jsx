import React, { lazy, Suspense, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WishlistProvider } from './context/WishlistContext';
import { NotificationProvider } from './context/NotificationContext';
import { SocketProvider } from './context/SocketContext';

// Layout components
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ListItemModal from './components/ListItemModal';
import AuthModal from './components/AuthModal';
import VerifyAccountModal from './components/VerifyAccountModal';
import VerifyEmailPage from './pages/VerifyEmailPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import ProfilePage from './pages/ProfilePage';
import WishlistPage from './pages/WishlistPage';
import NotificationsPage from './pages/NotificationsPage';

// Pages
import HomePage from './pages/HomePage';
import ExplorePage from './pages/ExplorePage';
import EquipmentDetailsPage from './pages/EquipmentDetailsPage';
import BookingFlowPage from './pages/BookingFlowPage';
import AIAssistantPage from './pages/AIAssistantPage';
import BorrowerDashboardPage from './pages/BorrowerDashboardPage';
import LenderDashboardPage from './pages/LenderDashboardPage';
const CommunityMessagingPage = lazy(() => import('./pages/CommunityMessagingPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));

function AppContent() {
  const { user, refreshUser } = useAuth();
  const [isListItemModalOpen, setIsListItemModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);

  const handleOpenAuthModal = (mode = 'login') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const handleOpenListItemModal = (item = null) => {
    if (!item) {
      if (!user) {
        handleOpenAuthModal('login');
        return;
      }
      if (user.role !== 'lender' && user.role !== 'admin') return;
      if (user.isEmailVerified !== true) {
        setIsVerifyModalOpen(true);
        return;
      }
    }
    setItemToEdit(item);
    setIsListItemModalOpen(true);
  };

  const handleOpenVerifyModal = () => setIsVerifyModalOpen(true);

  const handleCloseListItemModal = () => {
    setItemToEdit(null);
    setIsListItemModalOpen(false);
  };

  const handleAddItem = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  return (
    <>
        <div className="min-h-screen flex flex-col bg-[#FAFBF8] text-[#151E18]">
          
          {/* Navigation Bar */}
          <Navbar
            onOpenListItemModal={() => handleOpenListItemModal(null)}
            onOpenAuthModal={handleOpenAuthModal}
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
                    onOpenAuthModal={handleOpenAuthModal}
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
                element={
                  <BorrowerDashboardPage
                    onOpenAuthModal={handleOpenAuthModal}
                    onOpenVerifyModal={handleOpenVerifyModal}
                  />
                }
              />
              <Route
                path="/lender-dashboard"
                element={
                  <LenderDashboardPage
                    onOpenListItemModal={handleOpenListItemModal}
                    onOpenAuthModal={handleOpenAuthModal}
                    onOpenVerifyModal={handleOpenVerifyModal}
                    refreshTrigger={refreshTrigger}
                  />
                }
              />
              <Route
                path="/messages"
                element={
                  <Suspense fallback={<p className="p-8 text-center text-sm text-[#717975]">Loading messages...</p>}>
                    <CommunityMessagingPage onOpenAuthModal={handleOpenAuthModal} />
                  </Suspense>
                }
              />
              <Route path="/verify-email/:token" element={<VerifyEmailPage />} />
              <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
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
                element={
                  <Suspense fallback={<p className="p-8 text-center text-sm text-[#717975]">Loading admin dashboard...</p>}>
                    <AdminDashboardPage onOpenAuthModal={handleOpenAuthModal} />
                  </Suspense>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>

          {/* Global Footer */}
          <Footer />

          {/* List Item Modal */}
          <ListItemModal
            key={itemToEdit ? (itemToEdit._id || itemToEdit.id) : (isListItemModalOpen ? 'open' : 'closed')}
            isOpen={isListItemModalOpen}
            onClose={handleCloseListItemModal}
            onAddItem={handleAddItem}
            onOpenAuthModal={handleOpenAuthModal}
            onOpenVerifyModal={handleOpenVerifyModal}
            itemToEdit={itemToEdit}
          />

          {/* Authentication Modal */}
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            initialMode={authModalMode}
            onSuccess={async () => {
              setRefreshTrigger((prev) => prev + 1);
              try {
                const latestUser = await refreshUser();
                if (latestUser?.isEmailVerified !== true) setIsVerifyModalOpen(true);
              } catch {
                // The reminder is optional if the session refresh fails.
              }
            }}
          />
          <VerifyAccountModal
            isOpen={isVerifyModalOpen}
            onClose={() => setIsVerifyModalOpen(false)}
          />

        </div>
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <WishlistProvider>
          <NotificationProvider>
            <Router>
              <AppContent />
            </Router>
          </NotificationProvider>
        </WishlistProvider>
      </SocketProvider>
    </AuthProvider>
  );
}
