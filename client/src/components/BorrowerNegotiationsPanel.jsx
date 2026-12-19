import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useOptionalSocket } from '../context/SocketContext';
import { formatCurrency } from '../utils/formatCurrency';

const STATUS_BADGES = {
  REQUEST_CREATED: { label: 'Inquiry Sent', tone: 'bg-primary-soft text-primary-container border-primary-container/20' },
  NEGOTIATING: { label: 'Negotiating', tone: 'bg-secondary-container/40 text-secondary border-secondary/20' },
  OFFER_RECEIVED: { label: 'Offer Received', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  AWAITING_BORROWER_APPROVAL: { label: 'Ready for Your Approval', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  AWAITING_LENDER_APPROVAL: { label: 'Awaiting Lender Approval', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  READY_FOR_BOOKING: { label: 'Confirming Booking', tone: 'bg-primary-soft text-primary-container border-primary-container/20' },
  BOOKING_CREATED: { label: 'Booking Confirmed', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  REJECTED: { label: 'Rejected', tone: 'bg-error/10 text-error border-error/20' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-surface-container-low text-on-surface-variant border-outline-variant' },
  EXPIRED: { label: 'Expired', tone: 'bg-surface-container-low text-on-surface-variant border-outline-variant' },
  FAILED: { label: 'Failed', tone: 'bg-error/10 text-error border-error/20' }
};

export default function BorrowerNegotiationsPanel({ onBookingCreated }) {
  const socketCtx = useOptionalSocket();
  const subscribe = socketCtx?.subscribe;

  const [negotiations, setNegotiations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState('');
  const [expandedDetails, setExpandedDetails] = useState({});
  const [counterPrices, setCounterPrices] = useState({});
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadNegotiations = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getNegotiations({ limit: 25 });
      setNegotiations(Array.isArray(res.negotiations) ? res.negotiations : []);
    } catch (err) {
      setError(err.message || 'Failed to load AI negotiations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNegotiations();
  }, [loadNegotiations]);

  useEffect(() => {
    if (!subscribe) return undefined;
    const events = [
      'agent:request_created',
      'agent:offer_created',
      'agent:counter_offer',
      'agent:offer_accepted',
      'agent:offer_rejected',
      'agent:approval_required',
      'agent:negotiation_updated',
      'agent:negotiation_expired'
    ];
    const unsubs = events.map((evt) =>
      subscribe(evt, () => {
        loadNegotiations();
      })
    );
    return () => {
      unsubs.forEach((unsub) => unsub && unsub());
    };
  }, [subscribe, loadNegotiations]);

  const toggleDetails = async (negId) => {
    if (expandedId === negId) {
      setExpandedId('');
      return;
    }
    setExpandedId(negId);
    try {
      const detail = await api.getNegotiationById(negId);
      if (detail?.negotiation) {
        setExpandedDetails((prev) => ({ ...prev, [negId]: detail.negotiation }));
      }
    } catch (err) {
      setError(err.message || 'Could not load offer history.');
    }
  };

  const handleAction = async (negId, actionFn, successMsg) => {
    setBusyId(negId);
    setError('');
    setFeedback('');
    try {
      const res = await actionFn();
      setFeedback(successMsg);
      await loadNegotiations();
      if (expandedId === negId) {
        const detail = await api.getNegotiationById(negId).catch(() => null);
        if (detail?.negotiation) {
          setExpandedDetails((prev) => ({ ...prev, [negId]: detail.negotiation }));
        }
      }
      if (res?.booking && onBookingCreated) {
        onBookingCreated(res.booking);
      }
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setBusyId('');
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2].map((i) => (
          <div key={i} className="h-28 bg-surface-container-low rounded-2xl animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="borrower-negotiations-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-display font-bold text-on-surface">
            AI Rental Negotiations ({negotiations.length})
          </h3>
          <p className="text-[11px] text-on-surface-variant">
            Compare negotiated daily rates, counter offers, and give final human approval before booking is confirmed.
          </p>
        </div>
        <Link
          to="/ai-planner"
          className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold hover:bg-primary-container transition-colors"
        >
          + Start AI Search
        </Link>
      </div>

      {error && (
        <div role="alert" className="px-4 py-2.5 rounded-xl bg-error/10 border border-error/25 text-xs text-error font-semibold">
          {error}
        </div>
      )}
      {feedback && (
        <div role="status" className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold">
          {feedback}
        </div>
      )}

      {negotiations.length === 0 ? (
        <div className="p-10 text-center rounded-2xl border border-dashed border-outline-variant bg-surface-container-low/40 flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-4xl text-primary-container">handshake</span>
          <h4 className="text-sm font-bold text-on-surface">No AI Negotiations Yet</h4>
          <p className="text-xs text-on-surface-variant max-w-md">
            Ask the BorrowHub AI Agent in AI Planner to find verified nearby equipment and negotiate rental terms with lender agents.
          </p>
          <Link
            to="/ai-planner"
            className="px-5 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-bold"
          >
            Open Borrower AI Agent
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {negotiations.map((neg) => {
            const meta = STATUS_BADGES[neg.status] || {
              label: neg.status,
              tone: 'bg-surface-container-low text-on-surface border-outline-variant'
            };
            const isTerminal = ['BOOKING_CREATED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(neg.status);
            const isBusy = busyId === neg._id;
            const currentOffer = neg.currentOffer;
            const totalWithExtras =
              (currentOffer?.rentalTotal || 0) + (currentOffer?.deliveryFee || 0);
            const detail = expandedDetails[neg._id];
            const counterVal = counterPrices[neg._id] ?? '';

            return (
              <div
                key={neg._id}
                className="bg-surface-bright rounded-2xl border border-outline-variant p-5 flex flex-col gap-4 shadow-2xs"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-on-surface">
                        {neg.equipment?.title || 'Equipment'}
                      </h4>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${meta.tone}`}>
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        Round {neg.roundCount}/{neg.maxRounds}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Lender: <strong className="text-on-surface">{neg.lender?.name || 'Lender'}</strong> •{' '}
                      {new Date(neg.startDate).toLocaleDateString()} – {new Date(neg.endDate).toLocaleDateString()} (
                      {neg.rentalDays} day{neg.rentalDays > 1 ? 's' : ''})
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                    <div className="px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant">
                      <span className="text-on-surface-variant block text-[10px]">Current Offer</span>
                      <strong className="text-primary-container font-bold">
                        {formatCurrency(currentOffer?.dailyPrice ?? 0)}/day
                      </strong>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant">
                      <span className="text-on-surface-variant block text-[10px]">Rental + Delivery</span>
                      <strong className="text-on-surface font-bold">
                        {formatCurrency(totalWithExtras)}
                      </strong>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant">
                      <span className="text-on-surface-variant block text-[10px]">Deposit Hold</span>
                      <strong className="text-on-surface font-bold">
                        {formatCurrency(currentOffer?.securityDeposit ?? 0)}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Human Approval & Action Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-outline-variant">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-on-surface-variant">
                    <span>Your Approval: <strong>{neg.borrowerApproved ? 'Confirmed' : 'Pending'}</strong></span>
                    <span>Lender Approval: <strong>{neg.lenderApproved ? 'Confirmed' : 'Pending'}</strong></span>
                    <button
                      type="button"
                      onClick={() => toggleDetails(neg._id)}
                      className="text-primary font-bold hover:underline cursor-pointer"
                    >
                      {expandedId === neg._id ? 'Hide Offer History' : 'Inspect Offer History'}
                    </button>
                    {neg.lender?._id && (
                      <Link
                        to={`/messages?user=${encodeURIComponent(neg.lender._id)}`}
                        className="text-primary-container font-bold hover:underline"
                      >
                        Open Chat Thread →
                      </Link>
                    )}
                    {neg.booking && (
                      <Link
                        to={`/booking/${typeof neg.booking === 'object' ? neg.booking._id : neg.booking}`}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold border border-emerald-200 hover:underline"
                      >
                        View Booking →
                      </Link>
                    )}
                  </div>

                  {!isTerminal && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        placeholder="Counter ₹/day"
                        value={counterVal}
                        onChange={(e) =>
                          setCounterPrices((prev) => ({ ...prev, [neg._id]: e.target.value }))
                        }
                        className="w-28 px-2.5 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !counterVal}
                        onClick={() =>
                          handleAction(
                            neg._id,
                            () =>
                              api.submitNegotiationOffer(neg._id, {
                                dailyPrice: Number(counterVal),
                                messageText: `Borrower counter-offer at ₹${Number(counterVal)}/day`
                              }),
                            'Counter-offer submitted to lender agent.'
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-outline-variant text-xs font-bold hover:bg-surface-container-low disabled:opacity-50 cursor-pointer"
                      >
                        Counter
                      </button>

                      {!neg.borrowerApproved && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleAction(
                              neg._id,
                              () => api.approveNegotiation(neg._id),
                              'Your approval has been recorded.'
                            )
                          }
                          className="px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-bold hover:bg-primary-container disabled:opacity-50 cursor-pointer"
                        >
                          {neg.lenderApproved ? 'Approve & Create Booking' : 'Approve Terms'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(
                            neg._id,
                            () => api.rejectNegotiation(neg._id, 'Declined by borrower'),
                            'Offer rejected.'
                          )
                        }
                        className="px-3 py-2 rounded-lg bg-error/10 text-error text-xs font-bold hover:bg-error/20 disabled:opacity-50 cursor-pointer"
                      >
                        Reject
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(
                            neg._id,
                            () => api.cancelNegotiation(neg._id, 'Cancelled by borrower'),
                            'Negotiation cancelled.'
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-outline-variant text-on-surface-variant text-xs font-semibold hover:bg-surface-container-low disabled:opacity-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                {/* Expanded Offer History */}
                {expandedId === neg._id && detail?.offers && (
                  <div className="pt-3 border-t border-outline-variant space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                      Offer History ({detail.offers.length})
                    </span>
                    <div className="space-y-2">
                      {detail.offers.map((offer) => (
                        <div
                          key={offer._id}
                          className="px-3 py-2 rounded-xl bg-surface-container-low/60 border border-outline-variant text-xs flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <strong className="text-on-surface">
                              Round {offer.roundNumber} · {offer.proposedByRole?.replace('_', ' ')}
                            </strong>{' '}
                            <span className="text-[10px] px-2 py-0.5 rounded bg-surface-bright border border-outline-variant ml-1">
                              {offer.dispatchMode}
                            </span>
                            {offer.rationale && (
                              <p className="text-[11px] text-on-surface-variant mt-0.5">{offer.rationale}</p>
                            )}
                          </div>
                          <div className="text-right tabular-nums">
                            <strong className="text-primary-container">{formatCurrency(offer.dailyPrice)}/day</strong>
                            <span className="block text-[10px] text-on-surface-variant">{offer.approvalStatus}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
