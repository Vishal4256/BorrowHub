import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LenderAgentPanel from '../components/LenderAgentPanel';
import BorrowerNegotiationsPanel from '../components/BorrowerNegotiationsPanel';
import AIAssistantPage from '../pages/AIAssistantPage';
import CommunityMessagingPage from '../pages/CommunityMessagingPage';
import { api } from '../services/api';

const mocks = vi.hoisted(() => {
  const listeners = new Map();
  return {
    user: { _id: 'user-1', name: 'Asha', role: 'borrower', isEmailVerified: true },
    listeners,
    subscribe: vi.fn((event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => listeners.get(event)?.delete(handler);
    }),
    emitMockSocket(event, payload) {
      listeners.get(event)?.forEach((fn) => fn(payload));
    },
    refreshUnreadMessageCount: vi.fn().mockResolvedValue(0),
    syncUnreadMessageCount: vi.fn()
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mocks.user })
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({
    socket: null,
    connected: true,
    error: '',
    onlineUserIds: new Set(),
    refreshUnreadMessageCount: mocks.refreshUnreadMessageCount,
    syncUnreadMessageCount: mocks.syncUnreadMessageCount,
    subscribe: mocks.subscribe
  }),
  useOptionalSocket: () => ({
    subscribe: mocks.subscribe
  })
}));

