import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { projectScenarios } from '../data/aiKnowledge';
import { runGsapContext } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

export default function AIAssistantPage({ onOpenListItemModal }) {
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-6">
      
      {/* Top Context */}
      <section className="w-full flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-outline-variant">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-primary-soft text-primary text-xs font-semibold border border-primary-container/25">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            Live MongoDB Inventory Grounding
          </span>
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
              onClick={() => executePlan(sc.query)}
              className="whitespace-nowrap px-3 py-1.5 rounded-xl text-xs font-semibold bg-surface-bright border border-outline-variant hover:border-primary-container hover:bg-primary-soft/50 text-on-surface transition-colors cursor-pointer"
            >
              {sc.title}
            </button>
          ))}
        </div>
      </section>

      {/* Main Grid */}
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
    </div>
  );
}
