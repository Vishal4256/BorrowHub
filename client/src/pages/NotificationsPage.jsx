import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { api } from '../services/api';

const PAGE_SIZE = 20;

export default function NotificationsPage({ onOpenAuthModal }) {
  const { user } = useAuth();
  const { refreshUnreadCount } = useNotifications();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const loadNotifications = useCallback(async (page = 1, selectedType = typeFilter) => {
    if (!user) {
      setLoading(false);
      setNotifications([]);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await api.getNotifications({ page, limit: PAGE_SIZE, type: selectedType });
      setNotifications(data.notifications || []);
      setPagination(data.pagination);
      setUnreadCount(data.unreadCount || 0);
    } catch (err) {
      setError(err.message || 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, user]);

  useEffect(() => {
    loadNotifications(1, typeFilter);
  }, [loadNotifications, typeFilter]);

  const handleMarkRead = async (notification) => {
    if (notification.readAt || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.markNotificationRead(notification._id);
      setNotifications((current) => current.map((item) => (
        item._id === notification._id ? { ...item, readAt: new Date().toISOString() } : item
      )));
      setUnreadCount((current) => Math.max(0, current - 1));
      await refreshUnreadCount().catch(() => {});
      return true;
    } catch (err) {
      setError(err.message || 'Could not mark notification as read.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (!unreadCount || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt })));
      setUnreadCount(0);
      await refreshUnreadCount().catch((err) => {
        setError(err.message || 'Notifications were marked read, but the unread count could not be refreshed.');
      });
    } catch (err) {
      setError(err.message || 'Could not mark notifications as read.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (notification) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteNotification(notification._id);
      setNotifications((current) => current.filter((item) => item._id !== notification._id));
      if (!notification.readAt) setUnreadCount((current) => Math.max(0, current - 1));
      setPagination((current) => ({ ...current, total: Math.max(0, current.total - 1) }));
      await refreshUnreadCount().catch((err) => {
        setError(err.message || 'Notification deleted, but the unread count could not be refreshed.');
      });
    } catch (err) {
      setError(err.message || 'Could not delete notification.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenNotification = async (notification) => {
    if (!notification.readAt) {
      const marked = await handleMarkRead(notification);
      if (!marked) return;
    }
    if (notification.link?.startsWith('/') && !notification.link.startsWith('//')) {
      navigate(notification.link);
    }
  };

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-display text-xl font-bold text-on-primary-soft">Sign in to view notifications</h1>
        <button
          type="button"
          onClick={() => onOpenAuthModal?.('login')}
          className="mt-4 rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-on-primary"
        >
          Sign In
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-3 rounded-3xl border border-outline-variant bg-surface-bright p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-primary">Your account</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-on-primary-soft">Notifications</h1>
          <p className="mt-1 text-sm text-on-surface-variant">{unreadCount} unread</p>
        </div>
        <button
          type="button"
          onClick={handleMarkAllRead}
          disabled={!unreadCount || busy}
          className="rounded-full border border-primary px-4 py-2 text-xs font-bold text-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          Mark all as read
        </button>
      </header>

      <label className="flex items-center gap-3 self-start text-xs font-semibold text-on-surface-variant">
        Filter
        <select
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          className="rounded-full border border-outline-variant bg-surface-bright px-3 py-2 text-xs"
        >
          <option value="">All notifications</option>
          <option value="booking_request">Booking requests</option>
          <option value="booking_update">Booking updates</option>
          <option value="message">Messages</option>
          <option value="review">Reviews</option>
          <option value="email_verified">Email verification</option>
          <option value="moderation">Moderation</option>
          <option value="report">Reports</option>
        </select>
      </label>

      {error && <p role="alert" className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">{error}</p>}
      {loading ? (
        <p className="rounded-2xl border border-outline-variant bg-surface-bright p-6 text-sm text-on-surface-variant">Loading notifications...</p>
      ) : notifications.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-outline-variant p-8 text-center text-sm text-on-surface-variant">
          You’re all caught up. New account, booking and community updates will appear here.
        </p>
      ) : (
        <section aria-label="Notification list" className="divide-y divide-outline-variant overflow-hidden rounded-2xl border border-outline-variant bg-surface-bright">
          {notifications.map((notification) => (
            <article
              key={notification._id}
              className={`flex items-start gap-3 p-4 ${notification.readAt ? '' : 'bg-primary-soft'}`}
            >
              <span className="material-symbols-outlined mt-0.5 text-primary">
                {notification.type === 'booking_request' ? 'event_available' : 'notifications'}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold text-on-primary-soft">{notification.title}</h2>
                <p className="mt-1 text-sm text-on-surface-variant">{notification.message}</p>
                <p className="mt-2 text-[11px] text-on-surface-variant">
                  {new Date(notification.createdAt).toLocaleString()}
                </p>
              </div>
              {notification.link?.startsWith('/') && !notification.link.startsWith('//') && (
                <button
                  type="button"
                  onClick={() => handleOpenNotification(notification)}
                  disabled={busy}
                  className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary-soft disabled:opacity-50"
                >
                  Open
                </button>
              )}
              {!notification.readAt && (
                <button
                  type="button"
                  aria-label={`Mark as read: ${notification.title}`}
                  onClick={() => handleMarkRead(notification)}
                  disabled={busy}
                  className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-on-surface-variant hover:bg-primary-soft disabled:opacity-50"
                >
                  Mark read
                </button>
              )}
              <button
                type="button"
                aria-label={`Delete notification: ${notification.title}`}
                onClick={() => handleDelete(notification)}
                disabled={busy}
                className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-error hover:bg-error-container/40 disabled:opacity-50"
              >
                Delete
              </button>
            </article>
          ))}
        </section>
      )}

      {!loading && pagination.totalPages > 1 && (
        <nav aria-label="Notification pages" className="flex items-center justify-between">
          <button
            type="button"
            disabled={pagination.page <= 1}
            onClick={() => loadNotifications(pagination.page - 1, typeFilter)}
            className="rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-xs text-on-surface-variant">Page {pagination.page} of {pagination.totalPages}</span>
          <button
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => loadNotifications(pagination.page + 1, typeFilter)}
            className="rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            Next
          </button>
        </nav>
      )}
    </main>
  );
}
