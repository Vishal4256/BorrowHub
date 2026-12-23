import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import { api } from '../services/api';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const { subscribe, connected } = useSocket();
  const isVerifiedUser = user?.isEmailVerified === true;
  const userId = isVerifiedUser && user?._id ? String(user._id) : '';
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState('');
  const seenNotificationIds = useRef(new Set());
  const lastFetchedAtRef = useRef(0);

  const refreshNotifications = useCallback(async () => {
    if (!userId) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    lastFetchedAtRef.current = Date.now();
    const [page, unread] = await Promise.all([
      api.getNotifications({ limit: 5 }),
      api.getUnreadNotificationCount()
    ]);
    setNotifications(page.notifications || []);
    seenNotificationIds.current = new Set(
      (page.notifications || []).map((notification) => String(notification._id || notification.eventId))
    );
    setUnreadCount(unread.unreadCount || 0);
    setError('');
  }, [userId]);

  const refreshUnreadCount = useCallback(async () => {
    if (!userId) {
      setUnreadCount(0);
      return 0;
    }
    const data = await api.getUnreadNotificationCount();
    setUnreadCount(data.unreadCount || 0);
    return data.unreadCount || 0;
  }, [userId]);

  useEffect(() => {
    if (authLoading || !userId) return undefined;
    let active = true;
    const load = () => refreshNotifications().catch((err) => {
      if (active) setError(err.message || 'Notifications are temporarily unavailable.');
    });
    const loadOnFocus = () => {
      if (Date.now() - lastFetchedAtRef.current < 15000) return;
      load();
    };
    load();
    window.addEventListener('focus', loadOnFocus);
    window.addEventListener('borrowhub:notifications-changed', load);
    return () => {
      active = false;
      window.removeEventListener('focus', loadOnFocus);
      window.removeEventListener('borrowhub:notifications-changed', load);
    };
  }, [authLoading, refreshNotifications, userId]);

  useEffect(() => {
    if (authLoading || !userId) return undefined;
    let active = true;
    const timer = window.setInterval(() => {
      refreshNotifications().catch((err) => {
        if (active) setError(err.message || 'Notifications are temporarily unavailable.');
      });
    }, connected ? 180000 : 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authLoading, connected, refreshNotifications, userId]);

  useEffect(() => {
    setNotifications([]);
    setUnreadCount(0);
    seenNotificationIds.current.clear();
  }, [userId]);

  useEffect(() => subscribe('notification:new', (notification) => {
    const recipientId = String(notification.user?._id || notification.user || '');
    if (recipientId && recipientId !== userId) return;
    const id = String(notification._id || notification.eventId || '');
    if (id && seenNotificationIds.current.has(id)) return;
    if (id) seenNotificationIds.current.add(id);
    setNotifications((current) => [
      notification,
      ...current.filter((item) => String(item._id || item.eventId) !== id)
    ].slice(0, 5));
    if (!notification.readAt) setUnreadCount((count) => count + 1);
  }), [subscribe, userId]);

  const value = useMemo(() => ({
    notifications,
    unreadCount,
    error,
    refreshNotifications,
    refreshUnreadCount
  }), [notifications, unreadCount, error, refreshNotifications, refreshUnreadCount]);

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used within a NotificationProvider');
  return context;
}
