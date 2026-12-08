import React, { useState, useEffect, useRef } from 'react';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import ReportForm from '../components/ReportForm';

export default function CommunityMessagingPage({ onOpenAuthModal }) {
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
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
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
        setSelectedUser((prev) => prev || (peers.length > 0 ? peers[0] : null));
      } catch (err) {
        setMessageError(err.message || 'Failed to load conversations.');
      } finally {
        setLoading(false);
      }
    };

    loadChats();
  }, [user]);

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
        <span className="material-symbols-outlined text-5xl text-[#006c48]">chat</span>
        <h2 className="text-xl font-bold font-display text-[#00261d]">Sign in to Access Community Messaging</h2>
        <p className="text-xs text-[#717975]">Connect directly with lenders and borrowers to coordinate pickups and equipment questions.</p>
        <button
          onClick={() => onOpenAuthModal && onOpenAuthModal('login')}
          className="px-6 py-2.5 rounded-full bg-[#006c48] text-white text-xs font-bold shadow-xs hover:bg-[#123c32] transition-colors"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-8 py-8 w-full flex flex-col gap-6 bg-[#FAFBF8]">
      
      {/* Top Toggle Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#e1ebe1]">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#00261d]">
            Community Hub & Messaging
          </h1>
          <p className="text-xs text-[#717975] mt-0.5">
            Peer communications stored in MongoDB • Signed in as: <strong>{user.name}</strong>
          </p>
          <p className={`mt-1 text-[11px] ${socketConnected ? 'text-[#006c48]' : 'text-[#717975]'}`} role="status">
            {socketConnected
              ? 'Real-time connection active'
              : socketError
                ? 'Real-time unavailable; messages use the REST fallback.'
                : 'Connecting to real-time messaging...'}
          </p>
        </div>

        <div className="inline-flex p-1 rounded-full bg-[#e6f1e7] border border-[#c0c8c4]/60">
          <button
            onClick={() => setActiveView('messaging')}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeView === 'messaging' ? 'bg-[#123c32] text-white shadow-2xs' : 'text-[#414845] hover:text-[#151e18]'
            }`}
          >
            <span className="material-symbols-outlined text-sm">chat</span>
            <span>Direct Messaging</span>
          </button>

          <button
            onClick={() => setActiveView('admin')}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeView === 'admin' ? 'bg-[#123c32] text-white shadow-2xs' : 'text-[#414845] hover:text-[#151e18]'
            }`}
          >
            <span className="material-symbols-outlined text-sm">verified_user</span>
            <span>Trust & Verification</span>
          </button>
        </div>
      </div>

      {(socketError || messageError) && (
        <p role="alert" className="rounded-xl bg-[#ffdad6] px-4 py-2 text-xs text-[#93000a]">
          {messageError || socketError}
        </p>
      )}

      {activeView === 'messaging' ? (
        /* MESSAGING SPLIT INTERFACE */
        <div className="grid grid-cols-1 md:grid-cols-12 bg-white rounded-3xl border border-[#dbe5dc] shadow-xs overflow-hidden h-[620px]">
          
          {/* Left Conversations Sidebar (4 cols) */}
          <aside className="md:col-span-4 border-r border-[#e1ebe1] flex flex-col h-full bg-[#FAFBF8]">
            <div className="p-4 border-b border-[#e1ebe1]">
              <span className="text-xs font-bold text-[#151e18] uppercase tracking-wider">
                Community Members ({conversations.length})
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#f2fcf2]">
              {loading ? (
                <div className="p-4 space-y-3">
                  <div className="h-12 bg-[#e6f1e7] rounded-xl animate-pulse"></div>
                  <div className="h-12 bg-[#e6f1e7] rounded-xl animate-pulse"></div>
                </div>
              ) : conversations.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#717975]">
                  <span className="material-symbols-outlined text-3xl mb-1 text-[#717975]">group</span>
                  <p className="font-bold text-[#151e18]">No other members yet</p>
                  <p className="mt-1">When new users register on BorrowHub, they will appear here for messaging.</p>
                </div>
              ) : (
                conversations.map((contact) => {
                  const initial = contact.name ? contact.name.charAt(0).toUpperCase() : 'U';
                  const isSelected = selectedUser?._id === contact._id;
                  return (
                    <button
                      key={contact._id}
                      onClick={() => setSelectedUser(contact)}
                      className={`w-full text-left p-4 flex items-center gap-3 transition-colors ${
                        isSelected ? 'bg-[#e6f1e7]' : 'hover:bg-[#ecf6ed]'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-full bg-[#123c32] text-white flex items-center justify-center font-bold text-sm overflow-hidden flex-shrink-0 border border-[#c0c8c4]">
                        {contact.avatar ? (
                          <img src={resolveImageUrl(contact.avatar)} alt={contact.name} className="w-full h-full object-cover" />
                        ) : (
                          <span>{initial}</span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-xs text-[#00261d] truncate">{contact.name}</h4>
                        <p className="text-[11px] text-[#006c48] font-semibold uppercase">{contact.role}</p>
                        {contact.conversation?.lastMessage && (
                          <p className="mt-1 truncate text-[10px] text-[#717975]">
                            {contact.conversation.lastMessage.text}
                          </p>
                        )}
                        {contact.location && (
                          <p className="text-[10px] text-[#717975] truncate">{contact.location}</p>
                        )}
                      </div>
                      {contact.conversation?.unreadCount > 0 && (
                        <span className="min-w-5 rounded-full bg-[#006c48] px-1.5 py-0.5 text-center text-[10px] font-bold text-white">
                          {contact.conversation.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Message Chat Window (8 cols) */}
          <main className="md:col-span-8 flex flex-col h-full">
            {selectedUser ? (
              <>
                {/* Active Chat Header */}
                <div className="p-4 border-b border-[#e1ebe1] bg-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#123c32] text-white flex items-center justify-center font-bold text-xs overflow-hidden border border-[#c0c8c4]">
                      {selectedUser.avatar ? (
                        <img src={resolveImageUrl(selectedUser.avatar)} alt={selectedUser.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{selectedUser.name ? selectedUser.name.charAt(0).toUpperCase() : 'U'}</span>
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[#00261d]">{selectedUser.name}</h3>
                      <p className="text-[11px] text-[#006c48] font-semibold">
                        {onlineUserIds.has(String(selectedUser._id)) ? 'Online' : (selectedUser.trustTier || 'Verified Member')}
                      </p>
                      <ReportForm targetType="user" targetId={selectedUser._id} />
                    </div>
                  </div>
                  {selectedUser.location && (
                    <span className="text-xs text-[#717975]">{selectedUser.location}</span>
                  )}
                </div>

                {/* Messages Stream */}
                <div ref={messagesContainerRef} className="flex-1 p-4 overflow-y-auto space-y-3 bg-[#FAFBF8]">
                  {hasOlderMessages && (
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={loadOlderMessages}
                        disabled={loadingOlder}
                        className="rounded-full px-3 py-1 text-[11px] font-semibold text-[#006c48] hover:bg-[#e6f1e7] disabled:opacity-50"
                      >
                        {loadingOlder ? 'Loading...' : 'Load older messages'}
                      </button>
                    </div>
                  )}
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-xs text-[#717975]">
                      <span className="material-symbols-outlined text-3xl mb-1 text-[#006c48]">chat_bubble_outline</span>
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
                                ? 'bg-[#123c32] text-white rounded-tr-none'
                                : 'bg-white border border-[#dbe5dc] text-[#151e18] rounded-tl-none shadow-2xs'
                            }`}
                          >
                            <p>{m.text}</p>
                            <span className={`text-[10px] block text-right mt-1 ${isMe ? 'text-[#7dfabf]' : 'text-[#717975]'}`}>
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
                    <p className="text-[11px] italic text-[#717975]" role="status">{selectedUser.name} is typing…</p>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Input Bar */}
                <form onSubmit={handleSend} className="p-3 bg-white border-t border-[#e1ebe1] flex items-center gap-2">
                  <input
                    type="text"
                    value={inputMessage}
                    onChange={(e) => handleTyping(e.target.value)}
                    placeholder={`Write a message to ${selectedUser.name}...`}
                    className="flex-1 bg-[#FAFBF8] border border-[#c0c8c4] rounded-full px-4 py-2.5 text-xs text-[#151e18] focus:outline-none focus:border-[#006c48]"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="w-10 h-10 rounded-full bg-[#006c48] hover:bg-[#123c32] text-white flex items-center justify-center transition-colors shadow-xs"
                  >
                    <span className="material-symbols-outlined text-sm">send</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[#717975]">
                {conversations.length > 0 ? 'Select a community member on the left to start messaging.' : 'No members available to message.'}
              </div>
            )}
          </main>
        </div>
      ) : (
        /* TRUST & VERIFICATION CONSOLE */
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-[#dbe5dc] shadow-xs space-y-4">
            <h2 className="font-display font-bold text-lg text-[#00261d] flex items-center gap-2">
              <span className="material-symbols-outlined text-[#006c48]">security</span>
              <span>Platform Trust, Underwriting & Verification</span>
            </h2>
            <p className="text-xs text-[#414845]">
              BorrowHub operates a peer guarantee backed by $15,000 underwriting per transaction.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-2xl bg-[#e6f1e7] border border-[#d5ebdd]">
                <span className="font-bold text-sm text-[#006c48] block">ID Verification</span>
                <span className="text-xs text-[#414845] mt-1 block">Community verification for active lenders and borrowers.</span>
              </div>
              <div className="p-4 rounded-2xl bg-[#e6f1e7] border border-[#d5ebdd]">
                <span className="font-bold text-sm text-[#006c48] block">Escrow Holds</span>
                <span className="text-xs text-[#414845] mt-1 block">Deposits are safely authorized in escrow and released upon equipment return.</span>
              </div>
              <div className="p-4 rounded-2xl bg-[#e6f1e7] border border-[#d5ebdd]">
                <span className="font-bold text-sm text-[#006c48] block">Dispute Moderation</span>
                <span className="text-xs text-[#414845] mt-1 block">Transparent resolution and condition checklists for equipment sharing.</span>
              </div>
            </div>
          </div>

        </div>
      )}

    </div>
  );
}
