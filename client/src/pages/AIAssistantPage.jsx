import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { projectScenarios } from '../data/aiKnowledge';
import { runGsapContext } from '../utils/gsapAnimations';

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
              text: `AI Plan: "${plan.title}". Matched ${plan.recommendedTools.length} verified items directly from MongoDB. Estimated daily rate: $${plan.estimatedDailyRate}/day vs $${plan.retailBuyingCost} retail purchase (${plan.savingsPercentage}% savings). [Grounding: ${data.provider}]${disclosureNote}`,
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
      <section className="w-full flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E2EAE5]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#E8F5EE] text-[#123C32] text-xs font-semibold border border-[#18A874]/25">
            <span className="w-2 h-2 rounded-full bg-[#18A874]" />
            Live MongoDB Inventory Grounding
          </span>
          <span className="hidden md:inline-flex items-center text-xs text-[#78857F]">
            <span className="material-symbols-outlined text-[16px] mr-1 text-[#18A874]">verified_user</span>
            Real database listings • Zero fabricated items
          </span>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none max-w-full">
          <span className="text-xs font-semibold text-[#78857F] flex-shrink-0">Presets:</span>
          {Object.entries(projectScenarios).map(([key, sc]) => (
            <button
              key={key}
              type="button"
              onClick={() => executePlan(sc.query)}
              className="whitespace-nowrap px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-[#D3DFD8] hover:border-[#18A874] hover:bg-[#E8F5EE]/50 text-[#202B27] transition-colors cursor-pointer"
            >
              {sc.title}
            </button>
          ))}
        </div>
      </section>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT CHAT COLUMN */}
        <div className="lg:col-span-7 flex flex-col h-[500px] sm:h-[620px] bg-white rounded-2xl border border-[#E2EAE5] shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-[#E2EAE5] bg-[#FAFBF8] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl bg-[#123C32] text-[#F4C76B] flex items-center justify-center">
                <span className="material-symbols-outlined text-xl" style={{ fontVariationSettings: "'FILL' 1" }}>psychology</span>
              </span>
              <div>
                <h1 className="font-bold text-sm text-[#202B27]">BorrowHub Smart Rig Assistant</h1>
                <p className="text-[11px] text-[#18A874] font-semibold">Grounded in Live Catalog</p>
              </div>
            </div>
            <span className="text-xs text-[#78857F] font-medium">AI Planner</span>
          </div>

          <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-4 bg-[#FAFBF8]">
            {chatMessages.map((msg, idx) => (
              <div key={idx} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-xl p-4 rounded-2xl text-xs leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-[#123C32] text-white rounded-tr-none'
                      : 'bg-white border border-[#E2EAE5] text-[#202B27] rounded-tl-none shadow-2xs'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>
                </div>
                <span className="text-[10px] text-[#78857F] mt-1 px-1">{msg.time}</span>
              </div>
            ))}

            {isTyping && (
              <div className="flex items-center gap-2 text-xs text-[#78857F] bg-white p-3 rounded-xl border border-[#E2EAE5] w-fit">
                <span className="material-symbols-outlined text-sm animate-spin text-[#18A874]">sync</span>
                <span>Scanning MongoDB catalog and matching equipment...</span>
              </div>
            )}

            {emptyNotice && (
              <div className="p-4 rounded-xl bg-[#F4C76B]/15 border border-[#F4C76B] text-xs text-[#202B27] flex flex-col gap-2">
                <p className="font-bold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm text-[#9E6E10]">info</span>
                  <span>No Matching Listings Found</span>
                </p>
                <p className="text-[#414845]">
                  No items exist in the database matching this query. Add equipment to populate your local community inventory.
                </p>
                {onOpenListItemModal && (
                  <button
                    type="button"
                    onClick={onOpenListItemModal}
                    className="self-start mt-1 px-4 py-2 bg-[#123C32] text-white rounded-xl font-bold text-[11px] cursor-pointer"
                  >
                    List Gear Now
                  </button>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSendMessage} className="p-3.5 bg-white border-t border-[#E2EAE5] flex items-center gap-2">
            <input
              type="text"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              placeholder="Describe your project (e.g. 15-minute short film at dusk)..."
              aria-label="Describe your project"
              className="flex-1 bg-[#FAFBF8] border border-[#D3DFD8] rounded-xl px-4 py-2.5 text-xs text-[#202B27] focus:outline-none focus:border-[#18A874]"
            />
            <button
              type="submit"
              disabled={isTyping || !userInput.trim()}
              aria-label="Send project prompt"
              className="w-10 h-10 rounded-xl bg-[#18A874] hover:bg-[#123C32] text-white flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer flex-shrink-0"
            >
              <span className="material-symbols-outlined text-sm">send</span>
            </button>
          </form>
        </div>

        {/* RIGHT LIVE RIG MATRIX */}
        <div ref={rigPanelRef} className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-white rounded-2xl border border-[#E2EAE5] p-6 shadow-2xs space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2EAE5]">
              <div>
                <h2 className="font-display font-bold text-sm text-[#202B27]">Configured Equipment Rig</h2>
                <p className="text-[11px] text-[#78857F]">Real MongoDB listings</p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#E8F5EE] text-[#123C32] font-bold text-xs tabular-nums">
                {selectedItems.length} selected
              </span>
            </div>

            {items.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#78857F] flex flex-col items-center gap-2 bg-[#FAFBF8] rounded-xl border border-dashed border-[#D3DFD8]">
                <span className="material-symbols-outlined text-3xl text-[#78857F]">handyman</span>
                <p className="font-bold text-[#202B27]">No Equipment Rig Formed Yet</p>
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
                      it.checked ? 'bg-[#E8F5EE]/70 border-[#18A874]' : 'bg-[#FAFBF8] border-[#D3DFD8] opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${it.checked ? 'bg-[#18A874] text-white' : 'bg-[#D3DFD8] text-[#202B27]'}`}>
                        <span className="material-symbols-outlined text-sm">{it.checked ? 'check' : 'add'}</span>
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-xs text-[#202B27] truncate">{it.name}</h4>
                        <p className="text-[11px] text-[#78857F] truncate">{it.role}</p>
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0 tabular-nums">
                      <span className="font-bold text-xs text-[#123C32]">${it.rate}/day</span>
                    </div>
                  </button>
                ))}

                <div className="pt-3 border-t border-[#E2EAE5] space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between text-[#414845]">
                    <span>Itemized Daily Rates</span>
                    <span className="font-semibold text-[#202B27]">${bundleDailyTotal}/day</span>
                  </div>
                  <div className="flex justify-between text-[#18A874] font-semibold">
                    <span>Bundle Estimate (10% ref)</span>
                    <span>-${bundleDiscount}/day</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-[#123C32] pt-2 border-t border-[#E2EAE5]">
                    <span>Estimated Daily Rate</span>
                    <span>${finalDailyRate}/day</span>
                  </div>
                </div>

                <Link
                  to="/explore"
                  className="w-full py-3 rounded-xl bg-[#123C32] hover:bg-[#18A874] text-white text-xs font-bold transition-colors flex items-center justify-center gap-2"
                >
                  <span>Explore Items in Marketplace</span>
                  <span className="material-symbols-outlined text-sm">arrow_forward</span>
                </Link>
              </div>
            )}
          </div>

          {reasoning.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E2EAE5] p-6 shadow-2xs space-y-3">
              <h3 className="font-display font-bold text-xs text-[#202B27] uppercase tracking-wider">
                Compatibility & Rig Logic
              </h3>
              <div className="space-y-2.5">
                {reasoning.map((r, i) => (
                  <div key={i} className="flex items-start gap-2.5 text-xs">
                    <span className="material-symbols-outlined text-[#18A874] text-base mt-0.5 flex-shrink-0">
                      {r.icon || 'check_circle'}
                    </span>
                    <div>
                      <p className="font-bold text-[#202B27]">{r.title}</p>
                      <p className="text-[#414845] text-[11px] mt-0.5">{r.desc}</p>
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
