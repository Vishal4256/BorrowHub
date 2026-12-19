import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { api } from '../services/api';
import { createMessagingSocket } from '../services/messagingSocket';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user, token, loading: authLoading, logout } = useAuth();
  const isVerifiedUser = user?.isEmailVerified === true;
  const userId = isVerifiedUser && user?._id ? String(user._id) : '';
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [onlineUserIds, setOnlineUserIds] = useState(() => new Set());
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const seenMessageIds = useRef(new Set());
  const unreadFetchSeqRef = useRef(0);
  const logoutRef = useRef(logout);

  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  const syncUnreadMessageCount = useCallback((nextCount) => {
    if (typeof nextCount !== 'number' || Number.isNaN(nextCount)) return;
    unreadFetchSeqRef.current += 1;
    setUnreadMessageCount(Math.max(0, nextCount));
  }, []);

  const refreshUnreadMessageCount = useCallback(async () => {
    const requestSeq = ++unreadFetchSeqRef.current;
    if (!userId) {
      setUnreadMessageCount(0);
      return 0;
    }
    const data = await api.getUnreadMessageCount();
    const nextCount = data.unreadCount || 0;
    if (requestSeq === unreadFetchSeqRef.current) {
      setUnreadMessageCount(nextCount);
    }
    return nextCount;
  }, [userId]);

  useEffect(() => {
    if (authLoading || !userId || !token) {
      setSocket(null);
      setConnected(false);
      setOnlineUserIds(new Set());
      unreadFetchSeqRef.current += 1;
      if (!userId) setUnreadMessageCount(0);
      return undefined;
    }

    const connection = createMessagingSocket(token);
    setSocket(connection);
    unreadFetchSeqRef.current += 1;
    setUnreadMessageCount(0);
    setOnlineUserIds(new Set());
    setError('');
    seenMessageIds.current.clear();

    const handleConnect = () => {
      setConnected(true);
      setError('');
      connection.emit('presence:sync', (response) => {
        if (response?.success) setOnlineUserIds(new Set(response.onlineUserIds || []));
      });
      refreshUnreadMessageCount().catch((err) => {
        setError(err.message || 'Unread message count is temporarily unavailable.');
      });
    };
    const handleDisconnect = () => setConnected(false);
    const handleConnectError = () => {
      setConnected(false);
      setError('Real-time connection is unavailable. Messaging will use the REST fallback.');
    };
    const handlePresence = ({ userId: changedUserId, online }) => {
      setOnlineUserIds((current) => {
        const next = new Set(current);
        if (online) next.add(String(changedUserId));
        else next.delete(String(changedUserId));
        return next;
      });
    };
    const handleMessage = (message) => {
      const recipientId = String(message.recipient?._id || message.recipient || '');
      if (recipientId !== userId || message.readAt) return;
      const id = String(message._id || message.clientMessageId || '');
      if (id && seenMessageIds.current.has(id)) return;
      if (id) seenMessageIds.current.add(id);
      unreadFetchSeqRef.current += 1;
      setUnreadMessageCount((count) => count + 1);
    };
    const handleMessageRead = (receipt) => {
      if (String(receipt.readerId) === userId) {
        if (typeof receipt.unreadCount === 'number') {
          syncUnreadMessageCount(receipt.unreadCount);
        } else {
          refreshUnreadMessageCount().catch((err) => {
            setError(err.message || 'Unread message count is temporarily unavailable.');
          });
        }
      }
    };
    const handleSessionRevoked = () => {
      setError('Your session expired or was revoked. Please sign in again.');
      logoutRef.current();
    };

    connection.on('connect', handleConnect);
    connection.on('disconnect', handleDisconnect);
    connection.on('connect_error', handleConnectError);
    connection.on('presence:update', handlePresence);
    connection.on('message:new', handleMessage);
    connection.on('message:read', handleMessageRead);
    connection.on('session:revoked', handleSessionRevoked);
    if (connection.connected) {
      handleConnect();
    } else {
      refreshUnreadMessageCount().catch((err) => {
        setError(err.message || 'Unread message count is temporarily unavailable.');
      });
    }

    return () => {
      connection.off('connect', handleConnect);
      connection.off('disconnect', handleDisconnect);
      connection.off('connect_error', handleConnectError);
      connection.off('presence:update', handlePresence);
      connection.off('message:new', handleMessage);
      connection.off('message:read', handleMessageRead);
      connection.off('session:revoked', handleSessionRevoked);
      connection.disconnect();
    };
  }, [authLoading, refreshUnreadMessageCount, syncUnreadMessageCount, token, userId]);

  const subscribe = useCallback((event, handler) => {
    if (!socket) return () => {};
    socket.on(event, handler);
    return () => socket.off(event, handler);
  }, [socket]);

  const value = useMemo(() => ({
    socket,
    connected,
    error,
    onlineUserIds,
    unreadMessageCount,
    refreshUnreadMessageCount,
    syncUnreadMessageCount,
    subscribe
  }), [
    socket,
    connected,
    error,
    onlineUserIds,
    unreadMessageCount,
    refreshUnreadMessageCount,
    syncUnreadMessageCount,
    subscribe
  ]);

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const context = useContext(SocketContext);
  if (!context) throw new Error('useSocket must be used within a SocketProvider');
  return context;
}

export function useOptionalSocket() {
  return useContext(SocketContext);
}
