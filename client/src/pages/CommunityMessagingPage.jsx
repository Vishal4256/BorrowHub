import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import ReportForm from '../components/ReportForm';
import { formatCurrency } from '../utils/formatCurrency';

const AGENT_LABELS = {
  borrower_agent: { label: 'Borrower AI Agent', tone: 'bg-secondary-container/40 text-secondary border-secondary/20' },
  lender_agent: { label: 'Lender AI Agent', tone: 'bg-primary-soft text-primary-container border-primary-container/25' },
  orchestrator: { label: 'BorrowHub Orchestrator', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};

function resolveAgentBadge(message) {
  const identity = message?.agentIdentity;
  if (!identity) return null;

  const actorType =
    typeof identity === 'string'
      ? identity
      : typeof identity.actorType === 'string'
        ? identity.actorType
        : '';

  if (!actorType || actorType === 'human') return null;

  const base = AGENT_LABELS[actorType];
  const rawLabel = typeof identity === 'object' ? String(identity.agentLabel || '').trim() : '';
  if (!base && !rawLabel) return null;

  const offerMode = message?.offer && typeof message.offer === 'object' ? message.offer.dispatchMode : '';
  const dispatchMode = (typeof identity === 'object' ? identity.dispatchMode : '') || offerMode || '';

  return {
    actorType,
    label: rawLabel || base.label,
    tone: base?.tone || 'bg-primary-soft text-primary-container border-primary-container/25',
    dispatchMode: dispatchMode && dispatchMode !== 'human' ? dispatchMode : ''
  };
}

function isMobileScreen() {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

function getParticipantId(participant) {
  if (!participant) return '';
  if (typeof participant === 'string') return participant;
  return String(participant._id || participant.id || '');
}

function mergeMessages(existing, incoming) {
  const byKey = new Map();
  for (const item of [...existing, ...incoming]) {
    if (!item) continue;
    const key = String(item._id || item.clientMessageId || '');
    if (!key) continue;
    const prev = byKey.get(key);
    byKey.set(key, prev ? { ...prev, ...item } : item);
  }
  return [...byKey.values()].sort((first, second) => {
    const timeDiff = new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return String(first._id || '').localeCompare(String(second._id || ''));
  });
}

function sortConversations(list) {
  return [...list].sort((a, b) => {
    const aTime = a.conversation?.updatedAt ? new Date(a.conversation.updatedAt).getTime() : 0;
    const bTime = b.conversation?.updatedAt ? new Date(b.conversation.updatedAt).getTime() : 0;
    if (aTime !== bTime) return bTime - aTime;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

function formatMessageTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatConversationTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function CommunityMessagingPage({ onOpenAuthModal }) {
  const [searchParams] = useSearchParams();
  const targetUserId = searchParams.get('withUser') || searchParams.get('user');
  const { user } = useAuth();
  const {
    socket,
    connected: socketConnected,
    error: socketError,
    onlineUserIds,
    refreshUnreadMessageCount,
    syncUnreadMessageCount,
    subscribe
  } = useSocket();

  const [activeView, setActiveView] = useState('messaging'); // 'messaging' | 'admin'
  const [conversations, setConversations] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(isMobileScreen);
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [messageError, setMessageError] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newMessagesCount, setNewMessagesCount] = useState(0);
  const [activePeerNegotiation, setActivePeerNegotiation] = useState(null);
  const [negotiationCounterPrice, setNegotiationCounterPrice] = useState('');
  const [negotiationActionBusy, setNegotiationActionBusy] = useState(false);
  const [negotiationFeedback, setNegotiationFeedback] = useState('');

  const userId = user?._id ? String(user._id) : '';
  const selectedUserIdRef = useRef(null);
  const conversationsRef = useRef([]);
  const messagesRef = useRef([]);
  const activeViewRef = useRef(activeView);
  const mobileThreadOpenRef = useRef(mobileThreadOpen);
  const isMobileViewportRef = useRef(isMobileViewport);
  const messagesContainerRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const pendingScrollModeRef = useRef('bottom'); // 'bottom' | 'preserve' | 'none'
  const preserveScrollHeightRef = useRef(null);
  const threadLoadSeqRef = useRef(0);
  const markedLoadSeqRef = useRef(0);
  const markingReadPeersRef = useRef(new Set());
  const pendingReadPeersRef = useRef(new Set());
  const typingTimerRef = useRef(null);
  const sendingRef = useRef(false);
  const wasConnectedRef = useRef(socketConnected);
  const seenSocketMsgIdsRef = useRef(new Set());

  useEffect(() => {
    selectedUserIdRef.current = selectedUserId;
  }, [selectedUserId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  useEffect(() => {
    mobileThreadOpenRef.current = mobileThreadOpen;
  }, [mobileThreadOpen]);

  useEffect(() => {
    isMobileViewportRef.current = isMobileViewport;
  }, [isMobileViewport]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleResize = () => {
      setIsMobileViewport(isMobileScreen());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const selectedUser = useMemo(
    () => conversations.find((peer) => String(peer._id) === String(selectedUserId)) || null,
    [conversations, selectedUserId]
  );

  const selectedBookingId = selectedUser?.conversation?.bookingId || undefined;
  const isThreadVisible =
    activeView === 'messaging' &&
    Boolean(selectedUserId) &&
    (!isMobileViewport || mobileThreadOpen);

  const totalSidebarUnread = useMemo(
    () => conversations.reduce((sum, peer) => sum + (peer.conversation?.unreadCount || 0), 0),
    [conversations]
  );

  const loadChats = useCallback(async () => {
    if (!userId) {
      setConversations([]);
      setSelectedUserId(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setMessageError('');
    try {
      const [users, conversationData] = await Promise.all([
        api.getUsers(),
        api.getConversations({ limit: 100 })
      ]);
      const conversationsByUser = new Map(
        (conversationData.conversations || []).map((conversation) => [
          String(conversation.user._id),
          conversation
        ])
      );
      const mergedPeers = sortConversations(
        (users || [])
          .filter((u) => String(u._id) !== userId)
          .map((peer) => ({
            ...peer,
            conversation: conversationsByUser.get(String(peer._id)) || null
          }))
      );

      setConversations(mergedPeers);

      if (targetUserId) {
        const requestedPeer = mergedPeers.find((u) => String(u._id) === String(targetUserId));
        if (requestedPeer) {
          setSelectedUserId(String(requestedPeer._id));
          setMobileThreadOpen(true);
          return;
        }
      }

      setSelectedUserId((prev) => {
        if (prev && mergedPeers.some((peer) => String(peer._id) === String(prev))) {
          return prev;
        }
        if (isMobileScreen()) {
          return null;
        }
        return mergedPeers.length > 0 ? String(mergedPeers[0]._id) : null;
      });
    } catch (err) {
      setMessageError(err.message || 'Failed to load conversations.');
    } finally {
      setLoading(false);
    }
  }, [targetUserId, userId]);

  useEffect(() => {
    loadChats();
  }, [loadChats]);

  const markPeerRead = useCallback(
    async (peerId, bookingId) => {
      if (!peerId || !userId) return;
      const peerKey = String(peerId);
      const normalizedBookingId = bookingId || undefined;
      const optimisticReadAt = new Date().toISOString();

      setConversations((current) =>
        current.map((peer) =>
          String(peer._id) === peerKey && peer.conversation
            ? {
                ...peer,
                conversation: {
                  ...peer.conversation,
                  unreadCount: 0
                }
              }
            : peer
        )
      );

      if (String(selectedUserIdRef.current) === peerKey) {
        setMessages((current) =>
          current.map((msg) =>
            getParticipantId(msg.sender) === peerKey &&
            getParticipantId(msg.recipient) === userId &&
            !msg.readAt
              ? { ...msg, readAt: optimisticReadAt }
              : msg
          )
        );
      }

      if (markingReadPeersRef.current.has(peerKey)) {
        pendingReadPeersRef.current.add(peerKey);
        return;
      }

      markingReadPeersRef.current.add(peerKey);
      try {
        while (true) {
          const result = await api.markConversationRead(peerId, normalizedBookingId);
          if (typeof result?.unreadCount === 'number' && syncUnreadMessageCount) {
            syncUnreadMessageCount(result.unreadCount);
          } else {
            await refreshUnreadMessageCount();
          }
          if (!pendingReadPeersRef.current.has(peerKey) || activeViewRef.current !== 'messaging') {
            pendingReadPeersRef.current.delete(peerKey);
            break;
          }
          pendingReadPeersRef.current.delete(peerKey);
        }
      } catch (err) {
        pendingReadPeersRef.current.delete(peerKey);
        setMessageError((prev) => prev || err.message || 'Could not update read status.');
      } finally {
        markingReadPeersRef.current.delete(peerKey);
      }
    },
    [refreshUnreadMessageCount, syncUnreadMessageCount, userId]
  );

  // Fetch conversation history whenever selected peer changes
  useEffect(() => {
    if (!selectedUserId || !userId) {
      setMessages([]);
      setHasOlderMessages(false);
      setMessagesLoading(false);
      return undefined;
    }

    let active = true;
    const seq = ++threadLoadSeqRef.current;
    const bookingId =
      conversationsRef.current.find((peer) => String(peer._id) === String(selectedUserId))
        ?.conversation?.bookingId || undefined;

    setMessages([]);
    setMessagesLoading(true);
    setMessageError('');
    setSendError(null);
    setIsTyping(false);
    setNewMessagesCount(0);
    isNearBottomRef.current = true;
    pendingScrollModeRef.current = 'bottom';

    const loadMessages = async () => {
      try {
        const msgs = await api.getMessages(selectedUserId, bookingId, { page: 1, limit: 50 });
        if (!active || seq !== threadLoadSeqRef.current) return;

        const ordered = mergeMessages([], msgs || []);
        pendingScrollModeRef.current = 'bottom';
        setMessages(ordered);
        setHasOlderMessages((msgs || []).length === 50);

        const activePeer = conversationsRef.current.find(
          (peer) => String(peer._id) === String(selectedUserId)
        );
        const hasUnreadInLoaded = ordered.some(
          (msg) => getParticipantId(msg.recipient) === userId && !msg.readAt
        );
        const visibleNow =
          activeViewRef.current === 'messaging' &&
          (!isMobileViewportRef.current || mobileThreadOpenRef.current);

        if (
          visibleNow &&
          markedLoadSeqRef.current !== seq &&
          (activePeer?.conversation?.unreadCount > 0 || hasUnreadInLoaded)
        ) {
          markedLoadSeqRef.current = seq;
          await markPeerRead(selectedUserId, bookingId);
        }
      } catch (err) {
        if (active && seq === threadLoadSeqRef.current) {
          setMessageError(err.message || 'Failed to load messages.');
        }
      } finally {
        if (active && seq === threadLoadSeqRef.current) {
          setMessagesLoading(false);
        }
      }
    };

    loadMessages();
    return () => {
      active = false;
    };
  }, [markPeerRead, selectedUserId, userId]);

  const loadPeerNegotiation = useCallback(async (peerId = selectedUserIdRef.current, { resetFeedback = false } = {}) => {
    if (!peerId || !userId || typeof api.getNegotiations !== 'function') {
      setActivePeerNegotiation(null);
      return;
    }
    try {
      const data = await api.getNegotiations({ limit: 20 });
      const list = Array.isArray(data?.negotiations) ? data.negotiations : [];
      const matching = list.filter((n) => {
        const bId = String(n.borrower?._id || n.borrower || '');
        const lId = String(n.lender?._id || n.lender || '');
        return (bId === String(peerId) && lId === userId) || (lId === String(peerId) && bId === userId);
      });
      const preferred =
        matching.find(
          (n) => !['BOOKING_CREATED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(n.status)
        ) || matching[0] || null;
      if (String(selectedUserIdRef.current) === String(peerId)) {
        setActivePeerNegotiation(preferred);
        setNegotiationCounterPrice('');
        if (resetFeedback) {
          setNegotiationFeedback('');
        }
      }
    } catch {
      // Keep messaging usable even if negotiation summary fails
    }
  }, [userId]);

  useEffect(() => {
    loadPeerNegotiation(selectedUserId, { resetFeedback: true });
  }, [loadPeerNegotiation, selectedUserId]);

  // Mark currently open thread read only when visibility changes (e.g., Trust tab -> Messaging, or mobile open)
  useEffect(() => {
    if (!isThreadVisible || !selectedUserId || !userId) return;
    const seq = threadLoadSeqRef.current;
    if (markedLoadSeqRef.current === seq) return;
    const activePeer = conversationsRef.current.find(
      (peer) => String(peer._id) === String(selectedUserId)
    );
    const hasUnreadInState = messagesRef.current.some(
      (msg) => getParticipantId(msg.recipient) === userId && !msg.readAt
    );
    if (activePeer?.conversation?.unreadCount > 0 || hasUnreadInState) {
      markedLoadSeqRef.current = seq;
      markPeerRead(selectedUserId, activePeer?.conversation?.bookingId || undefined);
    }
  }, [isThreadVisible, markPeerRead, selectedUserId, userId]);

  // Manage Socket.IO conversation room subscription & clean leave on unmount/switch
  useEffect(() => {
    if (!socket?.connected || !selectedUserId || !isThreadVisible) return undefined;

    socket.emit(
      'conversation:join',
      { recipientId: selectedUserId, bookingId: selectedBookingId },
      (response) => {
        if (response && !response.success) {
          setMessageError(response.error || 'Could not join this conversation.');
        }
      }
    );

    return () => {
      if (socket.connected) {
        socket.emit('conversation:leave');
      }
    };
  }, [isThreadVisible, selectedBookingId, selectedUserId, socket, socketConnected]);

  // Resync conversations and active messages cleanly after a socket reconnect
  useEffect(() => {
    const justReconnected = !wasConnectedRef.current && socketConnected;
    wasConnectedRef.current = socketConnected;
    if (!justReconnected || !userId) return undefined;

    let active = true;
    const syncAfterReconnect = async () => {
      try {
        const conversationData = await api.getConversations({ limit: 100 });
        if (!active) return;
        const byUser = new Map(
          (conversationData.conversations || []).map((c) => [String(c.user._id), c])
        );
        setConversations((current) =>
          sortConversations(
            current.map((peer) => ({
              ...peer,
              conversation: byUser.get(String(peer._id)) || peer.conversation || null
            }))
          )
        );
        const currentPeerId = selectedUserIdRef.current;
        if (currentPeerId) {
          const latest = await api.getMessages(currentPeerId, undefined, { page: 1, limit: 50 });
          if (!active || String(selectedUserIdRef.current) !== String(currentPeerId)) return;
          if (!isNearBottomRef.current) {
            pendingScrollModeRef.current = 'none';
          } else {
            pendingScrollModeRef.current = 'bottom';
          }
          setMessages((current) => mergeMessages(current, latest || []));
        }
      } catch {
        // Silent background sync on reconnect
      }
    };

    syncAfterReconnect();
    return () => {
      active = false;
    };
  }, [socketConnected, userId]);

  // Subscribe to real-time events via shared SocketContext without duplicate listeners
  useEffect(() => {
    if (!userId) return undefined;

    seenSocketMsgIdsRef.current.clear();

    const handleRealtimeMessage = (message) => {
      if (!message) return;
      const dedupeKey = String(message._id || message.clientMessageId || '');
      if (dedupeKey && seenSocketMsgIdsRef.current.has(dedupeKey)) {
        // Still merge in case agent:message carries richer populated offer/agent metadata
        if (String(selectedUserIdRef.current) === String(
          getParticipantId(message.sender) === userId ? getParticipantId(message.recipient) : getParticipantId(message.sender)
        )) {
          setMessages((current) => mergeMessages(current, [message]));
        }
        return;
      }
      if (dedupeKey) {
        seenSocketMsgIdsRef.current.add(dedupeKey);
        if (seenSocketMsgIdsRef.current.size > 500) {
          seenSocketMsgIdsRef.current.clear();
          seenSocketMsgIdsRef.current.add(dedupeKey);
        }
      }

      const senderId = getParticipantId(message.sender);
      const recipientId = getParticipantId(message.recipient);
      const otherUserId = senderId === userId ? recipientId : senderId;
      if (!otherUserId) return;

      const activePeerId = selectedUserIdRef.current;
      const threadCurrentlyVisible =
        activeViewRef.current === 'messaging' &&
        String(activePeerId) === String(otherUserId) &&
        (!isMobileViewportRef.current || mobileThreadOpenRef.current);

      const isIncoming = recipientId === userId;

      setConversations((current) => {
        const exists = current.some((peer) => String(peer._id) === otherUserId);
        let updatedList;
        if (exists) {
          updatedList = current.map((peer) => {
            if (String(peer._id) !== otherUserId) return peer;
            const prevUnread = peer.conversation?.unreadCount || 0;
            const nextUnread = threadCurrentlyVisible
              ? 0
              : isIncoming && !message.readAt
                ? prevUnread + 1
                : prevUnread;
            return {
              ...peer,
              conversation: {
                ...(peer.conversation || {}),
                user: peer.conversation?.user || peer,
                bookingId: peer.conversation?.bookingId || null,
                lastMessage: message,
                unreadCount: nextUnread,
                updatedAt: message.createdAt
              }
            };
          });
        } else {
          const peerData = senderId === userId ? message.recipient : message.sender;
          updatedList = [
            ...current,
            {
              _id: otherUserId,
              name: peerData?.name || 'BorrowHub Member',
              role: peerData?.role || 'borrower',
              avatar: peerData?.avatar || '',
              conversation: {
                user: peerData,
                bookingId: null,
                lastMessage: message,
                unreadCount: !threadCurrentlyVisible && isIncoming && !message.readAt ? 1 : 0,
                updatedAt: message.createdAt
              }
            }
          ];
        }
        return sortConversations(updatedList);
      });

      if (String(activePeerId) === String(otherUserId)) {
        const alreadyExists = messagesRef.current.some(
          (existing) =>
            String(existing._id) === String(message._id) ||
            (message.clientMessageId && existing.clientMessageId === message.clientMessageId)
        );
        const shouldAutoScroll = senderId === userId || isNearBottomRef.current;
        pendingScrollModeRef.current = shouldAutoScroll ? 'bottom' : 'none';
        if (!alreadyExists) {
          setMessages((current) => mergeMessages(current, [message]));
          if (!shouldAutoScroll && isIncoming) {
            setNewMessagesCount((count) => count + 1);
          }
        }
        if (isIncoming && threadCurrentlyVisible) {
          const activePeer = conversationsRef.current.find(
            (peer) => String(peer._id) === String(otherUserId)
          );
          markPeerRead(otherUserId, activePeer?.conversation?.bookingId || undefined);
        }
      }
    };

    const unsubscribeMessage = subscribe('message:new', handleRealtimeMessage);
    const unsubscribeAgentMessage = subscribe('agent:message', handleRealtimeMessage);

    const unsubscribeTyping = subscribe('typing:update', (data) => {
      if (String(data?.userId) === String(selectedUserIdRef.current)) {
        setIsTyping(Boolean(data?.isTyping));
      }
    });

    const unsubscribeRead = subscribe('message:read', (receipt) => {
      if (!receipt) return;
      const readerId = String(receipt.readerId || '');
      const senderId = String(receipt.senderId || '');
      const readAt = receipt.readAt || new Date().toISOString();

      if (readerId === String(selectedUserIdRef.current)) {
        const readCutoff = new Date(readAt).getTime();
        setMessages((current) =>
          current.map((message) => {
            if (getParticipantId(message.sender) !== userId || message.readAt) return message;
            const msgTime = new Date(message.createdAt).getTime();
            if (Number.isNaN(readCutoff) || Number.isNaN(msgTime) || msgTime <= readCutoff) {
              return { ...message, readAt };
            }
            return message;
          })
        );
      }

      if (readerId && readerId !== userId) {
        setConversations((current) =>
          current.map((peer) => {
            if (String(peer._id) !== readerId || !peer.conversation?.lastMessage) return peer;
            const lastMsg = peer.conversation.lastMessage;
            if (getParticipantId(lastMsg.sender) === userId && !lastMsg.readAt) {
              return {
                ...peer,
                conversation: {
                  ...peer.conversation,
                  lastMessage: { ...lastMsg, readAt }
                }
              };
            }
            return peer;
          })
        );
      }

      if (readerId === userId && senderId) {
        setConversations((current) =>
          current.map((peer) =>
            String(peer._id) === senderId && peer.conversation
              ? {
                  ...peer,
                  conversation: {
                    ...peer.conversation,
                    unreadCount: 0
                  }
                }
              : peer
          )
        );
      }
    });

    const agentEvents = [
      'agent:request_created',
      'agent:offer_created',
      'agent:counter_offer',
      'agent:offer_accepted',
      'agent:offer_rejected',
      'agent:approval_required',
      'agent:negotiation_updated',
      'agent:negotiation_expired'
    ];
    const unsubscribeAgentEvents = agentEvents.map((evt) =>
      subscribe(evt, () => {
        if (selectedUserIdRef.current) {
          loadPeerNegotiation(selectedUserIdRef.current);
        }
      })
    );

    return () => {
      unsubscribeMessage();
      unsubscribeAgentMessage();
      unsubscribeTyping();
      unsubscribeRead();
      unsubscribeAgentEvents.forEach((unsub) => unsub && unsub());
      window.clearTimeout(typingTimerRef.current);
    };
  }, [loadPeerNegotiation, markPeerRead, subscribe, userId]);

  // Apply scroll changes strictly inside messagesContainerRef — never page/window scroll
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const mode = pendingScrollModeRef.current;
    if (mode === 'preserve' && preserveScrollHeightRef.current !== null) {
      container.scrollTop = container.scrollHeight - preserveScrollHeightRef.current;
      preserveScrollHeightRef.current = null;
      pendingScrollModeRef.current = 'bottom';
      return;
    }

    if (mode === 'bottom') {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages]);

  const handleMessagesScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    const nearBottom = distanceFromBottom <= 72;
    isNearBottomRef.current = nearBottom;
    if (nearBottom && newMessagesCount > 0) {
      setNewMessagesCount(0);
    }
  };

  const scrollToLatestMessages = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
    isNearBottomRef.current = true;
    setNewMessagesCount(0);
  };

  const handleSelectMember = (contact) => {
    setSelectedUserId(String(contact._id));
    setMobileThreadOpen(true);
  };

  const loadOlderMessages = async () => {
    if (!selectedUser || loadingOlder || !hasOlderMessages || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldest = messages[0];
      const older = await api.getMessages(selectedUser._id, selectedBookingId, {
        page: 1,
        limit: 50,
        before: oldest.createdAt,
        beforeId: oldest._id
      });
      preserveScrollHeightRef.current = messagesContainerRef.current?.scrollHeight || 0;
      pendingScrollModeRef.current = 'preserve';
      setMessages((current) => mergeMessages(older || [], current));
      setHasOlderMessages((older || []).length === 50);
    } catch (err) {
      setMessageError(err.message || 'Could not load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const textToSend = inputMessage.trim();
    if (!textToSend || !selectedUser || sendingRef.current) return;

    sendingRef.current = true;
    setSending(true);
    setInputMessage('');
    setSendError(null);
    pendingScrollModeRef.current = 'bottom';
    isNearBottomRef.current = true;
    setNewMessagesCount(0);

    if (socket?.connected) {
      window.clearTimeout(typingTimerRef.current);
      socket.emit('typing:set', { recipientId: selectedUser._id, isTyping: false });
    }

    const clientMessageId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    const applySentMessage = (savedMessage) => {
      pendingScrollModeRef.current = 'bottom';
      setMessages((current) => mergeMessages(current, [savedMessage]));
      setConversations((current) =>
        sortConversations(
          current.map((peer) =>
            String(peer._id) === String(selectedUser._id)
              ? {
                  ...peer,
                  conversation: {
                    ...(peer.conversation || {}),
                    user: peer.conversation?.user || peer,
                    bookingId: peer.conversation?.bookingId || null,
                    lastMessage: savedMessage,
                    unreadCount: 0,
                    updatedAt: savedMessage.createdAt
                  }
                }
              : peer
          )
        )
      );
    };

    if (socket?.connected) {
      socket.timeout(10000).emit(
        'message:send',
        {
          recipientId: selectedUser._id,
          text: textToSend,
          clientMessageId,
          ...(selectedBookingId ? { bookingId: selectedBookingId } : {})
        },
        (timeoutError, response) => {
          sendingRef.current = false;
          setSending(false);
          if (timeoutError || !response?.success) {
            setInputMessage((currentDraft) => currentDraft || textToSend);
            setSendError(response?.error || 'Real-time send failed. Please try again.');
            return;
          }
          applySentMessage(response.message);
        }
      );
      return;
    }

    try {
      const savedMsg = await api.sendMessage({
        recipientId: selectedUser._id,
        text: textToSend,
        clientMessageId,
        ...(selectedBookingId ? { bookingId: selectedBookingId } : {})
      });
      applySentMessage(savedMsg);
    } catch (err) {
      setInputMessage((currentDraft) => currentDraft || textToSend);
      setSendError(err.message || 'Failed to send message.');
    } finally {
      sendingRef.current = false;
      setSending(false);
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
        <p className="text-xs text-on-surface-variant">
          Connect directly with lenders and borrowers to coordinate pickups and equipment questions.
        </p>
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 w-full flex flex-col gap-5">
      {/* Top Toggle Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-outline-variant">
        <div>
          <h1 className="text-2xl font-display font-bold text-on-surface">
            Community Hub &amp; Messaging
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
            {totalSidebarUnread > 0 && (
              <span className="ml-0.5 rounded-full bg-error px-1.5 py-0.5 text-[10px] font-bold leading-none text-on-primary">
                {totalSidebarUnread > 99 ? '99+' : totalSidebarUnread}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveView('admin')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeView === 'admin' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-sm">verified_user</span>
            <span>Trust &amp; Verification</span>
          </button>
        </div>
      </div>

      {(socketError || messageError) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-error-container px-4 py-2.5 text-xs text-on-error-container">
          <span>{messageError || socketError}</span>
          {messageError && (
            <button
              type="button"
              onClick={loadChats}
              className="rounded-lg bg-on-error-container/10 px-3 py-1 font-bold hover:bg-on-error-container/20 cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {activeView === 'messaging' ? (
        <div className="grid grid-cols-1 md:grid-cols-12 md:grid-rows-[minmax(0,1fr)] bg-surface-bright rounded-2xl border border-outline-variant shadow-2xs overflow-hidden h-[clamp(440px,calc(100dvh-230px),580px)] md:h-[620px]">
          {/* Left Conversations Sidebar */}
          <aside className={`${mobileThreadOpen ? 'hidden md:flex' : 'flex'} md:col-span-4 border-r border-outline-variant flex-col h-full min-h-0 overflow-hidden bg-background`}>
            <div className="p-4 border-b border-outline-variant flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-bold text-on-surface uppercase tracking-wider">
                Community Members ({conversations.length})
              </span>
              {totalSidebarUnread > 0 && (
                <span className="text-[11px] font-semibold text-primary-container">
                  {totalSidebarUnread} unread
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-surface-container-low">
              {loading ? (
                <div className="p-4 space-y-3" aria-label="Loading community members">
                  <div className="h-14 bg-primary-soft rounded-xl animate-pulse" />
                  <div className="h-14 bg-primary-soft rounded-xl animate-pulse" />
                  <div className="h-14 bg-primary-soft rounded-xl animate-pulse" />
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
                  const isSelected = String(selectedUserId) === String(contact._id);
                  const unreadCount = contact.conversation?.unreadCount || 0;
                  const lastMsg = contact.conversation?.lastMessage;
                  const lastMsgFromMe = lastMsg && getParticipantId(lastMsg.sender) === userId;
                  const isOnline = onlineUserIds.has(String(contact._id));
                  const timestampLabel = formatConversationTimestamp(
                    contact.conversation?.updatedAt || lastMsg?.createdAt
                  );

                  return (
                    <button
                      key={contact._id}
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => handleSelectMember(contact)}
                      className={`w-full text-left p-4 flex items-center gap-3 transition-colors cursor-pointer border-l-4 ${
                        isSelected
                          ? 'bg-primary-soft border-primary-container'
                          : 'border-transparent hover:bg-surface-container-low'
                      }`}
                    >
                      <div className="relative flex-shrink-0">
                        <div className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-sm overflow-hidden">
                          {contact.avatar ? (
                            <img src={resolveImageUrl(contact.avatar)} alt={contact.name} className="w-full h-full object-cover" />
                          ) : (
                            <span>{initial}</span>
                          )}
                        </div>
                        {isOnline && (
                          <span
                            aria-label="Online"
                            className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background bg-success"
                          />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className={`text-xs truncate ${unreadCount > 0 ? 'font-extrabold text-on-surface' : 'font-bold text-on-surface'}`}>
                            {contact.name}
                          </h4>
                          {timestampLabel && (
                            <span className="shrink-0 text-[10px] text-on-surface-variant">
                              {timestampLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-primary-container font-semibold uppercase">{contact.role}</p>
                        {lastMsg ? (
                          <p className={`mt-1 truncate text-[11px] ${unreadCount > 0 ? 'font-semibold text-on-surface' : 'text-on-surface-variant'}`}>
                            {lastMsgFromMe ? 'You: ' : ''}{lastMsg.text}
                          </p>
                        ) : (
                          contact.location && (
                            <p className="mt-0.5 text-[10px] text-on-surface-variant truncate">{contact.location}</p>
                          )
                        )}
                      </div>

                      {unreadCount > 0 && (
                        <span
                          aria-label={`${unreadCount} unread message${unreadCount === 1 ? '' : 's'}`}
                          className="min-w-5 shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-bold text-on-primary"
                        >
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Message Chat Window */}
          <main className={`${mobileThreadOpen ? 'flex' : 'hidden md:flex'} md:col-span-8 flex-col h-full min-h-0 overflow-hidden`}>
            {selectedUser ? (
              <>
                <div className="px-4 py-3 border-b border-outline-variant bg-surface-bright flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileThreadOpen(false)}
                      aria-label="Back to members list"
                      className="md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-outline-variant hover:bg-surface-container-low text-xs font-semibold text-on-surface cursor-pointer shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                      <span>Members</span>
                    </button>
                    <div className="w-9 h-9 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-xs overflow-hidden flex-shrink-0">
                      {selectedUser.avatar ? (
                        <img src={resolveImageUrl(selectedUser.avatar)} alt={selectedUser.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>{selectedUser.name ? selectedUser.name.charAt(0).toUpperCase() : 'U'}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-on-surface truncate">{selectedUser.name}</h3>
                      <p className="text-[11px] text-primary-container font-semibold">
                        {onlineUserIds.has(String(selectedUser._id)) ? 'Online' : (selectedUser.trustTier || 'Verified Member')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {selectedUser.location && (
                      <span className="hidden sm:inline text-xs text-on-surface-variant truncate max-w-[160px]">{selectedUser.location}</span>
                    )}
                    <ReportForm targetType="user" targetId={selectedUser._id} />
                  </div>
                </div>

                {/* Active Multi-Agent Negotiation Strip */}
                {activePeerNegotiation && (
                  <div
                    data-testid="messaging-negotiation-banner"
                    className="px-4 py-2.5 border-b border-outline-variant bg-primary-soft/35 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-on-surface truncate">
                          {activePeerNegotiation.equipment?.title || 'AI Negotiation'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-surface-bright border border-outline-variant text-[10px] font-bold text-primary-container">
                          {activePeerNegotiation.status}
                        </span>
                        {activePeerNegotiation.currentOffer?.dailyPrice !== undefined && (
                          <span className="font-bold text-primary tabular-nums">
                            {formatCurrency(activePeerNegotiation.currentOffer.dailyPrice)}/day
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-on-surface-variant">
                        Round {activePeerNegotiation.roundCount}/{activePeerNegotiation.maxRounds} • Borrower:{' '}
                        <strong>{activePeerNegotiation.borrowerApproved ? 'Approved' : 'Pending'}</strong> • Lender:{' '}
                        <strong>{activePeerNegotiation.lenderApproved ? 'Approved' : 'Pending'}</strong>
                        {negotiationFeedback && <span className="ml-2 font-semibold text-primary-container">{negotiationFeedback}</span>}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {activePeerNegotiation.booking ? (
                        <Link
                          to={`/booking/${
                            typeof activePeerNegotiation.booking === 'object'
                              ? activePeerNegotiation.booking._id
                              : activePeerNegotiation.booking
                          }`}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
                        >
                          View Booking →
                        </Link>
                      ) : !['BOOKING_CREATED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(
                          activePeerNegotiation.status
                        ) && (
                        <>
                          <input
                            type="number"
                            min="0"
                            placeholder="Counter ₹"
                            value={negotiationCounterPrice}
                            onChange={(e) => setNegotiationCounterPrice(e.target.value)}
                            className="w-24 px-2 py-1 rounded-lg border border-outline-variant bg-surface-bright text-[11px]"
                          />
                          <button
                            type="button"
                            disabled={negotiationActionBusy || !negotiationCounterPrice}
                            onClick={async () => {
                              setNegotiationActionBusy(true);
                              setNegotiationFeedback('');
                              try {
                                await api.submitNegotiationOffer(activePeerNegotiation._id, {
                                  dailyPrice: Number(negotiationCounterPrice),
                                  messageText: `Counter-offer ₹${Number(negotiationCounterPrice)}/day`
                                });
                                setNegotiationCounterPrice('');
                                setNegotiationFeedback('Counter-offer sent.');
                                await loadPeerNegotiation(selectedUser._id);
                              } catch (err) {
                                setNegotiationFeedback(err.message || 'Counter failed.');
                              } finally {
                                setNegotiationActionBusy(false);
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-outline-variant bg-surface-bright text-[11px] font-bold hover:bg-surface-container-low disabled:opacity-50 cursor-pointer"
                          >
                            Counter
                          </button>
                          {(() => {
                            const amBorrower =
                              String(activePeerNegotiation.borrower?._id || activePeerNegotiation.borrower || '') === userId;
                            const alreadyApproved = amBorrower
                              ? activePeerNegotiation.borrowerApproved
                              : activePeerNegotiation.lenderApproved;
                            if (alreadyApproved) return null;
                            return (
                              <button
                                type="button"
                                disabled={negotiationActionBusy}
                                onClick={async () => {
                                  setNegotiationActionBusy(true);
                                  setNegotiationFeedback('');
                                  try {
                                    await api.approveNegotiation(activePeerNegotiation._id);
                                    setNegotiationFeedback('Approval recorded.');
                                    await loadPeerNegotiation(selectedUser._id);
                                  } catch (err) {
                                    setNegotiationFeedback(err.message || 'Approval failed.');
                                  } finally {
                                    setNegotiationActionBusy(false);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-[11px] font-bold hover:bg-primary-container disabled:opacity-50 cursor-pointer"
                              >
                                Approve Terms
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            disabled={negotiationActionBusy}
                            onClick={async () => {
                              setNegotiationActionBusy(true);
                              setNegotiationFeedback('');
                              try {
                                await api.rejectNegotiation(activePeerNegotiation._id, 'Declined in chat');
                                setNegotiationFeedback('Offer declined.');
                                await loadPeerNegotiation(selectedUser._id);
                              } catch (err) {
                                setNegotiationFeedback(err.message || 'Reject failed.');
                              } finally {
                                setNegotiationActionBusy(false);
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-error/10 text-error text-[11px] font-bold hover:bg-error/20 disabled:opacity-50 cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Messages Stream */}
                <div className="relative flex-1 min-h-0 flex flex-col">
                  <div
                    ref={messagesContainerRef}
                    onScroll={handleMessagesScroll}
                    data-testid="messages-scroll-container"
                    className="flex-1 min-h-0 p-4 overflow-y-auto space-y-3 bg-background"
                  >
                    {hasOlderMessages && (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={loadOlderMessages}
                          disabled={loadingOlder}
                          className="rounded-full border border-outline-variant px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary-soft disabled:opacity-50 cursor-pointer"
                        >
                          {loadingOlder ? 'Loading...' : 'Load older messages'}
                        </button>
                      </div>
                    )}

                    {messagesLoading ? (
                      <div className="space-y-3 py-4" aria-label="Loading conversation history">
                        <div className="h-10 w-2/3 rounded-2xl bg-surface-container-low animate-pulse" />
                        <div className="ml-auto h-10 w-1/2 rounded-2xl bg-primary-soft animate-pulse" />
                        <div className="h-10 w-3/5 rounded-2xl bg-surface-container-low animate-pulse" />
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-xs text-on-surface-variant text-center px-4">
                        <span className="material-symbols-outlined text-3xl mb-1 text-primary-container">chat_bubble_outline</span>
                        <p>Start a conversation with {selectedUser.name} about equipment coordination.</p>
                      </div>
                    ) : (
                      messages.map((m) => {
                        const isMe = getParticipantId(m.sender) === userId;
                        const agentMeta = resolveAgentBadge(m);
                        const offer = m.offer && typeof m.offer === 'object' ? m.offer : null;
                        const dispatchModeLabel = agentMeta?.dispatchMode;
                        return (
                          <div key={m._id || m.clientMessageId} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                            <div
                              className={`max-w-[82%] sm:max-w-md p-3 rounded-2xl text-xs leading-relaxed break-words ${
                                isMe
                                  ? 'bg-primary text-on-primary rounded-tr-none'
                                  : 'bg-surface-bright border border-outline-variant text-on-surface rounded-tl-none shadow-2xs'
                              }`}
                            >
                              {agentMeta && (
                                <div data-testid="message-agent-badge" className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                      isMe
                                        ? 'bg-surface-bright/15 border-white/25 text-on-primary'
                                        : agentMeta.tone
                                    }`}
                                  >
                                    {agentMeta.label}
                                  </span>
                                  {dispatchModeLabel && (
                                    <span className="text-[10px] opacity-80">
                                      ({dispatchModeLabel === 'manual_approved' ? 'Owner Approved' : `Auto · ${dispatchModeLabel}`})
                                    </span>
                                  )}
                                </div>
                              )}
                              <p>{m.text}</p>
                              {offer && (
                                <div
                                  data-testid="message-offer-card"
                                  className={`mt-2 p-2.5 rounded-xl border text-[11px] tabular-nums space-y-1 ${
                                    isMe
                                      ? 'bg-black/15 border-white/20 text-on-primary'
                                      : 'bg-surface-container-low/70 border-outline-variant text-on-surface'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2 font-bold">
                                    <span>Offer Round {offer.roundNumber}</span>
                                    <span>{formatCurrency(offer.dailyPrice)}/day</span>
                                  </div>
                                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 opacity-90">
                                    <span>{offer.rentalDays} day(s)</span>
                                    <span>Rental: {formatCurrency(offer.rentalTotal)}</span>
                                    <span>Deposit: {formatCurrency(offer.securityDeposit || 0)}</span>
                                    {offer.deliveryFee > 0 && <span>Delivery: {formatCurrency(offer.deliveryFee)}</span>}
                                    <span>Handover: {offer.pickupMethod}</span>
                                  </div>
                                </div>
                              )}
                              <span className={`text-[10px] block text-right mt-1 ${isMe ? 'text-primary-soft/85' : 'text-on-surface-variant'}`}>
                                {formatMessageTime(m.createdAt)}
                                {isMe ? (m.readAt ? ' · Read' : ' · Sent') : ''}
                              </span>
                              {!isMe && <ReportForm targetType="message" targetId={m._id} />}
                            </div>
                          </div>
                        );
                      })
                    )}

                    {isTyping && (
                      <p className="text-[11px] italic text-on-surface-variant" role="status">
                        {selectedUser.name} is typing…
                      </p>
                    )}
                  </div>

                  {newMessagesCount > 0 && (
                    <button
                      type="button"
                      onClick={scrollToLatestMessages}
                      className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-primary px-3.5 py-1.5 text-[11px] font-bold text-on-primary shadow-md hover:bg-primary-container transition-colors cursor-pointer"
                    >
                      {newMessagesCount} new message{newMessagesCount === 1 ? '' : 's'} ↓
                    </button>
                  )}
                </div>

                <form onSubmit={handleSend} className="p-3 bg-surface-bright border-t border-outline-variant space-y-2 shrink-0">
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
                      maxLength={2000}
                      className="flex-1 bg-background border border-outline-variant rounded-xl px-4 py-2.5 text-xs text-on-surface focus:outline-none focus:border-primary-container"
                    />
                    <button
                      type="submit"
                      aria-label="Send message"
                      disabled={sending || !inputMessage.trim()}
                      className="w-10 h-10 rounded-xl bg-primary-container hover:bg-primary disabled:opacity-50 disabled:cursor-not-allowed text-on-primary flex items-center justify-center transition-colors cursor-pointer flex-shrink-0"
                    >
                      <span className="material-symbols-outlined text-sm">
                        {sending ? 'hourglass_top' : 'send'}
                      </span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-on-surface-variant px-4 text-center">
                {conversations.length > 0 ? 'Select a community member to start messaging.' : 'No members available to message.'}
              </div>
            )}
          </main>
        </div>
      ) : (
        <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-4">
          <h2 className="font-display font-bold text-lg text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary-container">security</span>
            <span>Platform Trust, Escrow Workflow &amp; Privacy</span>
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
