import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CommunityMessagingPage from '../pages/CommunityMessagingPage';
import { api } from '../services/api';

const mocks = vi.hoisted(() => {
  const state = {
    user: null,
    socket: null,
    refreshUnreadMessageCount: vi.fn()
  };
  state.subscribe = (event, handler) => {
    state.socket?.on(event, handler);
    return () => state.socket?.off(event, handler);
  };
  return state;
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mocks.user })
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({
    socket: mocks.socket,
    connected: Boolean(mocks.socket?.connected),
    error: '',
    onlineUserIds: new Set(),
    refreshUnreadMessageCount: mocks.refreshUnreadMessageCount,
    subscribe: mocks.subscribe
  })
}));

function makeSocket(connected = true) {
  const listeners = new Map();
  const socket = {
    connected,
    on: vi.fn((event, callback) => listeners.set(event, callback)),
    off: vi.fn((event) => listeners.delete(event)),
    disconnect: vi.fn(),
    timeout: vi.fn(() => socket),
    emit: vi.fn((event, data, callback) => {
      if (event === 'conversation:join') {
        callback?.({ success: true });
      } else if (event === 'message:send') {
        const message = {
          _id: 'sent-message-1',
          sender: { _id: 'user-1' },
          recipient: { _id: 'peer-1' },
          text: data.text,
          createdAt: '2026-06-01T10:01:00.000Z'
        };
        listeners.get('message:new')?.(message);
        callback?.(null, { success: true, message });
      }
    }),
    fire: (event, data) => listeners.get(event)?.(data)
  };
  return socket;
}

describe('CommunityMessagingPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.user = { _id: 'user-1', name: 'Borrower User' };
    mocks.socket = makeSocket();
    vi.spyOn(api, 'getUsers').mockResolvedValue([
      { _id: 'user-1', name: 'Borrower User' },
      { _id: 'peer-1', name: 'Lender User', role: 'lender' }
    ]);
    vi.spyOn(api, 'getConversations').mockResolvedValue({ conversations: [] });
    vi.spyOn(api, 'getMessages').mockResolvedValue([]);
    vi.spyOn(api, 'sendMessage').mockResolvedValue({
      _id: 'rest-message-1',
      sender: { _id: 'user-1' },
      recipient: { _id: 'peer-1' },
      text: 'Stored over HTTP.',
      createdAt: '2026-06-01T10:02:00.000Z'
    });
  });

  it('joins the selected private chat and renders live messages', async () => {
    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    expect(await screen.findByPlaceholderText('Write a message to Lender User...')).toBeInTheDocument();
    expect(mocks.socket.emit).toHaveBeenCalledWith(
      'conversation:join',
      { recipientId: 'peer-1', bookingId: undefined },
      expect.any(Function)
    );
    expect(screen.getByText('Real-time connection active')).toBeInTheDocument();

    const incoming = {
      _id: 'incoming-message-1',
      sender: { _id: 'peer-1' },
      recipient: { _id: 'user-1' },
      text: 'A new live message.',
      createdAt: '2026-06-01T10:00:00.000Z'
    };
    act(() => mocks.socket.fire('message:new', incoming));
    expect(await screen.findByText('A new live message.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Write a message to Lender User...'), {
      target: { value: 'Reply in real time.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText('Reply in real time.')).toBeInTheDocument();
    expect(mocks.socket.emit).toHaveBeenCalledWith(
      'message:send',
      expect.objectContaining({ recipientId: 'peer-1', text: 'Reply in real time.' }),
      expect.any(Function)
    );
    expect(api.sendMessage).not.toHaveBeenCalled();
  });

  it('falls back to the persistent HTTP API when Socket.IO is disconnected', async () => {
    mocks.socket = makeSocket(false);

    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    fireEvent.change(await screen.findByPlaceholderText('Write a message to Lender User...'), {
      target: { value: 'Stored over HTTP.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => {
      expect(api.sendMessage).toHaveBeenCalledWith({
        recipientId: 'peer-1',
        text: 'Stored over HTTP.',
        clientMessageId: expect.any(String)
      });
    });
    expect(await screen.findByText('Stored over HTTP.')).toBeInTheDocument();
  });
});
