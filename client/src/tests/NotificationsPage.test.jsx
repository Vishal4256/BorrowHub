import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationProvider } from '../context/NotificationContext';
import NotificationsPage from '../pages/NotificationsPage';
import { api } from '../services/api';

let mockUser;
let unreadCount;
const notification = {
  _id: 'notification-1',
  type: 'booking_request',
  title: 'New booking request',
  message: 'A borrower requested equipment.',
  link: '/booking/booking-1',
  createdAt: '2026-06-01T10:00:00.000Z',
  readAt: null
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, loading: false })
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({
    connected: false,
    subscribe: () => () => {}
  })
}));

describe('NotificationsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUser = { _id: 'lender-1', role: 'lender' };
    unreadCount = 1;
    vi.spyOn(api, 'getNotifications').mockImplementation(async () => ({
      notifications: [{ ...notification, readAt: unreadCount ? null : '2026-06-01T10:01:00.000Z' }],
      unreadCount,
      pagination: { total: 1, page: 1, totalPages: 1 }
    }));
    vi.spyOn(api, 'getUnreadNotificationCount').mockImplementation(async () => ({ unreadCount }));
    vi.spyOn(api, 'markNotificationRead').mockImplementation(async () => {
      unreadCount = 0;
      return { success: true };
    });
    vi.spyOn(api, 'markAllNotificationsRead').mockImplementation(async () => {
      unreadCount = 0;
      return { success: true };
    });
  });

  it('loads booking notifications and marks an item as read', async () => {
    render(
      <MemoryRouter>
        <NotificationProvider>
          <NotificationsPage />
        </NotificationProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('New booking request')).toBeInTheDocument();
    expect(screen.getByText('1 unread')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read: New booking request' }));

    await waitFor(() => {
      expect(api.markNotificationRead).toHaveBeenCalledWith('notification-1');
      expect(screen.getByText('0 unread')).toBeInTheDocument();
    });
  });

  it('marks all notifications as read', async () => {
    unreadCount = 2;

    render(
      <MemoryRouter>
        <NotificationProvider>
          <NotificationsPage />
        </NotificationProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('2 unread')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));

    await waitFor(() => {
      expect(api.markAllNotificationsRead).toHaveBeenCalledOnce();
      expect(screen.getByText('0 unread')).toBeInTheDocument();
    });
  });
});
