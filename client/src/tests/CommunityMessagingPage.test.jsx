import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CommunityMessagingPage from '../pages/CommunityMessagingPage';
import { api } from '../services/api';

const mocks = vi.hoisted(() => {
  const state = {
    user: null,
    socket: null,
    refreshUnreadMessageCount: vi.fn().mockResolvedValue(0),
    syncUnreadMessageCount: vi.fn()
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
    onlineUserIds: new Set(['peer-1']),
    refreshUnreadMessageCount: mocks.refreshUnreadMessageCount,
    syncUnreadMessageCount: mocks.syncUnreadMessageCount,
    subscribe: mocks.subscribe
  })
}));

function makeSocket(connected = true) {
  const listeners = new Map();
  const socket = {
    connected,
    on: vi.fn((event, callback) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(callback);
    }),
    off: vi.fn((event, callback) => {
      if (!listeners.has(event)) return;
      if (callback) listeners.get(event).delete(callback);
      else listeners.delete(event);
    }),
    disconnect: vi.fn(),
    timeout: vi.fn(() => socket),
    emit: vi.fn((event, data, callback) => {
      if (event === 'conversation:join') {
        callback?.({ success: true });
      } else if (event === 'message:send') {
        const message = {
          _id: 'sent-message-1',
          sender: { _id: 'user-1', name: 'Borrower User' },
          recipient: { _id: data.recipientId, name: 'Peer User' },
          clientMessageId: data.clientMessageId,
          text: data.text,
          createdAt: '2026-06-01T10:01:00.000Z'
        };
        listeners.get('message:new')?.forEach((fn) => fn(message));
        callback?.(null, { success: true, message });
      }
    }),
    fire: (event, data) => listeners.get(event)?.forEach((fn) => fn(data)),
    listenerCount: (event) => listeners.get(event)?.size || 0
  };
  return socket;
}

