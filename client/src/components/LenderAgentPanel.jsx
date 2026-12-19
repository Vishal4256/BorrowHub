import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useOptionalSocket } from '../context/SocketContext';
import { formatCurrency } from '../utils/formatCurrency';

const STATUS_META = {
  REQUEST_CREATED: { label: 'New Request', tone: 'bg-primary-soft text-primary-container border-primary-container/20' },
  NEGOTIATING: { label: 'Negotiating', tone: 'bg-secondary-container/40 text-secondary border-secondary/20' },
  OFFER_RECEIVED: { label: 'Offer Received', tone: 'bg-primary-soft text-primary-container border-primary-container/20' },
  AWAITING_LENDER_APPROVAL: { label: 'Needs Your Approval', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  AWAITING_BORROWER_APPROVAL: { label: 'Awaiting Borrower', tone: 'bg-surface-container-low text-on-surface border-outline-variant' },
  READY_FOR_BOOKING: { label: 'Ready for Booking', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  BOOKING_CREATED: { label: 'Booking Confirmed', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  REJECTED: { label: 'Rejected', tone: 'bg-error/10 text-error border-error/20' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-surface-container-low text-on-surface-variant border-outline-variant' },
  EXPIRED: { label: 'Expired', tone: 'bg-surface-container-low text-on-surface-variant border-outline-variant' },
  FAILED: { label: 'Failed', tone: 'bg-error/10 text-error border-error/20' }
};

const EMPTY_FORM = {
  enabled: false,
  mode: 'manual',
  listedPrice: '',
  minimumPrice: '',
  maxDiscountPercent: 0,
  negotiationEnabled: false,
  autoResponseEnabled: false,
  autoAcceptWithinPolicy: false,
  minRentalDays: 1,
  maxRentalDays: 30,
  pickupPreference: 'locker',
  deliveryAvailable: false,
  deliveryFee: 0,
  securityDeposit: '',
  maxNegotiationRounds: 4,
  cancellationPolicy: 'Standard cancellation prior to pickup.',
  specialConditions: '',
  blockedDateRanges: [],
  responsePreferences: {
    tone: 'professional',
    includeDeliveryInfo: true
  },
  internalNotes: ''
};

function mapConfigToForm(cfg, selectedEquipment) {
  if (!cfg) {
    return {
      ...EMPTY_FORM,
      listedPrice: selectedEquipment?.pricePerDay ?? '',
      securityDeposit: selectedEquipment?.deposit ?? ''
    };
  }
  return {
    enabled: Boolean(cfg.enabled),
    mode: cfg.mode || 'manual',
    listedPrice: selectedEquipment
      ? cfg.listedPrice ?? selectedEquipment.pricePerDay ?? ''
      : cfg.listedPrice ?? '',
    minimumPrice: cfg.minimumPrice ?? '',
    maxDiscountPercent: cfg.maxDiscountPercent ?? 0,
    negotiationEnabled: Boolean(cfg.negotiationEnabled),
    autoResponseEnabled: Boolean(cfg.autoResponseEnabled),
    autoAcceptWithinPolicy: Boolean(cfg.autoAcceptWithinPolicy),
    minRentalDays: cfg.minRentalDays ?? 1,
    maxRentalDays: cfg.maxRentalDays ?? 30,
    pickupPreference: cfg.pickupPreference || 'locker',
    deliveryAvailable: Boolean(cfg.deliveryAvailable),
    deliveryFee: cfg.deliveryFee ?? 0,
    securityDeposit: cfg.securityDeposit ?? selectedEquipment?.deposit ?? '',
    maxNegotiationRounds: cfg.maxNegotiationRounds ?? 4,
    cancellationPolicy: cfg.cancellationPolicy || 'Standard cancellation prior to pickup.',
    specialConditions: cfg.specialConditions || '',
    blockedDateRanges: Array.isArray(cfg.blockedDateRanges)
      ? cfg.blockedDateRanges.map((r) => ({
          startDate: r.startDate ? String(r.startDate).slice(0, 10) : '',
          endDate: r.endDate ? String(r.endDate).slice(0, 10) : '',
          reason: r.reason || ''
        }))
      : [],
    responsePreferences: {
      tone: cfg.responsePreferences?.tone || 'professional',
      includeDeliveryInfo: cfg.responsePreferences?.includeDeliveryInfo !== false
    },
    internalNotes: cfg.internalNotes || ''
  };
}

export default function LenderAgentPanel({ inventory = [], onBookingCreated }) {
  const socketCtx = useOptionalSocket();
  const subscribe = socketCtx?.subscribe;

  const [selectedEquipmentId, setSelectedEquipmentId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState({ type: '', message: '' });

  const [newBlockedStart, setNewBlockedStart] = useState('');
  const [newBlockedEnd, setNewBlockedEnd] = useState('');
  const [newBlockedReason, setNewBlockedReason] = useState('');

  // Policy dry-run simulator
  const [simPrice, setSimPrice] = useState('');
  const [simStartDate, setSimStartDate] = useState('');
  const [simEndDate, setSimEndDate] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState(null);

  // Negotiations & Activity
  const [negotiations, setNegotiations] = useState([]);
  const [loadingNegotiations, setLoadingNegotiations] = useState(true);
  const [counterDrafts, setCounterDrafts] = useState({});
  const [negotiationBusyId, setNegotiationBusyId] = useState('');
  const [negotiationError, setNegotiationError] = useState('');
  const [negotiationSuccess, setNegotiationSuccess] = useState('');

  const [activityLogs, setActivityLogs] = useState([]);
  const [loadingActivity, setLoadingActivity] = useState(true);

  const selectedEquipment = useMemo(
    () => inventory.find((item) => String(item._id) === String(selectedEquipmentId)) || null,
    [inventory, selectedEquipmentId]
  );

  const loadConfig = useCallback(async (eqId) => {
    try {
      setLoadingConfig(true);
      setConfigFeedback({ type: '', message: '' });
      const data = await api.getAgentConfiguration(eqId || undefined);
      const cfg = eqId ? data.configuration : data.defaultConfiguration;
      const eq = inventory.find((item) => String(item._id) === String(eqId)) || null;
      setForm(mapConfigToForm(cfg, eq));
      setSimResult(null);
    } catch (err) {
      setConfigFeedback({ type: 'error', message: err.message || 'Failed to load AI Agent settings.' });
    } finally {
      setLoadingConfig(false);
    }
  }, [inventory]);

  const loadNegotiationsAndLogs = useCallback(async () => {
    try {
      setLoadingNegotiations(true);
      setLoadingActivity(true);
      const [negRes, logRes] = await Promise.all([
        api.getNegotiations({ limit: 20 }),
        api.getAgentActivity({ limit: 15 })
      ]);
      setNegotiations(Array.isArray(negRes.negotiations) ? negRes.negotiations : []);
      setActivityLogs(Array.isArray(logRes.logs) ? logRes.logs : []);
    } catch (err) {
      setNegotiationError(err.message || 'Failed to load lender agent negotiations.');
    } finally {
      setLoadingNegotiations(false);
      setLoadingActivity(false);
    }
  }, []);

  useEffect(() => {
    loadConfig(selectedEquipmentId);
  }, [selectedEquipmentId, loadConfig]);

  useEffect(() => {
    loadNegotiationsAndLogs();
  }, [loadNegotiationsAndLogs]);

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
        loadNegotiationsAndLogs();
      })
    );
    return () => {
      unsubs.forEach((unsub) => unsub && unsub());
    };
  }, [subscribe, loadNegotiationsAndLogs]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigFeedback({ type: '', message: '' });

    try {
      const payload = {
        equipmentId: selectedEquipmentId || null,
        enabled: form.enabled,
        mode: form.mode,
        minimumPrice: form.minimumPrice === '' ? null : Number(form.minimumPrice),
        maxDiscountPercent: Number(form.maxDiscountPercent || 0),
        negotiationEnabled: form.negotiationEnabled,
        autoResponseEnabled: form.autoResponseEnabled,
        autoAcceptWithinPolicy: form.autoAcceptWithinPolicy,
        minRentalDays: Number(form.minRentalDays || 1),
        maxRentalDays: Number(form.maxRentalDays || 30),
        pickupPreference: form.pickupPreference,
        deliveryAvailable: form.deliveryAvailable,
        deliveryFee: Number(form.deliveryFee || 0),
        securityDeposit: form.securityDeposit === '' ? null : Number(form.securityDeposit),
        maxNegotiationRounds: Number(form.maxNegotiationRounds || 4),
        cancellationPolicy: form.cancellationPolicy,
        specialConditions: form.specialConditions,
        blockedDateRanges: form.blockedDateRanges.filter((r) => r.startDate && r.endDate),
        responsePreferences: form.responsePreferences,
        internalNotes: form.internalNotes
      };
      if (!selectedEquipmentId && form.listedPrice !== '') {
        payload.listedPrice = Number(form.listedPrice);
      }

      const data = await api.updateAgentConfiguration(payload);
      setForm(mapConfigToForm(data.configuration, selectedEquipment));
      setConfigFeedback({
        type: 'success',
        message: selectedEquipment
          ? `Saved AI Agent policy for "${selectedEquipment.title}".`
          : 'Saved default Lender AI Agent policy.'
      });
      loadNegotiationsAndLogs();
    } catch (err) {
      setConfigFeedback({ type: 'error', message: err.message || 'Could not save AI Agent policy.' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddBlockedRange = () => {
    if (!newBlockedStart || !newBlockedEnd) return;
    setForm((prev) => ({
      ...prev,
      blockedDateRanges: [
        ...prev.blockedDateRanges,
        { startDate: newBlockedStart, endDate: newBlockedEnd, reason: newBlockedReason.trim() }
      ]
    }));
    setNewBlockedStart('');
    setNewBlockedEnd('');
    setNewBlockedReason('');
  };

  const handleRemoveBlockedRange = (idx) => {
    setForm((prev) => ({
      ...prev,
      blockedDateRanges: prev.blockedDateRanges.filter((_, i) => i !== idx)
    }));
  };

  const handleEvaluateDryRun = async () => {
    if (!selectedEquipmentId || !simPrice) return;
    setSimLoading(true);
    setSimResult(null);
    try {
      const data = await api.evaluateOfferDraft({
        equipmentId: selectedEquipmentId,
        proposedDailyPrice: Number(simPrice),
        startDate: simStartDate || undefined,
        endDate: simEndDate || undefined,
        pickupMethod: form.pickupPreference === 'both' ? 'locker' : form.pickupPreference
      });
      setSimResult(data);
    } catch (err) {
      setSimResult({ error: err.message || 'Failed to evaluate test offer.' });
    } finally {
      setSimLoading(false);
    }
  };

  const runNegotiationAction = async (negotiationId, actionFn, successMsg) => {
    setNegotiationBusyId(negotiationId);
    setNegotiationError('');
    setNegotiationSuccess('');
    try {
      const res = await actionFn();
      setNegotiationSuccess(successMsg);
      await loadNegotiationsAndLogs();
      if (res?.booking && onBookingCreated) {
        onBookingCreated(res.booking);
      }
    } catch (err) {
      setNegotiationError(err.message || 'Negotiation action failed.');
    } finally {
      setNegotiationBusyId('');
    }
  };

  const pendingApprovals = negotiations.filter((n) => n.status === 'AWAITING_LENDER_APPROVAL');
  const activeNegotiations = negotiations.filter(
    (n) => !['BOOKING_CREATED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(n.status)
  );
  const completedNegotiations = negotiations.filter((n) =>
    ['BOOKING_CREATED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(n.status)
  );

  return (
    <div className="flex flex-col gap-8" data-testid="lender-agent-panel">
      {/* Pending Approvals Callout */}
      {pendingApprovals.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/70 p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-amber-700">gavel</span>
              <h2 className="text-base font-display font-bold text-amber-950">
                Agent Approvals Waiting ({pendingApprovals.length})
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-amber-800">
              Manual / Assisted safety rule: outgoing agent decisions require your confirmation.
            </span>
          </div>
          <div className="flex flex-col gap-3">
            {pendingApprovals.map((neg) => {
              const draft = neg.pendingLenderDraft;
              const isBusy = negotiationBusyId === neg._id;
              return (
                <div
                  key={neg._id}
                  className="bg-surface-bright rounded-xl border border-amber-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-on-surface">
                        {neg.equipment?.title || 'Equipment'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold">
                        {draft?.decision ? `Draft: ${draft.decision}` : 'Awaiting Lender Approval'}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Borrower: <strong className="text-on-surface">{neg.borrower?.name || 'Borrower'}</strong> •{' '}
                      {neg.rentalDays} day(s) • Current offer:{' '}
                      <strong className="text-on-surface">{formatCurrency(neg.currentOffer?.dailyPrice ?? 0)}/day</strong>
                      {draft?.dailyPrice !== null && draft?.dailyPrice !== undefined && (
                        <> → Proposed counter: <strong>{formatCurrency(draft.dailyPrice)}/day</strong></>
                      )}
                    </p>
                    {draft?.messageText && (
                      <p className="text-xs text-on-surface bg-surface-container-low rounded-lg px-3 py-2 border border-outline-variant">
                        Draft reply: &ldquo;{draft.messageText}&rdquo;
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        runNegotiationAction(
                          neg._id,
                          () => api.approveNegotiation(neg._id),
                          'Approved negotiation draft and notified borrower.'
                        )
                      }
                      className="px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-bold hover:bg-primary-container transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Approve & Dispatch
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        runNegotiationAction(
                          neg._id,
                          () => api.rejectNegotiation(neg._id, 'Declined by lender'),
                          'Negotiation declined.'
                        )
                      }
                      className="px-3 py-2 rounded-lg bg-error/10 text-error text-xs font-bold hover:bg-error/20 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Configuration Grid */}
      <section className="bg-surface-bright rounded-2xl border border-outline-variant p-6 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-outline-variant">
          <div>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary-container">smart_toy</span>
              <h2 className="text-lg font-display font-bold text-on-surface">Lender AI Agent Configuration</h2>
            </div>
            <p className="text-xs text-on-surface-variant mt-1">
              Set deterministic price floors, discount caps, rental rules, and approval modes. Private floors are enforced server-side and never shared with borrowers.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="lender-agent-scope" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
              Scope:
            </label>
            <select
              id="lender-agent-scope"
              value={selectedEquipmentId}
              onChange={(e) => setSelectedEquipmentId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-outline-variant bg-surface-bright text-xs font-semibold text-on-surface"
            >
              <option value="">Default Lender Policy (All Listings)</option>
              {inventory.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.title} ({formatCurrency(item.pricePerDay)}/day)
                </option>
              ))}
            </select>
          </div>
        </div>

        {configFeedback.message && (
          <div
            role="status"
            className={`mt-4 px-4 py-3 rounded-xl text-xs font-semibold border ${
              configFeedback.type === 'error'
                ? 'bg-error/10 text-error border-error/20'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {configFeedback.message}
          </div>
        )}

        {loadingConfig ? (
          <div className="py-10 text-center text-xs text-on-surface-variant">Loading agent settings...</div>
        ) : (
          <form onSubmit={handleSaveConfig} className="mt-6 flex flex-col gap-6">
            {/* Activation & Mode */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="flex items-start gap-3 p-4 rounded-xl border border-outline-variant bg-surface-container-low/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="mt-1"
                />
                <div>
                  <span className="text-xs font-bold text-on-surface block">Enable Lender AI Agent</span>
                  <span className="text-[11px] text-on-surface-variant">
                    Allow BorrowHub orchestrator to evaluate incoming borrower offers.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 rounded-xl border border-outline-variant bg-surface-container-low/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.negotiationEnabled}
                  onChange={(e) => setForm((prev) => ({ ...prev, negotiationEnabled: e.target.checked }))}
                  className="mt-1"
                />
                <div>
                  <span className="text-xs font-bold text-on-surface block">Enable Price Negotiation</span>
                  <span className="text-[11px] text-on-surface-variant">
                    Allow counter-offers between listed price and private floor.
                  </span>
                </div>
              </label>

              <div className="p-4 rounded-xl border border-outline-variant bg-surface-container-low/50 flex flex-col gap-1.5">
                <label htmlFor="agent-mode-select" className="text-xs font-bold text-on-surface">
                  Automation Mode
                </label>
                <select
                  id="agent-mode-select"
                  value={form.mode}
                  onChange={(e) => setForm((prev) => ({ ...prev, mode: e.target.value }))}
                  className="px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs font-semibold text-on-surface"
                >
                  <option value="manual">Manual (Approve every response)</option>
                  <option value="assisted">Assisted (Auto-counter, approve acceptance)</option>
                  <option value="autonomous">Autonomous (Negotiate within strict limits)</option>
                </select>
                {form.mode === 'autonomous' && (
                  <span className="text-[11px] text-amber-700 font-semibold">
                    Final booking confirmation still requires your human approval before Booking creation.
                  </span>
                )}
              </div>
            </div>

            {/* Pricing & Private Guardrails */}
            <div className="p-5 rounded-xl border border-outline-variant bg-primary-soft/20 flex flex-col gap-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-primary-container">lock</span>
                  <h3 className="text-sm font-bold text-on-surface">Private Pricing &amp; Discount Rules</h3>
                </div>
                <span className="text-[11px] font-semibold text-primary-container">
                  Never visible to borrowers, embeddings, or logs
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="agent-listed-price" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                    Listed Daily Price (₹)
                  </label>
                  <input
                    id="agent-listed-price"
                    type="number"
                    min="0"
                    disabled={Boolean(selectedEquipment)}
                    value={form.listedPrice}
                    onChange={(e) => setForm((prev) => ({ ...prev, listedPrice: e.target.value }))}
                    placeholder="e.g. 1000"
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs disabled:opacity-60"
                  />
                </div>
                <div>
                  <label htmlFor="agent-minimum-price" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                    Private Minimum Price (₹/day)
                  </label>
                  <input
                    id="agent-minimum-price"
                    type="number"
                    min="0"
                    value={form.minimumPrice}
                    onChange={(e) => setForm((prev) => ({ ...prev, minimumPrice: e.target.value }))}
                    placeholder="Strict floor (e.g. 750)"
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="agent-max-discount" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                    Private Max Discount (%)
                  </label>
                  <input
                    id="agent-max-discount"
                    type="number"
                    min="0"
                    max="80"
                    value={form.maxDiscountPercent}
                    onChange={(e) => setForm((prev) => ({ ...prev, maxDiscountPercent: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="agent-max-rounds" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                    Max Negotiation Rounds
                  </label>
                  <input
                    id="agent-max-rounds"
                    type="number"
                    min="1"
                    max="10"
                    value={form.maxNegotiationRounds}
                    onChange={(e) => setForm((prev) => ({ ...prev, maxNegotiationRounds: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoResponseEnabled}
                    onChange={(e) => setForm((prev) => ({ ...prev, autoResponseEnabled: e.target.checked }))}
                  />
                  Auto-send policy-approved counter-offers
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoAcceptWithinPolicy}
                    onChange={(e) => setForm((prev) => ({ ...prev, autoAcceptWithinPolicy: e.target.checked }))}
                  />
                  Mark offers meeting floor ready for dual approval automatically
                </label>
              </div>
            </div>

            {/* Duration, Pickup, Delivery, Deposit */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label htmlFor="agent-min-days" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Min Rental Days
                </label>
                <input
                  id="agent-min-days"
                  type="number"
                  min="1"
                  max="365"
                  value={form.minRentalDays}
                  onChange={(e) => setForm((prev) => ({ ...prev, minRentalDays: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-max-days" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Max Rental Days
                </label>
                <input
                  id="agent-max-days"
                  type="number"
                  min="1"
                  max="365"
                  value={form.maxRentalDays}
                  onChange={(e) => setForm((prev) => ({ ...prev, maxRentalDays: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-pickup-pref" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Pickup Preference
                </label>
                <select
                  id="agent-pickup-pref"
                  value={form.pickupPreference}
                  onChange={(e) => setForm((prev) => ({ ...prev, pickupPreference: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                >
                  <option value="locker">Smart Locker</option>
                  <option value="self_pickup">Self Pickup</option>
                  <option value="delivery">Delivery Only</option>
                  <option value="both">Pickup &amp; Delivery</option>
                </select>
              </div>
              <div>
                <label htmlFor="agent-deposit" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Security Deposit (₹)
                </label>
                <input
                  id="agent-deposit"
                  type="number"
                  min="0"
                  value={form.securityDeposit}
                  onChange={(e) => setForm((prev) => ({ ...prev, securityDeposit: e.target.value }))}
                  placeholder="Default listing deposit"
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-delivery-fee" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Delivery Fee (₹)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label="Delivery Available"
                    checked={form.deliveryAvailable}
                    onChange={(e) => setForm((prev) => ({ ...prev, deliveryAvailable: e.target.checked }))}
                  />
                  <input
                    id="agent-delivery-fee"
                    type="number"
                    min="0"
                    disabled={!form.deliveryAvailable}
                    value={form.deliveryFee}
                    onChange={(e) => setForm((prev) => ({ ...prev, deliveryFee: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            {/* Terms, Tone & Private Notes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="agent-cancellation" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Cancellation Policy
                </label>
                <textarea
                  id="agent-cancellation"
                  rows={2}
                  value={form.cancellationPolicy}
                  onChange={(e) => setForm((prev) => ({ ...prev, cancellationPolicy: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-special-conditions" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Special Rental Conditions (Borrower-Visible)
                </label>
                <textarea
                  id="agent-special-conditions"
                  rows={2}
                  value={form.specialConditions}
                  onChange={(e) => setForm((prev) => ({ ...prev, specialConditions: e.target.value }))}
                  placeholder="e.g. Return batteries charged; indoor use preferred."
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-tone" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Agent Response Tone
                </label>
                <select
                  id="agent-tone"
                  value={form.responsePreferences.tone}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      responsePreferences: { ...prev.responsePreferences, tone: e.target.value }
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                >
                  <option value="professional">Professional</option>
                  <option value="friendly">Friendly</option>
                  <option value="concise">Concise</option>
                </select>
              </div>
              <div>
                <label htmlFor="agent-internal-notes" className="block text-[11px] font-bold text-on-surface-variant mb-1">
                  Private Internal Strategy Notes
                </label>
                <input
                  id="agent-internal-notes"
                  type="text"
                  value={form.internalNotes}
                  onChange={(e) => setForm((prev) => ({ ...prev, internalNotes: e.target.value }))}
                  placeholder="Private notes never exposed to borrowers"
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
              </div>
            </div>

            {/* Blocked Date Ranges */}
            <div className="p-4 rounded-xl border border-outline-variant bg-surface-container-low/40 flex flex-col gap-3">
              <span className="text-xs font-bold text-on-surface">Blocked Unavailable Date Ranges</span>
              {form.blockedDateRanges.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {form.blockedDateRanges.map((range, idx) => (
                    <span
                      key={`${range.startDate}-${range.endDate}-${idx}`}
                      className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-bright border border-outline-variant text-[11px] font-semibold"
                    >
                      <span>
                        {range.startDate} to {range.endDate}
                        {range.reason ? ` (${range.reason})` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveBlockedRange(idx)}
                        className="text-error font-bold cursor-pointer"
                        aria-label="Remove blocked date range"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="date"
                  aria-label="Blocked range start date"
                  value={newBlockedStart}
                  onChange={(e) => setNewBlockedStart(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
                <input
                  type="date"
                  aria-label="Blocked range end date"
                  value={newBlockedEnd}
                  onChange={(e) => setNewBlockedEnd(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
                <input
                  type="text"
                  placeholder="Reason (optional)"
                  value={newBlockedReason}
                  onChange={(e) => setNewBlockedReason(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddBlockedRange}
                  className="px-3 py-2 rounded-lg bg-surface-bright border border-outline-variant text-xs font-bold hover:bg-surface-container-low cursor-pointer"
                >
                  + Add Blocked Dates
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              {selectedEquipmentId ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    placeholder="Test price ₹/day"
                    value={simPrice}
                    onChange={(e) => setSimPrice(e.target.value)}
                    className="w-36 px-3 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                  />
                  <input
                    type="date"
                    aria-label="Test start date"
                    value={simStartDate}
                    onChange={(e) => setSimStartDate(e.target.value)}
                    className="px-2 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                  />
                  <input
                    type="date"
                    aria-label="Test end date"
                    value={simEndDate}
                    onChange={(e) => setSimEndDate(e.target.value)}
                    className="px-2 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleEvaluateDryRun}
                    disabled={simLoading || !simPrice}
                    className="px-4 py-2 rounded-xl border border-primary-container text-primary-container text-xs font-bold hover:bg-primary-soft/50 disabled:opacity-50 cursor-pointer"
                  >
                    {simLoading ? 'Testing...' : 'Test Offer Policy'}
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-on-surface-variant">
                  Select a specific listing above to run a policy dry-run check.
                </span>
              )}

              <button
                type="submit"
                disabled={savingConfig}
                className="px-6 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-bold hover:bg-primary-container transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingConfig ? 'Saving Policy...' : 'Save Agent Settings'}
              </button>
            </div>

            {simResult && (
              <div className="p-4 rounded-xl border border-outline-variant bg-surface-container-low text-xs">
                {simResult.error ? (
                  <p className="text-error font-semibold">{simResult.error}</p>
                ) : (
                  <div className="space-y-1">
                    <p className="font-bold text-on-surface">
                      Policy Decision: <span className="text-primary-container">{simResult.policyDecision?.decision}</span>{' '}
                      {simResult.policyDecision?.recommendedCounterPrice
                        ? `(Counter ₹${simResult.policyDecision.recommendedCounterPrice}/day)`
                        : ''}
                    </p>
                    <p className="text-on-surface-variant">{simResult.policyDecision?.reason}</p>
                    {simResult.draftResponse?.messageText && (
                      <p className="italic text-on-surface">&ldquo;{simResult.draftResponse.messageText}&rdquo;</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </section>

      {/* Active & Past Negotiations */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-lg font-display font-bold text-on-surface">
            Negotiations ({activeNegotiations.length} active, {completedNegotiations.length} closed)
          </h2>
          {negotiationError && <span className="text-xs font-semibold text-error">{negotiationError}</span>}
          {negotiationSuccess && <span className="text-xs font-semibold text-emerald-700">{negotiationSuccess}</span>}
        </div>

        {loadingNegotiations ? (
          <div className="p-6 rounded-2xl border border-outline-variant bg-surface-bright text-xs text-on-surface-variant">
            Loading negotiations...
          </div>
        ) : negotiations.length === 0 ? (
          <div className="p-8 rounded-2xl border border-outline-variant bg-surface-bright text-center text-xs text-on-surface-variant">
            No AI negotiations yet. Once enabled, borrower inquiries and counter-offers will appear here in real time.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {negotiations.map((neg) => {
              const meta = STATUS_META[neg.status] || {
                label: neg.status,
                tone: 'bg-surface-container-low text-on-surface border-outline-variant'
              };
              const isTerminal = ['BOOKING_CREATED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(neg.status);
              const isBusy = negotiationBusyId === neg._id;
              const counterVal = counterDrafts[neg._id] ?? '';

              return (
                <div
                  key={neg._id}
                  className="bg-surface-bright rounded-2xl border border-outline-variant p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-on-surface">{neg.equipment?.title || 'Equipment'}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${meta.tone}`}>
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        Round {neg.roundCount}/{neg.maxRounds}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Borrower: <strong className="text-on-surface">{neg.borrower?.name || 'Borrower'}</strong> •{' '}
                      {neg.rentalDays} day(s) • Current offer:{' '}
                      <strong className="text-on-surface tabular-nums">
                        {formatCurrency(neg.currentOffer?.dailyPrice ?? 0)}/day
                      </strong>{' '}
                      (Total rental {formatCurrency(neg.currentOffer?.rentalTotal ?? 0)})
                    </p>
                    <div className="flex flex-wrap gap-3 text-[11px] text-on-surface-variant">
                      <span>Borrower approved: {neg.borrowerApproved ? 'Yes' : 'No'}</span>
                      <span>Lender approved: {neg.lenderApproved ? 'Yes' : 'No'}</span>
                      {neg.booking && (
                        <Link
                          to={`/booking/${typeof neg.booking === 'object' ? neg.booking._id : neg.booking}`}
                          className="text-primary-container font-bold hover:underline"
                        >
                          View Confirmed Booking →
                        </Link>
                      )}
                      {neg.borrower?._id && (
                        <Link
                          to={`/messages?user=${encodeURIComponent(neg.borrower._id)}`}
                          className="text-primary font-bold hover:underline"
                        >
                          Open Thread →
                        </Link>
                      )}
                    </div>
                  </div>

                  {!isTerminal && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        placeholder="Counter ₹/day"
                        value={counterVal}
                        onChange={(e) =>
                          setCounterDrafts((prev) => ({ ...prev, [neg._id]: e.target.value }))
                        }
                        className="w-28 px-2.5 py-2 rounded-lg border border-outline-variant bg-surface-bright text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !counterVal}
                        onClick={() =>
                          runNegotiationAction(
                            neg._id,
                            () =>
                              api.submitNegotiationOffer(neg._id, {
                                dailyPrice: Number(counterVal),
                                messageText: `Lender counter-offer at ₹${Number(counterVal)}/day`
                              }),
                            'Counter-offer sent to borrower.'
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-outline-variant text-xs font-bold hover:bg-surface-container-low disabled:opacity-50 cursor-pointer"
                      >
                        Counter
                      </button>
                      {!neg.lenderApproved && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            runNegotiationAction(
                              neg._id,
                              () => api.approveNegotiation(neg._id),
                              'Lender approval recorded.'
                            )
                          }
                          className="px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-bold hover:bg-primary-container disabled:opacity-50 cursor-pointer"
                        >
                          Approve Terms
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          runNegotiationAction(
                            neg._id,
                            () => api.rejectNegotiation(neg._id, 'Declined by lender'),
                            'Negotiation rejected.'
                          )
                        }
                        className="px-3 py-2 rounded-lg bg-error/10 text-error text-xs font-bold hover:bg-error/20 disabled:opacity-50 cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Sanitized Agent Activity Audit Trail */}
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-display font-bold text-on-surface">Recent Agent Activity Log</h2>
        {loadingActivity ? (
          <div className="p-4 rounded-xl border border-outline-variant bg-surface-bright text-xs text-on-surface-variant">
            Loading agent activity...
          </div>
        ) : activityLogs.length === 0 ? (
          <div className="p-5 rounded-xl border border-outline-variant bg-surface-bright text-xs text-on-surface-variant">
            No agent execution activity recorded yet.
          </div>
        ) : (
          <div className="bg-surface-bright rounded-2xl border border-outline-variant overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-low/50 text-[11px] uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 px-4 font-bold">Time</th>
                  <th className="py-3 px-4 font-bold">Agent / Tool</th>
                  <th className="py-3 px-4 font-bold">Decision</th>
                  <th className="py-3 px-4 font-bold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {activityLogs.map((log) => (
                  <tr key={log._id} className="hover:bg-surface-container-low/30">
                    <td className="py-2.5 px-4 text-on-surface-variant whitespace-nowrap">
                      {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-on-surface">
                      {log.agentType || 'agent'} • {log.toolName || log.action || 'action'}
                    </td>
                    <td className="py-2.5 px-4 text-on-surface-variant">
                      {log.decision || '—'}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          log.status === 'blocked' || log.status === 'error'
                            ? 'bg-error/10 text-error'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {log.status || 'ok'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
