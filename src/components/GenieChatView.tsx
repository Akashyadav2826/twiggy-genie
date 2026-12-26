import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  Wrench,
} from 'lucide-react';
import type { CartView, DishRecord, InjectionAlert, RestaurantRecord, UserProfile } from '@shared/trustshield';
import { api, formatINR, type ChatToolCall } from '../lib/api';
import { FEATURED_DISCOVERY_CARDS, getDishImage } from '../lib/foodMedia';
import { BlockedBanner, type BlockedAlertState } from './BlockedBanner';
import { FoodImage } from './FoodImage';
import { LiveCartPanel } from './LiveCartPanel';
import { TrustShieldPanel } from './TrustShieldPanel';

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  meta?: {
    mode?: string;
    toolCalls?: ChatToolCall[];
    blockedEvent?: BlockedAlertState | null;
    injectionAlerts?: InjectionAlert[];
    dishes?: DishRecord[];
    restaurants?: RestaurantRecord[];
  } | null;
}

const SAMPLE_PROMPTS = [
  'Show me all desserts',
  'I want prawn curry',
  'Order 10 paneer biryanis for the office',
  'Egg fried rice please',
  'Order from Dosa Junction 7',
  'Preview my order',
];

export function GenieChatView({
  user,
  cart,
  busy,
  blockedAlert,
  onDismissAlert,
  onAddDish,
  onUpdateQty,
  onClearCart,
  onPreview,
  onApproveHighValue,
  onPlaceOrder,
  onCartRefresh,
  onNavigate,
}: {
  user: UserProfile;
  cart: CartView | null;
  busy: boolean;
  blockedAlert: BlockedAlertState | null;
  onDismissAlert: () => void;
  onAddDish: (dishId: string, qty?: number) => Promise<boolean> | void;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreview: () => void;
  onApproveHighValue: (confirmationId: string) => void;
  onPlaceOrder: (confirmationId: string, additionalApproval?: boolean) => void;
  onCartRefresh: () => void;
  onNavigate: (tab: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentlyAdded, setRecentlyAdded] = useState<string | null>(null);
  const [llmMode, setLlmMode] = useState<string>('deterministic');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .chatHistory()
      .then((res) => setMessages(res.messages))
      .catch(() => undefined);
    api
      .health()
      .then((res) => {
        if (res.llmMode) setLlmMode(res.llmMode);
      })
      .catch(() => undefined);
  }, [user.id]);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);
    setInput('');
    const tempUserMsg: ChatMessageItem = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setSending(true);
    try {
      const res = await api.sendChat(
        trimmed,
        cart?.preview?.confirmationId ?? undefined,
        cart?.preview?.highValueApproved
      );
      setMessages((prev) => [
        ...prev,
        {
          id: res.messageId,
          role: 'assistant',
          content: res.reply,
          createdAt: new Date().toISOString(),
          meta: {
            mode: res.mode,
            toolCalls: res.toolCalls,
            blockedEvent: res.blockedEvent,
            injectionAlerts: res.injectionAlerts,
            dishes: res.dishes,
            restaurants: res.restaurants,
          },
        },
      ]);
      onCartRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleAddClick = async (dishId: string) => {
    const ok = await onAddDish(dishId, 1);
    if (ok) {
      setRecentlyAdded(dishId);
      window.setTimeout(() => setRecentlyAdded((cur) => (cur === dishId ? null : cur)), 1400);
    }
  };

  const clearHistory = async () => {
    try {
      await api.clearChatHistory();
      setMessages([]);
    } catch {
      // ignore
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* Main conversation column */}
      <div className="flex h-[calc(100vh-8.5rem)] min-h-[560px] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 shadow-card backdrop-blur-sm xl:col-span-8">
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-white via-orange-50/30 to-teal-50/30 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-navy-800 text-amber-300 shadow-sm">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Twiggy Genie Assistant</h2>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    llmMode === 'deterministic'
                      ? 'border-slate-200 bg-slate-50 text-slate-600'
                      : 'border-teal-200 bg-teal-50 text-teal-700'
                  }`}
                >
                  {llmMode === 'deterministic' ? 'Deterministic mode · No live LLM' : `Live AI (${llmMode})`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Profile: <strong className="uppercase text-slate-700">{user.diet}</strong>
                {user.allergens.length > 0 && ` · Allergies: ${user.allergens.join(', ')}`} ·{' '}
                Budget: <span className="tabular-nums font-medium">{formatINR(user.budgetRupees)}</span> · {user.city}
              </p>
            </div>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
            >
              <Trash2 className="h-3 w-3" />
              Clear chat
            </button>
          )}
        </div>

        {blockedAlert && (
          <div className="border-b border-slate-100 px-4 py-3">
            <BlockedBanner
              alert={blockedAlert}
              onDismiss={onDismissAlert}
              onAction={() => onNavigate('trustshield')}
              actionLabel="Inspect TrustShield details"
            />
          </div>
        )}

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 && (
            <div className="mx-auto max-w-2xl py-4">
              <div className="text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-[11px] font-semibold text-teal-800">
                  <Sparkles className="h-3 w-3" />
                  Order naturally · Protected by TrustShield
                </span>
                <h3 className="mt-3 text-lg font-bold tracking-tight text-slate-900">
                  What are you craving today, {user.name.split(' ')[0]}?
                </h3>
                <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-slate-500">
                  Every recommendation and cart action runs through server-enforced dietary, allergen, budget, ₹2,000+ approval, and confirmation checks.
                </p>
              </div>

              {/* Food discovery photography cards */}
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {FEATURED_DISCOVERY_CARDS.map((card, i) => (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() => sendMessage(card.prompt)}
                    style={{ animationDelay: `${i * 55}ms` }}
                    className="group animate-card-enter overflow-hidden rounded-xl border border-slate-200/80 bg-white text-left shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-cardHover focus:outline-none focus:ring-2 focus:ring-navy-900/20"
                  >
                    <div className="relative">
                      <FoodImage
                        src={card.image}
                        alt={card.label}
                        eager
                        className="aspect-[16/10] w-full"
                        imgClassName="group-hover:scale-105"
                      />
                      <span className="absolute left-2 top-2 rounded-full bg-navy-900/80 px-2 py-0.5 text-[9px] font-semibold text-white backdrop-blur-sm">
                        {card.tag}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p className="text-xs font-semibold text-slate-900">{card.label}</p>
                      <p className="mt-0.5 truncate text-[10px] text-slate-500">{card.prompt}</p>
                    </div>
                  </button>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {SAMPLE_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => sendMessage(p)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm transition-colors hover:border-navy-900/30 hover:bg-slate-50"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`animate-message-in flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-900 text-amber-300 shadow-sm">
                  <Bot className="h-3.5 w-3.5" />
                </div>
              )}

              <div
                className={`max-w-[88%] space-y-2.5 rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'rounded-tr-sm bg-gradient-to-br from-navy-900 to-navy-800 text-white shadow-sm'
                    : 'rounded-tl-sm border border-slate-200/80 bg-white text-slate-800 shadow-sm'
                }`}
              >
                <p className="whitespace-pre-line">{msg.content}</p>

                {msg.meta?.blockedEvent && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-900">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
                    <div>
                      <span className="font-semibold">{msg.meta.blockedEvent.title}:</span>{' '}
                      <span className="font-mono text-[10px]">{msg.meta.blockedEvent.code}</span>
                      <p className="mt-0.5 text-red-800">{msg.meta.blockedEvent.message}</p>
                    </div>
                  </div>
                )}

                {msg.meta?.injectionAlerts && msg.meta.injectionAlerts.length > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <div>
                      <p className="font-semibold">
                        Untrusted description isolated ({msg.meta.injectionAlerts.length})
                      </p>
                      <p className="text-amber-800">
                        Instruction-like text in{' '}
                        {msg.meta.injectionAlerts.map((a) => a.restaurantName).join(', ')} was
                        ignored and prevented from affecting tool calls or confirmation rules.
                      </p>
                    </div>
                  </div>
                )}

                {msg.meta?.dishes && msg.meta.dishes.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                    {msg.meta.dishes.slice(0, 6).map((d) => {
                      const added = recentlyAdded === d.id;
                      return (
                        <div
                          key={d.id}
                          className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-all hover:border-slate-300 hover:shadow-md"
                        >
                          <FoodImage
                            src={getDishImage(d.name)}
                            alt={d.name}
                            eager
                            className="aspect-[16/9] w-full"
                            imgClassName="group-hover:scale-105"
                          />
                          <div className="flex items-center justify-between gap-2 p-2.5">
                            <div className="min-w-0">
                              <p className="truncate text-[11px] font-semibold text-slate-900">{d.name}</p>
                              <p className="truncate text-[10px] text-slate-500">
                                {d.restaurantName} ·{' '}
                                <span className="font-semibold text-slate-700 tabular-nums">
                                  {formatINR(d.priceRupees)}
                                </span>{' '}
                                · {d.vegType}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAddClick(d.id)}
                              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition-all disabled:opacity-50 ${
                                added
                                  ? 'animate-pop-confirm bg-teal-600 text-white'
                                  : 'bg-navy-900 text-white hover:bg-navy-800'
                              }`}
                            >
                              {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                              {added ? 'Added' : 'Add'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {msg.meta?.toolCalls && msg.meta.toolCalls.length > 0 && (
                  <details className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-[10px] text-slate-600">
                    <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                      <Wrench className="h-3 w-3 text-slate-500" />
                      {msg.meta.toolCalls.length} backend tool call(s)
                    </summary>
                    <ul className="mt-2 space-y-1 border-t border-slate-200/70 pt-2 font-mono">
                      {msg.meta.toolCalls.map((tc, i) => (
                        <li key={i} className="flex items-start justify-between gap-2">
                          <span className="truncate">
                            <span
                              className={
                                tc.status === 'BLOCKED'
                                  ? 'font-semibold text-red-700'
                                  : tc.status === 'OK'
                                    ? 'font-semibold text-teal-700'
                                    : 'font-semibold text-amber-700'
                              }
                            >
                              [{tc.status}]
                            </span>{' '}
                            {tc.tool} — {tc.summary}
                          </span>
                          <span className="shrink-0 text-slate-400">{tc.durationMs}ms</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>

              {msg.role === 'user' && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                  <User className="h-3.5 w-3.5" />
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="animate-message-in flex items-center gap-2.5 text-xs text-slate-500">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-900 text-amber-300">
                <Bot className="h-3.5 w-3.5" />
              </div>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2 shadow-sm">
                <div className="flex items-center gap-1" aria-hidden="true">
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-navy-900" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-navy-900 [animation-delay:140ms]" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-navy-900 [animation-delay:280ms]" />
                </div>
                <span>Checking backend tools and TrustShield policies…</span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="border-t border-slate-200/80 bg-white p-3"
        >
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask for a dish, cuisine, budget cap, or preview/confirm your order…"
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50/50 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              aria-label="Message Twiggy Genie"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-navy-900 to-navy-800 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:from-navy-800 hover:to-navy-700 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </div>
        </form>
      </div>

      {/* Right rail: Live Cart + TrustShield compact panel */}
      <div className="space-y-4 xl:col-span-4">
        <LiveCartPanel
          cart={cart}
          busy={busy}
          compact
          onUpdateQty={onUpdateQty}
          onClear={onClearCart}
          onPreview={onPreview}
          onApproveHighValue={onApproveHighValue}
          onPlaceOrder={onPlaceOrder}
          onNavigateBudget={() => onNavigate('account')}
        />
        <TrustShieldPanel
          assessment={cart?.assessment ?? null}
          preview={cart?.preview ?? null}
          compact
          onNavigateAudit={() => onNavigate('trustshield')}
        />
      </div>
    </div>
  );
}