describe('CommunityMessagingPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.innerWidth = 1024;
    mocks.user = { _id: 'user-1', name: 'Borrower User' };
    mocks.socket = makeSocket();
    mocks.refreshUnreadMessageCount.mockReset().mockResolvedValue(0);
    mocks.syncUnreadMessageCount.mockReset();

    vi.spyOn(api, 'getUsers').mockResolvedValue([
      { _id: 'user-1', name: 'Borrower User', role: 'borrower' },
      { _id: 'peer-1', name: 'Lender User', role: 'lender' },
      { _id: 'peer-2', name: 'Second Peer', role: 'lender' }
    ]);
    vi.spyOn(api, 'getConversations').mockResolvedValue({ conversations: [] });
    vi.spyOn(api, 'getMessages').mockResolvedValue([]);
    vi.spyOn(api, 'markConversationRead').mockResolvedValue({
      success: true,
      modifiedCount: 1,
      unreadCount: 0
    });
    vi.spyOn(api, 'sendMessage').mockResolvedValue({
      _id: 'rest-message-1',
      sender: { _id: 'user-1' },
      recipient: { _id: 'peer-1' },
      text: 'Stored over HTTP.',
      createdAt: '2026-06-01T10:02:00.000Z'
    });
  });

  it('joins the selected private chat, deduplicates socket messages, and updates read receipts', async () => {
    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    expect(await screen.findByPlaceholderText('Write a message to Lender User...')).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.socket.emit).toHaveBeenCalledWith(
        'conversation:join',
        { recipientId: 'peer-1', bookingId: undefined },
        expect.any(Function)
      );
    });
    expect(screen.getByText('Real-time connection active')).toBeInTheDocument();

    const incoming = {
      _id: 'incoming-message-1',
      sender: { _id: 'peer-1', name: 'Lender User' },
      recipient: { _id: 'user-1', name: 'Borrower User' },
      text: 'A new live message.',
      createdAt: '2026-06-01T10:00:00.000Z'
    };
    act(() => mocks.socket.fire('message:new', incoming));
    act(() => mocks.socket.fire('message:new', incoming));
    const scrollContainer = screen.getByTestId('messages-scroll-container');
    await waitFor(() => {
      expect(within(scrollContainer).getAllByText('A new live message.')).toHaveLength(1);
    });

    fireEvent.change(screen.getByPlaceholderText('Write a message to Lender User...'), {
      target: { value: 'Reply in real time.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => {
      expect(within(scrollContainer).getAllByText('Reply in real time.')).toHaveLength(1);
    });
    expect(screen.getByText(/· Sent$/)).toBeInTheDocument();
    expect(api.sendMessage).not.toHaveBeenCalled();

    act(() =>
      mocks.socket.fire('message:read', {
        readerId: 'peer-1',
        senderId: 'user-1',
        readAt: '2026-06-01T10:05:00.000Z'
      })
    );
    expect(await screen.findByText(/· Read$/)).toBeInTheDocument();
  });

  it('falls back to the persistent HTTP API when Socket.IO is disconnected and disables button while sending', async () => {
    mocks.socket = makeSocket(false);
    let resolveSend;
    api.sendMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        })
    );

    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText('Write a message to Lender User...');
    fireEvent.change(input, { target: { value: 'Stored over HTTP.' } });
    const submitBtn = screen.getByRole('button', { name: 'Send message' });
    fireEvent.click(submitBtn);
    expect(submitBtn).toBeDisabled();

    // Duplicate click while in-flight must not trigger a second HTTP send
    fireEvent.click(submitBtn);
    expect(api.sendMessage).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSend({
        _id: 'rest-message-1',
        sender: { _id: 'user-1' },
        recipient: { _id: 'peer-1' },
        text: 'Stored over HTTP.',
        createdAt: '2026-06-01T10:02:00.000Z'
      });
    });

    await waitFor(() => {
      expect(api.sendMessage).toHaveBeenCalledWith({
        recipientId: 'peer-1',
        text: 'Stored over HTTP.',
        clientMessageId: expect.any(String)
      });
    });
    expect(await screen.findByText('Stored over HTTP.')).toBeInTheDocument();
  });

  it('switches conversations without page scroll jumps, tracks independent unread badges, and cleans up listeners', async () => {
    const windowScrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    api.getConversations.mockResolvedValue({
      conversations: [
        {
          user: { _id: 'peer-1', name: 'Lender User', role: 'lender' },
          bookingId: null,
          lastMessage: { _id: 'm1', sender: 'peer-1', recipient: 'user-1', text: 'From Lender', createdAt: '2026-06-01T09:00:00.000Z' },
          unreadCount: 0,
          updatedAt: '2026-06-01T09:00:00.000Z'
        },
        {
          user: { _id: 'peer-2', name: 'Second Peer', role: 'lender' },
          bookingId: null,
          lastMessage: { _id: 'm2', sender: 'peer-2', recipient: 'user-1', text: 'Unread hello', createdAt: '2026-06-01T08:00:00.000Z' },
          unreadCount: 2,
          updatedAt: '2026-06-01T08:00:00.000Z'
        }
      ]
    });

    api.getMessages.mockImplementation(async (withUser) => {
      if (withUser === 'peer-1') {
        return [
          { _id: 'm1', sender: { _id: 'peer-1' }, recipient: { _id: 'user-1' }, text: 'Message in thread 1', createdAt: '2026-06-01T09:00:00.000Z', readAt: '2026-06-01T09:01:00.000Z' }
        ];
      }
      return [
        { _id: 'm2', sender: { _id: 'peer-2' }, recipient: { _id: 'user-1' }, text: 'Message in thread 2', createdAt: '2026-06-01T08:00:00.000Z', readAt: null }
      ];
    });

    const { unmount } = render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Message in thread 1')).toBeInTheDocument();
    expect(screen.getByLabelText('2 unread messages')).toBeInTheDocument();

    // Receive live message from Second Peer while viewing Lender User -> badge increments 2 -> 3
    act(() =>
      mocks.socket.fire('message:new', {
        _id: 'm3',
        sender: { _id: 'peer-2', name: 'Second Peer' },
        recipient: { _id: 'user-1', name: 'Borrower User' },
        text: 'Live unread ping',
        createdAt: '2026-06-01T10:10:00.000Z'
      })
    );
    expect(await screen.findByLabelText('3 unread messages')).toBeInTheDocument();

    // Click Second Peer -> switches conversation, marks ONLY peer-2 read, no window.scrollTo / scrollIntoView
    const secondPeerButton = screen.getByRole('button', { name: /Second Peer/i });
    fireEvent.click(secondPeerButton);

    expect(await screen.findByText('Message in thread 2')).toBeInTheDocument();
    expect(screen.queryByText('Message in thread 1')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.markConversationRead).toHaveBeenCalledTimes(1);
      expect(api.markConversationRead).toHaveBeenCalledWith('peer-2', undefined);
      expect(mocks.syncUnreadMessageCount).toHaveBeenCalledWith(0);
    });
    expect(screen.queryByLabelText(/unread messages?/i)).not.toBeInTheDocument();
    expect(windowScrollSpy).not.toHaveBeenCalled();
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();

    // Unmount cleans up socket listeners & leaves room
    expect(mocks.socket.listenerCount('message:new')).toBe(1);
    unmount();
    expect(mocks.socket.listenerCount('message:new')).toBe(0);
    expect(mocks.socket.emit).toHaveBeenCalledWith('conversation:leave');
  });

  it('shows New Messages pill when user is scrolled up instead of forcing container scroll', async () => {
    api.getMessages.mockResolvedValue([
      { _id: 'm1', sender: { _id: 'peer-1' }, recipient: { _id: 'user-1' }, text: 'Older message', createdAt: '2026-06-01T09:00:00.000Z', readAt: '2026-06-01T09:01:00.000Z' }
    ]);

    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Older message')).toBeInTheDocument();
    const scrollBox = screen.getByTestId('messages-scroll-container');
    Object.defineProperty(scrollBox, 'scrollHeight', { value: 800, configurable: true });
    Object.defineProperty(scrollBox, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollBox, 'scrollTop', { value: 50, writable: true, configurable: true });

    fireEvent.scroll(scrollBox);

    act(() =>
      mocks.socket.fire('message:new', {
        _id: 'm-live-up',
        sender: { _id: 'peer-1', name: 'Lender User' },
        recipient: { _id: 'user-1', name: 'Borrower User' },
        text: 'Arrived while reading history',
        createdAt: '2026-06-01T10:15:00.000Z'
      })
    );

    const newMsgButton = await screen.findByRole('button', { name: /1 new message/i });
    expect(newMsgButton).toBeInTheDocument();
    expect(scrollBox.scrollTop).toBe(50);

    fireEvent.click(newMsgButton);
    expect(scrollBox.scrollTop).toBe(800);
    expect(screen.queryByRole('button', { name: /new message/i })).not.toBeInTheDocument();
  });

  it('supports mobile member list -> conversation -> back navigation without auto-clearing unread', async () => {
    window.innerWidth = 375;
    api.getConversations.mockResolvedValue({
      conversations: [
        {
          user: { _id: 'peer-1', name: 'Lender User', role: 'lender' },
          bookingId: null,
          lastMessage: { _id: 'm1', sender: 'peer-1', recipient: 'user-1', text: 'Mobile unread', createdAt: '2026-06-01T09:00:00.000Z' },
          unreadCount: 1,
          updatedAt: '2026-06-01T09:00:00.000Z'
        }
      ]
    });
    api.getMessages.mockResolvedValue([
      { _id: 'm1', sender: { _id: 'peer-1' }, recipient: { _id: 'user-1' }, text: 'Mobile unread', createdAt: '2026-06-01T09:00:00.000Z', readAt: null }
    ]);

    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    const peerBtn = await screen.findByRole('button', { name: /Lender User/i });
    expect(within(peerBtn).getByText('1')).toBeInTheDocument();
    expect(api.markConversationRead).not.toHaveBeenCalled();

    fireEvent.click(peerBtn);
    await waitFor(() => {
      expect(api.markConversationRead).toHaveBeenCalledWith('peer-1', undefined);
    });

    const backBtn = await screen.findByRole('button', { name: 'Back to members list' });
    fireEvent.click(backBtn);
    expect(within(screen.getByRole('button', { name: /Lender User/i })).queryByText('1')).not.toBeInTheDocument();
  });
});
