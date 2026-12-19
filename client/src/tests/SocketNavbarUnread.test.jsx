import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SocketProvider } from '../context/SocketContext';
import { NotificationProvider } from '../context/NotificationContext';
import Navbar from '../components/Navbar';
import { api } from '../services/api';

const socketState = vi.hoisted(() => ({
  socket: null
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'user-1', name: 'Borrower User', role: 'borrower', isEmailVerified: true },
    token: 'test-jwt-token',
    loading: false,
    logout: vi.fn()
  })
}));

vi.mock('../context/WishlistContext', () => ({
  useWishlist: () => ({ count: 0 })
}));

vi.mock('../services/messagingSocket', () => ({
  createMessagingSocket: () => {
    const handlers = new Map();
    const socket = {
      connected: true,
      on: vi.fn((event, fn) => {
        if (!handlers.has(event)) handlers.set(event, new Set());
        handlers.get(event).add(fn);
      }),
      off: vi.fn((event, fn) => {
        if (!handlers.has(event)) return;
        if (fn) handlers.get(event).delete(fn);
        else handlers.delete(event);
      }),
      emit: vi.fn((event, cb) => {
        if (event === 'presence:sync' && typeof cb === 'function') {
          cb({ success: true, onlineUserIds: ['user-1'] });
        }
      }),
      disconnect: vi.fn(),
      fire: (event, payload) => handlers.get(event)?.forEach((fn) => fn(payload))
    };
    socketState.socket = socket;
    return socket;
  }
}));

describe('SocketProvider + Navbar unread badge synchronization', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'getUnreadMessageCount').mockResolvedValue({ unreadCount: 2 });
    vi.spyOn(api, 'getNotifications').mockResolvedValue({ notifications: [], unreadCount: 1 });
    vi.spyOn(api, 'getUnreadNotificationCount').mockResolvedValue({ unreadCount: 1 });
  });

  it('restores unread message badge separately from notification bell and updates in real time', async () => {
    render(
      <MemoryRouter>
        <SocketProvider>
          <NotificationProvider>
            <Navbar />
          </NotificationProvider>
        </SocketProvider>
      </MemoryRouter>
    );

    const messagesLink = await screen.findByRole('link', { name: 'Community messages, 2 unread' });
    expect(messagesLink).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();

    // Real-time incoming message increments only messaging badge (2 -> 3)
    act(() => {
      socketState.socket.fire('message:new', {
        _id: 'rt-msg-1',
        sender: { _id: 'peer-1' },
        recipient: { _id: 'user-1' },
        text: 'Ping',
        readAt: null
      });
    });

    expect(await screen.findByRole('link', { name: 'Community messages, 3 unread' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();

    // Duplicate message event with same _id does not double-increment
    act(() => {
      socketState.socket.fire('message:new', {
        _id: 'rt-msg-1',
        sender: { _id: 'peer-1' },
        recipient: { _id: 'user-1' },
        text: 'Ping',
        readAt: null
      });
    });
    expect(screen.getByRole('link', { name: 'Community messages, 3 unread' })).toBeInTheDocument();

    // Marking one conversation read updates Navbar message badge cleanly without wiping Notifications
    act(() => {
      socketState.socket.fire('message:read', {
        readerId: 'user-1',
        senderId: 'peer-1',
        unreadCount: 1
      });
    });
    expect(await screen.findByRole('link', { name: 'Community messages, 1 unread' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();

    // Socket reconnect refreshes count from backend
    api.getUnreadMessageCount.mockResolvedValue({ unreadCount: 4 });
    act(() => {
      socketState.socket.fire('connect');
    });
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Community messages, 4 unread' })).toBeInTheDocument();
    });
  });
});
