import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('borrowhub_token'));
  const [loading, setLoading] = useState(true);

  // Initialize session: restore existing token or start unauthenticated
  useEffect(() => {
    let active = true;
    const clearStoredSession = () => {
      localStorage.removeItem('borrowhub_token');
      if (!active) return;
      setToken(null);
      setUser(null);
    };

    const initAuth = async () => {
      try {
        const savedToken = localStorage.getItem('borrowhub_token');
        if (!savedToken) {
          if (active) setUser(null);
          return;
        }

        let profile;
        try {
          profile = await api.getMe();
        } catch (firstErr) {
          const isAuthRejection = firstErr?.status === 401 || firstErr?.status === 403;
          if (isAuthRejection) throw firstErr;
          // Transient rate-limit or cold-start error: retry once before keeping token intact
          await new Promise((resolve) => setTimeout(resolve, 900));
          if (!active) return;
          profile = await api.getMe();
        }

        if (!active) return;
        if (profile?.user?.isEmailVerified === true) {
          setUser(profile.user);
        } else {
          clearStoredSession();
        }
      } catch (err) {
        const isAuthRejection = err?.status === 401 || err?.status === 403;
        console.warn('Initial session check failed:', err.message);
        if (isAuthRejection) {
          clearStoredSession();
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    initAuth();
    return () => {
      active = false;
    };
  }, []);

  const login = async (email, password) => {
    const data = await api.login(email, password);
    if (!data?.token || data?.user?.isEmailVerified !== true) {
      localStorage.removeItem('borrowhub_token');
      setToken(null);
      setUser(null);
      const err = new Error('Please verify your email address before logging in.');
      err.code = 'EMAIL_NOT_VERIFIED';
      err.email = data?.user?.email || email;
      throw err;
    }
    localStorage.setItem('borrowhub_token', data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  // Critical security rule: registration never establishes an authenticated session or stores a JWT
  const register = async (userData) => {
    const data = await api.register(userData);
    localStorage.removeItem('borrowhub_token');
    setToken(null);
    setUser(null);
    return data;
  };

  const logout = () => {
    localStorage.removeItem('borrowhub_token');
    setToken(null);
    setUser(null);
  };

  const updateUserLocation = async (locationPayload) => {
    const data = await api.updateUserLocation(locationPayload);
    if (data?.user?.isEmailVerified === true) {
      setUser(data.user);
    }
    return data?.user;
  };

  const updateProfile = async (profilePayload) => {
    const data = await api.updateProfile(profilePayload);
    if (data?.user?.isEmailVerified === true) {
      setUser(data.user);
    }
    return data?.user;
  };

  const refreshUser = async () => {
    const data = await api.getMe();
    if (data?.user?.isEmailVerified === true) {
      setUser(data.user);
      return data.user;
    }
    logout();
    return null;
  };

  const isVerifiedUser = Boolean(user && user.isEmailVerified === true);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: isVerifiedUser,
        isVerifiedUser,
        loading,
        login,
        register,
        logout,
        updateUserLocation,
        updateProfile,
        refreshUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
