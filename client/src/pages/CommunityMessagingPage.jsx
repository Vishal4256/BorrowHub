import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import ReportForm from '../components/ReportForm';

export default function CommunityMessagingPage({ onOpenAuthModal }) {
  const [searchParams] = useSearchParams();
  const targetUserId = searchParams.get('withUser');
  const { user } = useAuth();
  const {
    socket,
    connected: socketConnected,
    error: socketError,
    onlineUserIds,
    refreshUnreadMessageCount,
    subscribe
  } = useSocket();
  const [activeView, setActiveView] = useState('messaging'); // 'messaging' | 'admin'
  const [conversations, setConversations] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [sendError, setSendError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [messageError, setMessageError] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const selectedUserRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const typingTimerRef = useRef(null);
  const pageRef = useRef(1);
  const preserveScrollHeightRef = useRef(null);
  const userId = user?._id;

  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);

  useEffect(() => {
    const loadChats = async () => {
      if (!user) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        const [users, conversationData] = await Promise.all([
          api.getUsers(),
          api.getConversations()
        ]);
        const conversationsByUser = new Map(
          (conversationData.conversations || []).map((conversation) => [
            String(conversation.user._id),
            conversation
          ])
        );
        const peers = users
          .filter((u) => String(u._id) !== String(user._id))
          .map((peer) => ({ ...peer, conversation: conversationsByUser.get(String(peer._id)) }))
          .sort((a, b) => new Date(b.conversation?.updatedAt || 0) - new Date(a.conversation?.updatedAt || 0));
        setConversations(peers);
        const requestedPeer = targetUserId ? peers.find((u) => u._id === targetUserId) : null;
        if (requestedPeer) {
          setSelectedUser(requestedPeer);
          setMobileThreadOpen(true);
        } else {
          setSelectedUser((prev) => prev || (peers.length > 0 ? peers[0] : null));
        }
      } catch (err) {
        setMessageError(err.message || 'Failed to load conversations.');
      } finally {
        setLoading(false);
      }
    };

    loadChats();
  }, [user, targetUserId]);

  useEffect(() => {
    if (!socket?.connected || !selectedUser) return;
    const bookingId = selectedUser.conversation?.bookingId || undefined;
    socket.emit('conversation:join', { recipientId: selectedUser._id, bookingId }, (response) => {
      if (response?.success) {
        setMessageError('');
        socket.emit('message:read', () => {});
        api.getMessages(selectedUser._id, bookingId, { page: 1, limit: 50 })
          .then((latest) => {
            setMessages((current) => {
              const byId = new Map(current.map((message) => [String(message._id), message]));
              latest.forEach((message) => byId.set(String(message._id), message));
              return [...byId.values()].sort(
                (first, second) => new Date(first.createdAt) - new Date(second.createdAt)
              );
            });
          })
          .catch((err) => setMessageError(err.message || 'Could not sync recent messages.'));
      } else {
        setMessageError(response?.error || 'Could not join this conversation.');
      }
    });
  }, [selectedUser, socket, socketConnected]);

  useEffect(() => {
    let active = true;
    const loadMessages = async () => {
      if (!selectedUser || !user) return;
      try {
        setMessageError('');
        pageRef.current = 1;
        const msgs = await api.getMessages(
          selectedUser._id,
          selectedUser.conversation?.bookingId,
          { page: 1, limit: 50 }
        );
        if (active) {
          setMessages(msgs);
          setHasOlderMessages(msgs.length === 50);
          if (selectedUser.conversation?.unreadCount) {
            await api.markConversationRead(selectedUser._id, selectedUser.conversation.bookingId);
            await refreshUnreadMessageCount();
          }
        }
      } catch (err) {
        if (active) setMessageError(err.message || 'Failed to load messages.');
      }
    };

    setMessages([]);
    loadMessages();
    return () => {
      active = false;
    };
  }, [refreshUnreadMessageCount, selectedUser, user]);

  useEffect(() => {
    const unsubscribeMessage = subscribe('message:new', (message) => {
      const peer = selectedUserRef.current;
      if (!peer) return;
      const senderId = String(message.sender?._id || message.sender || '');
      const recipientId = String(message.recipient?._id || message.recipient || '');
      const otherUserId = senderId === String(userId) ? recipientId : senderId;
      if (otherUserId !== String(peer._id)) return;
      setMessages((current) => (
        current.some((existing) => (
          String(existing._id) === String(message._id) ||
          (message.clientMessageId && existing.clientMessageId === message.clientMessageId)
        ))
          ? current
          : [...current, message]
      ));
      if (recipientId === String(userId)) {
        socket?.emit('message:read', () => {});
        api.markConversationRead(peer._id, peer.conversation?.bookingId)
          .then(refreshUnreadMessageCount)
          .catch((err) => setMessageError(err.message || 'Could not mark messages as read.'));
      }
    });
    const unsubscribeTyping = subscribe('typing:update', (data) => {
      if (String(data.userId) === String(selectedUserRef.current?._id)) {
        setIsTyping(Boolean(data.isTyping));
      }
    });
    const unsubscribeRead = subscribe('message:read', (receipt) => {
      if (String(receipt.readerId) === String(selectedUserRef.current?._id)) {
        setMessages((current) => current.map((message) => (
          String(message.sender?._id || message.sender) === String(userId) && !message.readAt
            ? { ...message, readAt: receipt.readAt }
            : message
        )));
      }
    });
    return () => {
      unsubscribeMessage();
      unsubscribeTyping();
      unsubscribeRead();
      window.clearTimeout(typingTimerRef.current);
    };
  }, [refreshUnreadMessageCount, socket, subscribe, userId]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    if (preserveScrollHeightRef.current !== null) {
      container.scrollTop = container.scrollHeight - preserveScrollHeightRef.current;
      preserveScrollHeightRef.current = null;
    } else {
      messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [messages]);

  const loadOlderMessages = async () => {
    if (!selectedUser || loadingOlder || !hasOlderMessages) return;
    setLoadingOlder(true);
    try {
      const nextPage = pageRef.current + 1;
      const older = await api.getMessages(
        selectedUser._id,
        selectedUser.conversation?.bookingId,
        { page: nextPage, limit: 50 }
      );
      preserveScrollHeightRef.current = messagesContainerRef.current?.scrollHeight || 0;
      setMessages((current) => [...older, ...current]);
      pageRef.current = nextPage;
      setHasOlderMessages(older.length === 50);
    } catch (err) {
      setMessageError(err.message || 'Could not load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!inputMessage.trim() || !selectedUser) return;

    const textToSend = inputMessage.trim();
    setInputMessage('');
    setSendError(null);

    const clientMessageId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    const appendMessage = (message) => {
      setMessages((current) => (
        current.some((existing) => (
          String(existing._id) === String(message._id) ||
          (message.clientMessageId && existing.clientMessageId === message.clientMessageId)
        ))
          ? current
          : [...current, message]
      ));
    };

    if (socket?.connected) {
      socket.timeout(10000).emit(
        'message:send',
        {
          recipientId: selectedUser._id,
          text: textToSend,
          clientMessageId,
          ...(selectedUser.conversation?.bookingId ? { bookingId: selectedUser.conversation.bookingId } : {})
        },
        (timeoutError, response) => {
          if (timeoutError || !response?.success) {
            setInputMessage(textToSend);
            setMessageError(response?.error || 'Real-time send failed. Please try again.');
            return;
          }
          appendMessage(response.message);
        }
      );
      return;
    }

    try {
      const savedMsg = await api.sendMessage({
        recipientId: selectedUser._id,
        text: textToSend,
        clientMessageId,
        ...(selectedUser.conversation?.bookingId ? { bookingId: selectedUser.conversation.bookingId } : {})
      });
      appendMessage(savedMsg);
    } catch (err) {
      setInputMessage(textToSend);
      setMessageError(err.message || 'Failed to send message.');
      setSendError(err.message || 'Failed to send message.');
    }
  };

  const handleTyping = (value) => {
    setInputMessage(value);
    if (!socket?.connected || !selectedUser) return;
    socket.emit('typing:set', { recipientId: selectedUser._id, isTyping: true });
    window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      socket.emit('typing:set', { recipientId: selectedUser._id, isTyping: false });
    }, 1200);
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-primary-soft text-primary-container flex items-center justify-center">
          <span className="material-symbols-outlined text-3xl">chat</span>
        </div>
        <h2 className="text-xl font-bold font-display text-on-surface">Sign in to Access Community Messaging</h2>
        <p className="text-xs text-on-surface-variant">Connect directly with lenders and borrowers to coordinate pickups and equipment questions.</p>
        <button
          type="button"
          onClick={() => onOpenAuthModal && onOpenAuthModal('login')}
          className="px-6 py-3 rounded-xl bg-primary text-on-primary text-xs font-bold shadow-xs hover:bg-primary-container transition-colors cursor-pointer"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-6">
      
      {/* Top Toggle Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-outline-variant">
        <div>
          <h1 className="text-2xl font-display font-bold text-on-surface">
            Community Hub & Messaging
          </h1>
          <p className="text-xs text-on-surface-variant mt-0.5">
            Peer communications stored in MongoDB • Signed in as: <strong className="text-on-surface">{user.name}</strong>
          </p>
          <p className={`mt-1 text-[11px] ${socketConnected ? 'text-primary' : 'text-on-surface-variant'}`} role="status">
            {socketConnected
              ? 'Real-time connection active'
              : socketError
                ? 'Real-time unavailable; messages use the REST fallback.'
                : 'Connecting to real-time messaging...'}
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-surface-container-low border border-outline-variant w-fit">
          <button
            type="button"
            onClick={() => setActiveView('messaging')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeView === 'messaging' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-sm">chat</span>
            <span>Direct Messaging</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('admin')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeView === 'admin' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-sm">verified_user</span>
            <span>Trust & Verification</span>
          </button>
        </div>
      </div>

      {(socketError || messageError) && (
        <p role="alert" className="rounded-xl bg-error-container px-4 py-2 text-xs text-on-error-container">
          {messageError || socketError}
        </p>
      )}

      {activeView === 'messaging' ? (
        <div className="grid grid-cols-1 md:grid-cols-12 bg-surface-bright rounded-2xl border border-outline-variant shadow-2xs overflow-hidden h-[560px] md:h-[620px]">
          
          {/* Left Conversations Sidebar */}
          <aside className={`${mobileThreadOpen ? 'hidden md:flex' : 'flex'} md:col-span-4 border-r border-outline-variant flex-col h-full bg-background`}>
            <div className="p-4 border-b border-outline-variant">
              <span className="text-xs font-bold text-on-surface uppercase tracking-wider">
                Community Members ({conversations.length})
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-surface-container-low">
              {loading ? (
                <div className="p-4 space-y-3">
                  <div className="h-12 bg-primary-soft rounded-xl animate-pulse" />
                  <div className="h-12 bg-primary-soft rounded-xl animate-pulse" />
                </div>
              ) : conversations.length === 0 ? (
                <div className="p-8 text-center text-xs text-on-surface-variant">
                  <span className="material-symbols-outlined text-3xl mb-1 text-on-surface-variant">group</span>
                  <p className="font-bold text-on-surface">No other members yet</p>
                  <p className="mt-1">When new users register on BorrowHub, they will appear here for messaging.</p>
                </div>
              ) : (
                conversations.map((contact) => {
                  const initial = contact.name ? contact.name.charAt(0).toUpperCase() : 'U';
                  const isSelected = selectedUser?._id === contact._id;
                  return (
                    <button
                      key={contact._id}
                      type="button"
                      onClick={() => {
                        setSelectedUser(contact);
                        setMobileThreadOpen(true);
                      }}
                      className={`w-full text-left p-4 flex items-center gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-primary-soft' : 'hover:bg-surface-container-low'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-sm overflow-hidden flex-shrink-0">
                        {contact.avatar ? (
                          <img src={resolveImageUrl(contact.avatar)} alt={contact.name} className="w-full h-full object-cover" />
                        ) : (
                          <span>{initial}</span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-xs text-on-surface truncate">{contact.name}</h4>
                        <p className="text-[11px] text-primary-container font-semibold uppercase">{contact.role}</p>
                        {contact.conversation?.lastMessage && (
                          <p className="mt-1 truncate text-[10px] text-on-surface-variant">
                            {contact.conversation.lastMessage.text}
                          </p>
                        )}
                        {contact.location && (
                          <p className="text-[10px] text-on-surface-variant truncate">{contact.location}</p>
                        )}
                      </div>
                      {contact.conversation?.unreadCount > 0 && (
                        <span className="min-w-5 rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-bold text-on-primary">
                          {contact.conversation.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Message Chat Window */}
          <main className={`${mobileThreadOpen ? 'flex' : 'hidden md:flex'} md:col-span-8 flex-col h-full`}>
            {selectedUser ? (
              <>
                <div className="p-4 border-b border-outline-variant bg-surface-bright flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileThreadOpen(false)}
                      aria-label="Back to members list"
                      className="md:hidden p-1.5 rounded-lg hover:bg-surface-container-low text-on-surface-variant"
                    >
                      <span className="material-symbols-outlined text-[20px]">arrow_back</span>
                    </button>
                    <div className="w-9 h-9 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-xs overflow-hidden flex-shrink-0">
                      {selectedUser.avatar ? (
                        <img src={resolveImageUrl(selectedUser.avatar)} alt={selectedUser.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{selectedUser.name ? selectedUser.name.charAt(0).toUpperCase() : 'U'}</span>
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-on-surface truncate">{selectedUser.name}</h3>
                      <p className="text-[11px] text-primary-container font-semibold">
                        {onlineUserIds.has(String(selectedUser._id)) ? 'Online' : (selectedUser.trustTier || 'Verified Member')}
                      </p>
                      <ReportForm targetType="user" targetId={selectedUser._id} />
                    </div>
                  </div>
                  {selectedUser.location && (
                    <span className="text-xs text-on-surface-variant truncate max-w-[160px]">{selectedUser.location}</span>
                  )}
                </div>

                {/* Messages Stream */}
                <div ref={messagesContainerRef} className="flex-1 p-4 overflow-y-auto space-y-3 bg-background">
                  {hasOlderMessages && (
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={loadOlderMessages}
                        disabled={loadingOlder}
                        className="rounded-full px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary-soft disabled:opacity-50"
                      >
                        {loadingOlder ? 'Loading...' : 'Load older messages'}
                      </button>
                    </div>
                  )}
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-xs text-on-surface-variant text-center px-4">
                      <span className="material-symbols-outlined text-3xl mb-1 text-primary-container">chat_bubble_outline</span>
                      <p>Start a conversation with {selectedUser.name} about equipment coordination.</p>
                    </div>
                  ) : (
                    messages.map((m) => {
                      const isMe = m.sender?._id === user._id || m.sender === user._id;
                      return (
                        <div key={m._id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`max-w-xs md:max-w-md p-3 rounded-2xl text-xs leading-relaxed ${
                              isMe
                                ? 'bg-primary text-on-primary rounded-tr-none'
                                : 'bg-surface-bright border border-outline-variant text-on-surface rounded-tl-none shadow-2xs'
                            }`}
                          >
                            <p>{m.text}</p>
                            <span className={`text-[10px] block text-right mt-1 ${isMe ? 'text-primary-soft/80' : 'text-on-surface-variant'}`}>
                              {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              {isMe && m.readAt ? ' · Read' : ''}
                            </span>
                            {!isMe && <ReportForm targetType="message" targetId={m._id} />}
                          </div>
                        </div>
                      );
                    })
                  )}
                  {isTyping && (
                    <p className="text-[11px] italic text-on-surface-variant" role="status">{selectedUser.name} is typing…</p>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form onSubmit={handleSend} className="p-3 bg-surface-bright border-t border-outline-variant space-y-2">
                  {sendError && (
                    <p role="alert" className="text-[11px] text-error font-medium px-1">
                      {sendError}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={inputMessage}
                    onChange={(e) => handleTyping(e.target.value)}
                    placeholder={`Write a message to ${selectedUser.name}...`}
                    aria-label={`Write a message to ${selectedUser.name}`}
                    className="flex-1 bg-background border border-outline-variant rounded-xl px-4 py-2.5 text-xs text-on-surface focus:outline-none focus:border-primary-container"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="w-10 h-10 rounded-xl bg-primary-container hover:bg-primary text-on-primary flex items-center justify-center transition-colors cursor-pointer flex-shrink-0"
                  >
                    <span className="material-symbols-outlined text-sm">send</span>
                  </button>
                  </div>
                </form>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-on-surface-variant">
                {conversations.length > 0 ? 'Select a community member to start messaging.' : 'No members available to message.'}
              </div>
            )}
          </main>
        </div>
      ) : (
        <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-4">
          <h2 className="font-display font-bold text-lg text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary-container">security</span>
            <span>Platform Trust, Escrow Workflow & Privacy</span>
          </h2>
          <p className="text-xs text-on-surface-variant">
            BorrowHub protects peer sharing through authenticated accounts, private messaging isolation, approval-gated locker PINs, and simulated escrow workflows.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-primary-soft border border-primary-container/20">
              <span className="font-bold text-sm text-primary block">Account Verification</span>
              <span className="text-xs text-on-surface-variant mt-1 block">JWT-protected sessions and role checks for lenders and borrowers.</span>
            </div>
            <div className="p-4 rounded-xl bg-primary-soft border border-primary-container/20">
              <span className="font-bold text-sm text-primary block">Simulated Escrow Holds</span>
              <span className="text-xs text-on-surface-variant mt-1 block">Deposits are tracked on booking records and released upon confirmed return.</span>
            </div>
            <div className="p-4 rounded-xl bg-primary-soft border border-primary-container/20">
              <span className="font-bold text-sm text-primary block">Private Messaging</span>
              <span className="text-xs text-on-surface-variant mt-1 block">Conversations are accessible only to the sender and recipient.</span>
            </div>
          </div>

        </div>
      )}
    </div>
  );
}
