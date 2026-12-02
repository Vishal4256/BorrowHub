import React, { useState, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';

// Layout components
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';
import ListItemModal from './components/ListItemModal';
import AuthModal from './components/AuthModal';

// Pages
import HomePage from './pages/HomePage';
import ExplorePage from './pages/ExplorePage';
import EquipmentDetailsPage from './pages/EquipmentDetailsPage';
import BookingFlowPage from './pages/BookingFlowPage';
import AIAssistantPage from './pages/AIAssistantPage';
import BorrowerDashboardPage from './pages/BorrowerDashboardPage';
import LenderDashboardPage from './pages/LenderDashboardPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import CommunityMessagingPage from './pages/CommunityMessagingPage';
import InfoPage from './pages/InfoPage';

function AppShell() {
  const { user } = useAuth();
  const [isListItemModalOpen, setIsListItemModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [authContextMessage, setAuthContextMessage] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const pendingActionRef = useRef(null);

  const handleOpenAuthModal = (mode = 'login', pendingAction = null, message = '') => {
    setAuthModalMode(mode);
    setAuthContextMessage(
      message ||
        (pendingAction === 'openListItemModal'
          ? 'Sign in or create an account to list your equipment.'
          : '')
    );
    pendingActionRef.current = typeof pendingAction === 'string' || typeof pendingAction === 'function'
      ? pendingAction
      : null;
    setIsAuthModalOpen(true);
  };

  const handleOpenListItemModal = (item = null) => {
    if (!user && !item) {
      handleOpenAuthModal('login', 'openListItemModal');
      return;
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

  const handleAuthSuccess = () => {
    setRefreshTrigger((prev) => prev + 1);
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    setAuthContextMessage('');
    if (pending === 'openListItemModal') {
      setItemToEdit(null);
      setIsListItemModalOpen(true);
    } else if (typeof pending === 'function') {
      pending();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFBF8] text-[#202B27]">
      <Navbar
        onOpenListItemModal={() => handleOpenListItemModal(null)}
        onOpenAuthModal={handleOpenAuthModal}
      />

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
            path="/admin-dashboard"
            element={<AdminDashboardPage onOpenAuthModal={handleOpenAuthModal} />}
          />
          <Route
            path="/messages"
            element={<CommunityMessagingPage onOpenAuthModal={handleOpenAuthModal} />}
          />
          <Route path="/trust-safety" element={<InfoPage mode="trust" />} />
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
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <ScrollToTop />
        <AppShell />
      </Router>
    </AuthProvider>
  );
}
