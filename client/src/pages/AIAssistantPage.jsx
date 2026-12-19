import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { projectScenarios } from '../data/aiKnowledge';
import { runGsapContext } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

export default function AIAssistantPage({ onOpenListItemModal }) {
  const [assistantMode, setAssistantMode] = useState('agent'); // 'agent' | 'rig'

  // Borrower AI Agent state (Phases 2, 4, 5)
  const [agentQuery, setAgentQuery] = useState('');
  const [agentStartDate, setAgentStartDate] = useState('');
  const [agentEndDate, setAgentEndDate] = useState('');
  const [agentMaxPrice, setAgentMaxPrice] = useState('');
  const [agentLocation, setAgentLocation] = useState('');
  const [agentPickup, setAgentPickup] = useState('');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentError, setAgentError] = useState('');
  const [agentResult, setAgentResult] = useState(null);
  const [offerDrafts, setOfferDrafts] = useState({});
  const [startingNegId, setStartingNegId] = useState('');
  const [startedNegotiation, setStartedNegotiation] = useState(null);
  const [negotiationStartError, setNegotiationStartError] = useState('');

  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'ai',
      text: "Hello! I'm your BorrowHub AI Equipment Planner. Tell me about your upcoming project (e.g., '15-minute indie dusk film' or '8x10 raised cedar garden bed'), and I will scan live neighborhood inventory in MongoDB to build your optimal, compatible equipment bundle.",
      time: 'Ready'
    }
  ]);

  const [items, setItems] = useState([]);
  const [reasoning, setReasoning] = useState([]);
  const [userInput, setUserInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [emptyNotice, setEmptyNotice] = useState(false);

  const rigPanelRef = useRef(null);

  useEffect(() => {
    if (items.length === 0 || !rigPanelRef.current) return;
    return runGsapContext(rigPanelRef, (gsap) => {
      gsap.from('.ai-rig-item', {
        y: 12,
        opacity: 0,
        duration: 0.3,
        stagger: 0.06,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    });
  }, [items.length]);

  const toggleItem = (itemId) => {
    setItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, checked: !it.checked } : it))
    );
  };

  const selectedItems = items.filter((it) => it.checked);
  const bundleDailyTotal = selectedItems.reduce((sum, it) => sum + (Number(it.rate) || 0), 0);
  const bundleDiscount = Math.round(bundleDailyTotal * 0.1);
  const finalDailyRate = Math.max(0, bundleDailyTotal - bundleDiscount);

  const executePlan = async (projectDesc) => {
    if (!projectDesc.trim()) return;

    const userText = projectDesc.trim();
    setUserInput('');
    setChatMessages((prev) => [
      ...prev,
      { sender: 'user', text: userText, time: 'Just now' }
    ]);

    setIsTyping(true);
    setEmptyNotice(false);

    try {
      const data = await api.planProject(userText);
      setIsTyping(false);

      if (data && data.plan) {
        const plan = data.plan;
        setReasoning(plan.reasoning || []);

        if (plan.recommendedTools && plan.recommendedTools.length > 0) {
          setItems(
            plan.recommendedTools.map((t) => ({
              id: t.id,
              name: t.name,
              role: t.role,
              rate: t.rate,
              checked: true
            }))
          );

          const disclosureNote = data.disclosure ? `\n\nℹ️ ${data.disclosure}` : '';
          setChatMessages((prev) => [
            ...prev,
            {
              sender: 'ai',
              text: `AI Plan: "${plan.title}". Matched ${plan.recommendedTools.length} items directly from MongoDB. Estimated daily rate: ${formatCurrency(plan.estimatedDailyRate, 0)}/day vs ${formatCurrency(plan.retailBuyingCost, 0)} retail purchase (${plan.savingsPercentage}% savings). [Grounding: ${data.provider}]${disclosureNote}`,
              time: 'Just now'
            }
          ]);
        } else {
          setItems([]);
          setEmptyNotice(true);
          const emptyDisclosureNote = data.disclosure ? `\n\nℹ️ ${data.disclosure}` : '';
          setChatMessages((prev) => [
            ...prev,
            {
              sender: 'ai',
              text:
                (data.message ||
                  'No equipment listings currently available in the database to recommend. List gear in the marketplace to enable community equipment planning.') +
                emptyDisclosureNote,
              time: 'Just now'
            }
          ]);
        }
      }
    } catch (err) {
      setIsTyping(false);
      setChatMessages((prev) => [
        ...prev,
        {
          sender: 'ai',
          text: `Planning service error: ${err.message}. Please verify the backend is running and try again.`,
          time: 'Just now'
        }
      ]);
    }
  };

  const handleSendMessage = (e) => {
    e.preventDefault();
    executePlan(userInput);
  };

  const runBorrowerAgent = async (overrideMessage) => {
    const queryText = (overrideMessage !== undefined ? overrideMessage : agentQuery).trim();
    if (!queryText) return;
    setAgentBusy(true);
    setAgentError('');
    setNegotiationStartError('');
    try {
      const context = {};
      if (agentStartDate) context.startDate = agentStartDate;
      if (agentEndDate) context.endDate = agentEndDate;
      if (agentMaxPrice) context.maxPrice = Number(agentMaxPrice);
      if (agentLocation.trim()) context.location = agentLocation.trim();
      if (agentPickup) context.pickupMethod = agentPickup;

      const data = await api.borrowerAgentChat({ message: queryText, context });
      setAgentResult(data);
    } catch (err) {
      setAgentError(err.message || 'Borrower AI Agent request failed.');
    } finally {
      setAgentBusy(false);
    }
  };

  const handleStartNegotiation = async (equipment) => {
    const eqId = String(equipment._id);
    const extracted = agentResult?.extractedRequirements || {};
    const draft = offerDrafts[eqId] || {};
    const startDate = draft.startDate || agentStartDate || extracted.startDate;
    const endDate = draft.endDate || agentEndDate || extracted.endDate;
    const proposedDailyPrice =
      draft.dailyPrice !== undefined && draft.dailyPrice !== ''
        ? Number(draft.dailyPrice)
        : Number(agentMaxPrice || extracted.maxBudgetPerDay || equipment.pricePerDay);

    if (!startDate || !endDate) {
      setNegotiationStartError('Please select a Start Date and End Date before starting a negotiation.');
      return;
    }

    setStartingNegId(eqId);
    setNegotiationStartError('');
    try {
      const res = await api.startNegotiation({
        equipmentId: eqId,
        startDate,
        endDate,
        proposedDailyPrice,
        pickupMethod: draft.pickupMethod || agentPickup || extracted.pickupMethod || 'locker',
        requirementsSummary: agentQuery.trim()
      });
      setStartedNegotiation(res.negotiation);
    } catch (err) {
      setNegotiationStartError(err.message || 'Could not start negotiation.');
    } finally {
      setStartingNegId('');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-6">
      
      {/* Top Context */}
      <section className="w-full flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-outline-variant">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-outline-variant bg-surface-bright p-1">
            <button
              type="button"
              onClick={() => setAssistantMode('agent')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                assistantMode === 'agent'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Borrower AI Agent (RAG &amp; Negotiate)
            </button>
            <button
              type="button"
              onClick={() => setAssistantMode('rig')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                assistantMode === 'rig'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Rig Bundle Planner
            </button>
          </div>
          <span className="hidden md:inline-flex items-center text-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px] mr-1 text-primary-container">verified_user</span>
            Real database listings • Zero fabricated items
          </span>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none max-w-full">
          <span className="text-xs font-semibold text-on-surface-variant flex-shrink-0">Presets:</span>
          {Object.entries(projectScenarios).map(([key, sc]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                if (assistantMode === 'agent') {
                  setAgentQuery(sc.query);
                  runBorrowerAgent(sc.query);
                } else {
                  executePlan(sc.query);
                }
              }}
              className="whitespace-nowrap px-3 py-1.5 rounded-xl text-xs font-semibold bg-surface-bright border border-outline-variant hover:border-primary-container hover:bg-primary-soft/50 text-on-surface transition-colors cursor-pointer"
            >
              {sc.title}
            </button>
          ))}
        </div>
      </section>

      {assistantMode === 'agent' ? (
        <div className="flex flex-col gap-6" data-testid="borrower-agent-workspace">
          {/* Natural-Language Intake & Constraints */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runBorrowerAgent();
            }}
            className="bg-surface-bright rounded-2xl border border-outline-variant p-5 shadow-2xs flex flex-col gap-4"
          >
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-primary text-secondary flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-xl">smart_toy</span>
              </span>
              <div>
                <h1 className="font-display font-bold text-base text-on-surface">
                  Borrower AI Agent · Semantic Search &amp; Autonomous Negotiation
                </h1>
                <p className="text-xs text-on-surface-variant">
                  Describe what gear you need, budget, dates, and city. Our RAG pipeline searches real listings and lets you negotiate directly with lender agents.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={agentQuery}
                onChange={(e) => setAgentQuery(e.target.value)}
                placeholder="e.g. Need a 4K Sony camera kit near Phagwara for 2 days under ₹850/day..."
                aria-label="Describe your equipment rental requirement"
                className="flex-1 px-4 py-3 rounded-xl border border-outline-variant bg-background text-xs text-on-surface focus:outline-none focus:border-primary-container"
              />
              <button
                type="submit"
                disabled={agentBusy || !agentQuery.trim()}
                className="px-6 py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors disabled:opacity-40 cursor-pointer flex-shrink-0"
              >
                {agentBusy ? 'Searching & Matching...' : 'Ask Borrower Agent'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label htmlFor="agent-start-date" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                  Start Date
                </label>
                <input
                  id="agent-start-date"
                  type="date"
                  value={agentStartDate}
                  onChange={(e) => setAgentStartDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-end-date" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                  End Date
                </label>
                <input
                  id="agent-end-date"
                  type="date"
                  value={agentEndDate}
                  onChange={(e) => setAgentEndDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-max-price" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                  Max ₹/day
                </label>
                <input
                  id="agent-max-price"
                  type="number"
                  min="0"
                  placeholder="e.g. 900"
                  value={agentMaxPrice}
                  onChange={(e) => setAgentMaxPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-location-text" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                  City / Area
                </label>
                <input
                  id="agent-location-text"
                  type="text"
                  placeholder="e.g. Phagwara"
                  value={agentLocation}
                  onChange={(e) => setAgentLocation(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                />
              </div>
              <div>
                <label htmlFor="agent-pickup-method" className="block text-[10px] font-bold text-on-surface-variant uppercase mb-1">
                  Handover
                </label>
                <select
                  id="agent-pickup-method"
                  value={agentPickup}
                  onChange={(e) => setAgentPickup(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                >
                  <option value="">Any method</option>
                  <option value="locker">Smart Locker</option>
                  <option value="self_pickup">Self Pickup</option>
                  <option value="delivery">Delivery</option>
                </select>
              </div>
            </div>
          </form>

          {agentError && (
            <div role="alert" className="p-4 rounded-xl bg-error/10 border border-error/25 text-xs text-error font-semibold">
              {agentError}
            </div>
          )}

          {negotiationStartError && (
            <div role="alert" className="p-4 rounded-xl bg-error/10 border border-error/25 text-xs text-error font-semibold">
              {negotiationStartError}
            </div>
          )}

          {startedNegotiation && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-emerald-950">
                <strong className="block">Negotiation started!</strong>
                <span>
                  Status: {startedNegotiation.status} • Current rate:{' '}
                  {formatCurrency(startedNegotiation.currentOffer?.dailyPrice ?? 0)}/day
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {startedNegotiation.lender?._id && (
                  <Link
                    to={`/messages?user=${encodeURIComponent(startedNegotiation.lender._id)}`}
                    className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold"
                  >
                    Open Live Chat Thread →
                  </Link>
                )}
                <Link
                  to="/borrower-dashboard"
                  className="px-4 py-2 rounded-xl bg-surface-bright border border-emerald-300 text-emerald-900 text-xs font-bold"
                >
                  Track in My Rentals
                </Link>
              </div>
            </div>
          )}

          {agentResult && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Grounded Summary + Clarification */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                <div className="bg-surface-bright rounded-2xl border border-outline-variant p-5 space-y-3 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display font-bold text-sm text-on-surface">Agent Analysis</h2>
                    <span className="px-2.5 py-0.5 rounded-md bg-primary-soft text-primary text-[10px] font-bold">
                      {agentResult.retrievalMode || 'rag'} · {agentResult.providerStatus || 'active'}
                    </span>
                  </div>
                  <p className="text-xs text-on-surface leading-relaxed">{agentResult.reply}</p>
                  {agentResult.disclosure && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      {agentResult.disclosure}
                    </p>
                  )}

                  {agentResult.extractedRequirements && (
                    <div className="pt-2 border-t border-outline-variant flex flex-wrap gap-1.5">
                      {agentResult.extractedRequirements.category && (
                        <span className="px-2 py-0.5 rounded-md bg-surface-container-low text-[10px] font-semibold">
                          Category: {agentResult.extractedRequirements.category}
                        </span>
                      )}
                      {agentResult.extractedRequirements.maxBudgetPerDay && (
                        <span className="px-2 py-0.5 rounded-md bg-surface-container-low text-[10px] font-semibold">
                          Max ₹{agentResult.extractedRequirements.maxBudgetPerDay}/day
                        </span>
                      )}
                      {agentResult.extractedRequirements.startDate && (
                        <span className="px-2 py-0.5 rounded-md bg-surface-container-low text-[10px] font-semibold">
                          Dates: {agentResult.extractedRequirements.startDate} → {agentResult.extractedRequirements.endDate || 'TBD'}
                        </span>
                      )}
                      {agentResult.extractedRequirements.locationText && (
                        <span className="px-2 py-0.5 rounded-md bg-surface-container-low text-[10px] font-semibold">
                          Near: {agentResult.extractedRequirements.locationText}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {Array.isArray(agentResult.clarificationQuestions) && agentResult.clarificationQuestions.length > 0 && (
                  <div className="bg-amber-50/70 rounded-2xl border border-amber-200 p-4 space-y-2">
                    <h3 className="text-xs font-bold text-amber-950">Helpful Clarifications</h3>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-amber-900">
                      {agentResult.clarificationQuestions.map((q, idx) => (
                        <li key={idx}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {Array.isArray(agentResult.comparison) && agentResult.comparison.length > 0 && (
                  <div className="bg-surface-bright rounded-2xl border border-outline-variant p-4 space-y-2">
                    <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Quick Comparison</h3>
                    <div className="space-y-2">
                      {agentResult.comparison.map((comp) => (
                        <div key={comp.equipmentId} className="text-xs p-2.5 rounded-xl bg-surface-container-low/60 border border-outline-variant flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-on-surface truncate">{comp.title}</p>
                            <p className="text-[11px] text-on-surface-variant truncate">
                              {comp.condition || 'Standard'} • {comp.location || 'Community listing'}
                            </p>
                          </div>
                          <strong className="text-primary-container tabular-nums flex-shrink-0">
                            {formatCurrency(comp.pricePerDay)}/day
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Matched Equipment + Start Negotiation */}
              <div className="lg:col-span-7 flex flex-col gap-4">
                <h2 className="font-display font-bold text-sm text-on-surface">
                  Matched Real Listings ({agentResult.recommendedEquipment?.length || 0})
                </h2>

                {(!agentResult.recommendedEquipment || agentResult.recommendedEquipment.length === 0) ? (
                  <div className="p-8 rounded-2xl border border-dashed border-outline-variant bg-surface-bright text-center text-xs text-on-surface-variant">
                    No active listings satisfied all constraints. Try widening your budget, dates, or location filters.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {agentResult.recommendedEquipment.map((eq) => {
                      const eqId = String(eq._id);
                      const draft = offerDrafts[eqId] || {};
                      const defaultOffer =
                        draft.dailyPrice !== undefined
                          ? draft.dailyPrice
                          : agentMaxPrice || agentResult.extractedRequirements?.maxBudgetPerDay || eq.pricePerDay;

                      return (
                        <div key={eqId} className="bg-surface-bright rounded-2xl border border-outline-variant p-5 space-y-3 shadow-2xs">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-primary-container">
                                {eq.category}
                              </span>
                              <h3 className="text-sm font-bold text-on-surface">{eq.title}</h3>
                              <p className="text-xs text-on-surface-variant">
                                {eq.location || 'Community Location'} • Lender: {eq.lender?.name || 'Verified Host'}
                              </p>
                            </div>
                            <div className="text-right tabular-nums">
                              <strong className="text-base font-bold text-primary">
                                {formatCurrency(eq.pricePerDay)}/day
                              </strong>
                              <span className="block text-[10px] text-on-surface-variant">
                                Deposit {formatCurrency(eq.deposit || 0)}
                              </span>
                            </div>
                          </div>

                          <div className="pt-3 border-t border-outline-variant flex flex-wrap items-end justify-between gap-3">
                            <div className="flex flex-wrap items-end gap-2">
                              <div>
                                <label htmlFor={`offer-price-${eqId}`} className="block text-[10px] font-bold text-on-surface-variant mb-1">
                                  Your Offer (₹/day)
                                </label>
                                <input
                                  id={`offer-price-${eqId}`}
                                  type="number"
                                  min="0"
                                  aria-label={`Your Offer (₹/day) for ${eq.title}`}
                                  value={defaultOffer}
                                  onChange={(e) =>
                                    setOfferDrafts((prev) => ({
                                      ...prev,
                                      [eqId]: { ...prev[eqId], dailyPrice: e.target.value }
                                    }))
                                  }
                                  className="w-28 px-2.5 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-on-surface-variant mb-1">
                                  Start Date
                                </label>
                                <input
                                  type="date"
                                  value={draft.startDate ?? agentStartDate ?? agentResult.extractedRequirements?.startDate ?? ''}
                                  onChange={(e) =>
                                    setOfferDrafts((prev) => ({
                                      ...prev,
                                      [eqId]: { ...prev[eqId], startDate: e.target.value }
                                    }))
                                  }
                                  className="px-2.5 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-on-surface-variant mb-1">
                                  End Date
                                </label>
                                <input
                                  type="date"
                                  value={draft.endDate ?? agentEndDate ?? agentResult.extractedRequirements?.endDate ?? ''}
                                  onChange={(e) =>
                                    setOfferDrafts((prev) => ({
                                      ...prev,
                                      [eqId]: { ...prev[eqId], endDate: e.target.value }
                                    }))
                                  }
                                  className="px-2.5 py-2 rounded-lg border border-outline-variant bg-background text-xs"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                to={`/equipment/${eqId}`}
                                className="px-3 py-2 rounded-xl border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container-low"
                              >
                                Details
                              </Link>
                              <button
                                type="button"
                                disabled={startingNegId === eqId}
                                onClick={() => handleStartNegotiation(eq)}
                                className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold hover:bg-primary-container disabled:opacity-50 cursor-pointer"
                              >
                                {startingNegId === eqId ? 'Sending Offer...' : 'Negotiate with Lender Agent'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
      /* Main Grid (Existing Smart Rig Planner Preserved) */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT CHAT COLUMN */}
        <div className="lg:col-span-7 flex flex-col h-[500px] sm:h-[620px] bg-surface-bright rounded-2xl border border-outline-variant shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-outline-variant bg-background flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl bg-primary text-secondary flex items-center justify-center">
                <span className="material-symbols-outlined text-xl" style={{ fontVariationSettings: "'FILL' 1" }}>psychology</span>
              </span>
              <div>
                <h1 className="font-bold text-sm text-on-surface">BorrowHub Smart Rig Assistant</h1>
                <p className="text-[11px] text-primary-container font-semibold">Grounded in Live Catalog</p>
              </div>
            </div>
            <span className="text-xs text-on-surface-variant font-medium">AI Planner</span>
          </div>

          <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-4 bg-background">
            {chatMessages.map((msg, idx) => (
              <div key={idx} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-xl p-4 rounded-2xl text-xs leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-primary text-on-primary rounded-tr-none'
                      : 'bg-surface-bright border border-outline-variant text-on-surface rounded-tl-none shadow-2xs'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>
                </div>
                <span className="text-[10px] text-on-surface-variant mt-1 px-1">{msg.time}</span>
              </div>
            ))}

            {isTyping && (
              <div className="flex items-center gap-2 text-xs text-on-surface-variant bg-surface-bright p-3 rounded-xl border border-outline-variant w-fit">
                <span className="material-symbols-outlined text-sm animate-spin text-primary-container">sync</span>
                <span>Scanning MongoDB catalog and matching equipment...</span>
              </div>
            )}

            {emptyNotice && (
              <div className="p-4 rounded-xl bg-secondary-container/15 border border-secondary-container text-xs text-on-surface flex flex-col gap-2">
                <p className="font-bold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-secondary">info</span>
                  <span>No Matching Listings Found</span>
                </p>
                <p className="text-on-surface-variant">
                  No items exist in the database matching this query. Add equipment to populate your local community inventory.
                </p>
                {onOpenListItemModal && (
                  <button
                    type="button"
                    onClick={onOpenListItemModal}
                    className="self-start mt-1 px-4 py-2 bg-primary text-on-primary rounded-xl font-bold text-[11px] cursor-pointer"
                  >
                    List Gear Now
                  </button>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSendMessage} className="p-3.5 bg-surface-bright border-t border-outline-variant flex items-center gap-2">
            <input
              type="text"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="Describe your project (e.g. 15-minute short film at dusk)..."
              aria-label="Describe your project"
              className="flex-1 bg-background border border-outline-variant rounded-xl px-4 py-2.5 text-xs text-on-surface focus:outline-none focus:border-primary-container"
            />
            <button
              type="submit"
              disabled={isTyping || !userInput.trim()}
              aria-label="Send project prompt"
              className="w-10 h-10 rounded-xl bg-primary-container hover:bg-primary text-on-primary flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer flex-shrink-0"
            >
              <span className="material-symbols-outlined text-sm">send</span>
            </button>
          </form>
        </div>

        {/* RIGHT LIVE RIG MATRIX */}
        <div ref={rigPanelRef} className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-surface-bright rounded-2xl border border-outline-variant p-6 shadow-2xs space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
              <div>
                <h2 className="font-display font-bold text-sm text-on-surface">Configured Equipment Rig</h2>
                <p className="text-[11px] text-on-surface-variant">Real MongoDB listings</p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-primary-soft text-primary font-bold text-xs tabular-nums">
                {selectedItems.length} selected
              </span>
            </div>

            {items.length === 0 ? (
              <div className="p-8 text-center text-xs text-on-surface-variant flex flex-col items-center gap-2 bg-background rounded-xl border border-dashed border-outline-variant">
                <span className="material-symbols-outlined text-3xl text-on-surface-variant">handyman</span>
                <p className="font-bold text-on-surface">No Equipment Rig Formed Yet</p>
                <p>Send a project prompt in the chat to match real gear from the MongoDB catalog.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggleItem(it.id)}
                    className={`ai-rig-item w-full text-left p-3.5 rounded-xl border cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                      it.checked ? 'bg-primary-soft/70 border-primary-container' : 'bg-background border-outline-variant opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${it.checked ? 'bg-primary-container text-on-primary' : 'bg-outline-variant text-on-surface'}`}>
                        <span className="material-symbols-outlined text-sm">{it.checked ? 'check' : 'add'}</span>
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-xs text-on-surface truncate">{it.name}</h4>
                        <p className="text-[11px] text-on-surface-variant truncate">{it.role}</p>
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0 tabular-nums">
                      <span className="font-bold text-xs text-primary">{formatCurrency(it.rate, 0)}/day</span>
                    </div>
                  </button>
                ))}

                <div className="pt-3 border-t border-outline-variant space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Itemized Daily Rates</span>
                    <span className="font-semibold text-on-surface">{formatCurrency(bundleDailyTotal, 0)}/day</span>
                  </div>
                  <div className="flex justify-between text-primary-container font-semibold">
                    <span>Bundle Estimate (10% ref)</span>
                    <span>-{formatCurrency(bundleDiscount, 0)}/day</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-primary pt-2 border-t border-outline-variant">
                    <span>Estimated Daily Rate</span>
                    <span>{formatCurrency(finalDailyRate, 0)}/day</span>
                  </div>
                </div>

                <Link
                  to="/explore"
                  className="w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors flex items-center justify-center gap-2"
                >
                  <span>Explore Items in Marketplace</span>
                  <span className="material-symbols-outlined text-sm">arrow_forward</span>
                </Link>
              </div>
            )}
          </div>

          {reasoning.length > 0 && (
            <div className="bg-surface-bright rounded-2xl border border-outline-variant p-6 shadow-2xs space-y-3">
              <h3 className="font-display font-bold text-xs text-on-surface uppercase tracking-wider">
                Compatibility & Rig Logic
              </h3>
              <div className="space-y-2.5">
                {reasoning.map((r, i) => (
                  <div key={i} className="flex items-start gap-2.5 text-xs">
                    <span className="material-symbols-outlined text-primary-container text-base mt-0.5 flex-shrink-0">
                      {r.icon || 'check_circle'}
                    </span>
                    <div>
                      <p className="font-bold text-on-surface">{r.title}</p>
                      <p className="text-on-surface-variant text-[11px] mt-0.5">{r.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