describe('Multi-Agent Marketplace UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.listeners.clear();
    mocks.user = { _id: 'user-1', name: 'Asha', role: 'borrower', isEmailVerified: true };
  });

  it('allows lenders to configure private agent pricing rules and approve pending drafts', async () => {
    vi.spyOn(api, 'getAgentConfiguration').mockResolvedValue({
      success: true,
      defaultConfiguration: {
        enabled: true,
        mode: 'manual',
        listedPrice: 1000,
        minimumPrice: 750,
        maxDiscountPercent: 25,
        negotiationEnabled: true,
        autoResponseEnabled: false,
        autoAcceptWithinPolicy: false,
        minRentalDays: 1,
        maxRentalDays: 14,
        pickupPreference: 'locker',
        deliveryAvailable: true,
        deliveryFee: 100,
        securityDeposit: 2000,
        maxNegotiationRounds: 4,
        cancellationPolicy: 'Standard',
        specialConditions: '',
        blockedDateRanges: [],
        responsePreferences: { tone: 'professional', includeDeliveryInfo: true },
        internalNotes: 'Floor strict'
      }
    });
    const updateSpy = vi.spyOn(api, 'updateAgentConfiguration').mockResolvedValue({
      success: true,
      configuration: {
        enabled: true,
        mode: 'assisted',
        listedPrice: 1000,
        minimumPrice: 800,
        maxDiscountPercent: 20,
        negotiationEnabled: true,
        responsePreferences: { tone: 'professional', includeDeliveryInfo: true }
      }
    });
    vi.spyOn(api, 'getNegotiations').mockResolvedValue({
      success: true,
      negotiations: [
        {
          _id: 'neg-lender-1',
          status: 'AWAITING_LENDER_APPROVAL',
          roundCount: 1,
          maxRounds: 4,
          rentalDays: 2,
          borrowerApproved: false,
          lenderApproved: false,
          equipment: { _id: 'eq-1', title: 'Sony A7 IV Kit' },
          borrower: { _id: 'user-2', name: 'Kabir' },
          currentOffer: { dailyPrice: 800, rentalTotal: 1600, deliveryFee: 0, securityDeposit: 1500 },
          pendingLenderDraft: {
            decision: 'COUNTER_OFFER',
            dailyPrice: 850,
            messageText: 'Can offer ₹850/day for 2 days.'
          }
        }
      ]
    });
    vi.spyOn(api, 'getAgentActivity').mockResolvedValue({
      success: true,
      logs: [
        {
          _id: 'log-1',
          createdAt: '2026-12-10T10:00:00.000Z',
          agentType: 'lender_agent',
          toolName: 'validateOfferAgainstPolicy',
          decision: 'COUNTER_OFFER',
          status: 'ok'
        }
      ]
    });
    const approveSpy = vi.spyOn(api, 'approveNegotiation').mockResolvedValue({
      success: true,
      negotiation: { _id: 'neg-lender-1', status: 'OFFER_RECEIVED' }
    });

    render(
      <MemoryRouter>
        <LenderAgentPanel inventory={[{ _id: 'eq-1', title: 'Sony A7 IV Kit', pricePerDay: 1000, deposit: 2000 }]} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Agent Approvals Waiting (1)')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Private Minimum Price (₹/day)'), {
      target: { value: '800' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Agent Settings' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ minimumPrice: 800 }));
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve & Dispatch' }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('neg-lender-1');
    });
  });

  it('displays borrower negotiations, offer history, and confirms booking upon approval', async () => {
    const onBookingCreated = vi.fn();
    vi.spyOn(api, 'getNegotiations').mockResolvedValue({
      success: true,
      negotiations: [
        {
          _id: 'neg-b-1',
          status: 'AWAITING_BORROWER_APPROVAL',
          roundCount: 2,
          maxRounds: 4,
          rentalDays: 2,
          startDate: '2026-12-20T00:00:00.000Z',
          endDate: '2026-12-22T00:00:00.000Z',
          borrowerApproved: false,
          lenderApproved: true,
          equipment: { _id: 'eq-1', title: 'Sony A7 IV Kit' },
          lender: { _id: 'lender-1', name: 'Meera' },
          currentOffer: {
            dailyPrice: 850,
            rentalTotal: 1700,
            deliveryFee: 0,
            securityDeposit: 1500
          }
        }
      ]
    });
    vi.spyOn(api, 'getNegotiationById').mockResolvedValue({
      success: true,
      negotiation: {
        _id: 'neg-b-1',
        offers: [
          {
            _id: 'off-1',
            roundNumber: 1,
            proposedByRole: 'borrower',
            dispatchMode: 'human',
            dailyPrice: 800,
            approvalStatus: 'countered',
            rationale: 'Opening offer'
          },
          {
            _id: 'off-2',
            roundNumber: 2,
            proposedByRole: 'lender_agent',
            dispatchMode: 'assisted',
            dailyPrice: 850,
            approvalStatus: 'pending',
            rationale: 'Policy-approved counter'
          }
        ]
      }
    });
    const approveSpy = vi.spyOn(api, 'approveNegotiation').mockResolvedValue({
      success: true,
      negotiation: { _id: 'neg-b-1', status: 'BOOKING_CREATED', booking: 'booking-99' },
      booking: { _id: 'booking-99' }
    });

    render(
      <MemoryRouter>
        <BorrowerNegotiationsPanel onBookingCreated={onBookingCreated} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Sony A7 IV Kit')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Inspect Offer History' }));
    await waitFor(() => {
      expect(screen.getByText('Offer History (2)')).toBeTruthy();
      expect(screen.getByText('Policy-approved counter')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve & Create Booking' }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('neg-b-1');
      expect(onBookingCreated).toHaveBeenCalledWith({ _id: 'booking-99' });
    });
  });

  it('runs Borrower AI Agent natural-language search and initiates negotiation on AIAssistantPage', async () => {
    const chatSpy = vi.spyOn(api, 'borrowerAgentChat').mockResolvedValue({
      success: true,
      reply: 'Matched Sony A7 IV Kit from verified inventory.',
      retrievalMode: 'cosine_similarity',
      providerStatus: 'fallback',
      disclosure: 'Offline deterministic ranking mode used.',
      extractedRequirements: {
        category: 'Cameras & Optics',
        maxBudgetPerDay: 900,
        startDate: '2026-12-20',
        endDate: '2026-12-22',
        locationText: 'Phagwara'
      },
      clarificationQuestions: ['Do you need extra batteries?'],
      recommendedEquipment: [
        {
          _id: 'eq-cam-1',
          title: 'Sony A7 IV Kit',
          category: 'Cameras & Optics',
          pricePerDay: 1000,
          deposit: 1500,
          location: 'Phagwara',
          lender: { _id: 'lender-1', name: 'Meera' }
        }
      ],
      comparison: [
        { equipmentId: 'eq-cam-1', title: 'Sony A7 IV Kit', condition: 'Mint', location: 'Phagwara', pricePerDay: 1000 }
      ]
    });
    const startSpy = vi.spyOn(api, 'startNegotiation').mockResolvedValue({
      success: true,
      negotiation: {
        _id: 'neg-new-1',
        status: 'NEGOTIATING',
        lender: { _id: 'lender-1' },
        currentOffer: { dailyPrice: 900 }
      }
    });

    render(
      <MemoryRouter>
        <AIAssistantPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText('Describe your equipment rental requirement'), {
      target: { value: 'Need Sony camera in Phagwara under ₹900/day' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask Borrower Agent' }));

    await waitFor(() => {
      expect(chatSpy).toHaveBeenCalled();
      expect(screen.getByText('Matched Sony A7 IV Kit from verified inventory.')).toBeTruthy();
      expect(screen.getByText('Do you need extra batteries?')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Negotiate with Lender Agent' }));
    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          equipmentId: 'eq-cam-1',
          startDate: '2026-12-20',
          endDate: '2026-12-22',
          proposedDailyPrice: 900
        })
      );
      expect(screen.getByText('Negotiation started!')).toBeTruthy();
    });
  });

  it('renders MongoDB object agentIdentity badges, legacy strings, and deduplicates Socket.IO agent:message events', async () => {
    vi.spyOn(api, 'getUsers').mockResolvedValue([
      {
        _id: 'peer-lender',
        name: 'Meera Lender',
        role: 'lender',
        location: 'Phagwara'
      }
    ]);
    vi.spyOn(api, 'getConversations').mockResolvedValue({
      conversations: [
        {
          user: { _id: 'peer-lender', name: 'Meera Lender', role: 'lender' },
          unreadCount: 0,
          lastMessage: { text: 'Offer Round 1' },
          updatedAt: '2026-12-10T10:05:00.000Z'
        }
      ]
    });
    vi.spyOn(api, 'getMessages').mockResolvedValue([
      {
        _id: 'msg-human-1',
        sender: { _id: 'user-1', name: 'Asha' },
        recipient: { _id: 'peer-lender', name: 'Meera Lender' },
        text: 'Hi Meera, is the camera free next weekend?',
        agentIdentity: { actorType: 'human', agentLabel: '', dispatchMode: 'human' },
        messageType: 'human',
        createdAt: '2026-12-10T10:01:00.000Z'
      },
      {
        _id: 'msg-borrower-agent-1',
        sender: { _id: 'user-1', name: 'Asha' },
        recipient: { _id: 'peer-lender', name: 'Meera Lender' },
        text: 'Borrower AI Agent sent an inquiry for ₹800/day.',
        agentIdentity: { actorType: 'borrower_agent', agentLabel: 'Borrower AI Agent', dispatchMode: 'human' },
        messageType: 'agent_message',
        createdAt: '2026-12-10T10:02:00.000Z'
      },
      {
        _id: 'msg-lender-agent-1',
        sender: { _id: 'peer-lender', name: 'Meera Lender' },
        recipient: { _id: 'user-1', name: 'Asha' },
        text: 'Lender AI Agent countered at ₹850/day.',
        agentIdentity: { actorType: 'lender_agent', agentLabel: 'Lender AI Agent', dispatchMode: 'assisted' },
        messageType: 'counter_offer',
        createdAt: '2026-12-10T10:05:00.000Z',
        offer: {
          _id: 'off-10',
          roundNumber: 1,
          dispatchMode: 'assisted',
          dailyPrice: 850,
          rentalDays: 2,
          rentalTotal: 1700,
          securityDeposit: 1500,
          deliveryFee: 0,
          pickupMethod: 'locker'
        }
      },
      {
        _id: 'msg-legacy-1',
        sender: { _id: 'peer-lender', name: 'Meera Lender' },
        recipient: { _id: 'user-1', name: 'Asha' },
        text: 'Legacy string badge check.',
        agentIdentity: 'lender_agent',
        messageType: 'counter_offer',
        createdAt: '2026-12-10T10:06:00.000Z'
      }
    ]);
    vi.spyOn(api, 'getNegotiations').mockResolvedValue({
      success: true,
      negotiations: [
        {
          _id: 'neg-chat-1',
          status: 'AWAITING_BORROWER_APPROVAL',
          roundCount: 1,
          maxRounds: 4,
          borrower: { _id: 'user-1' },
          lender: { _id: 'peer-lender' },
          borrowerApproved: false,
          lenderApproved: true,
          equipment: { title: 'Sony A7 IV Kit' },
          currentOffer: { dailyPrice: 850 }
        }
      ]
    });
    vi.spyOn(api, 'markConversationRead').mockResolvedValue({ success: true, unreadCount: 0 });

    render(
      <MemoryRouter>
        <CommunityMessagingPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Borrower AI Agent')).toBeTruthy();
      expect(screen.getAllByText('Lender AI Agent')).toHaveLength(2);
      expect(screen.getByText('(Auto · assisted)')).toBeTruthy();
      expect(screen.getByTestId('message-offer-card')).toBeTruthy();
      expect(screen.getByTestId('messaging-negotiation-banner')).toBeTruthy();
    });

    // Real-time Socket.IO event arriving on both message:new and agent:message
    const orchestratorSocketMsg = {
      _id: 'msg-orch-live-1',
      sender: { _id: 'peer-lender', name: 'Meera Lender' },
      recipient: { _id: 'user-1', name: 'Asha' },
      text: 'Both parties approved! Booking confirmed.',
      agentIdentity: { actorType: 'orchestrator', agentLabel: 'BorrowHub Orchestrator', dispatchMode: 'human' },
      messageType: 'system_status',
      createdAt: '2026-12-10T10:07:00.000Z'
    };

    act(() => {
      mocks.emitMockSocket('message:new', orchestratorSocketMsg);
      mocks.emitMockSocket('agent:message', orchestratorSocketMsg);
    });

    await waitFor(() => {
      const stream = screen.getByTestId('messages-scroll-container');
      expect(screen.getAllByText('BorrowHub Orchestrator')).toHaveLength(1);
      expect(within(stream).getAllByText('Both parties approved! Booking confirmed.')).toHaveLength(1);
    });
  });
});
