import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { CartView } from '@shared/trustshield';
import { formatINR } from '../lib/api';
import { getCuisineImage, getDishImage } from '../lib/foodMedia';
import { FoodImage } from './FoodImage';

export function LiveCartPanel({
  cart,
  busy,
  onUpdateQty,
  onClear,
  onPreview,
  onApproveHighValue,
  onPlaceOrder,
  onNavigateBudget,
  compact = false,
}: {
  cart: CartView | null;
  busy: boolean;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClear: () => void;
  onPreview: () => void;
  onApproveHighValue: (confirmationId: string) => void;
  onPlaceOrder: (confirmationId: string, additionalApproval?: boolean) => void;
  onNavigateBudget?: () => void;
  compact?: boolean;
}) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    const expiresAt = cart?.preview?.expiresAt;
    if (!expiresAt || cart?.preview?.status !== 'CREATED') {
      setSecondsLeft(null);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [cart?.preview?.expiresAt, cart?.preview?.status]);

  if (!cart) {
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-card">
        <div className="h-4 w-28 animate-shimmer rounded bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
        <div className="mt-3 h-24 animate-shimmer rounded-xl bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
      </div>
    );
  }

  const hasValidPreview =
    cart.preview.status === 'CREATED' &&
    cart.preview.matchesCurrentCart &&
    Boolean(cart.preview.confirmationId) &&
    (secondsLeft === null || secondsLeft > 0);

  const needsHighValueApproval =
    hasValidPreview &&
    cart.totals.requiresAdditionalApproval &&
    !cart.preview.highValueApproved;

  const canPlaceOrder =
    hasValidPreview &&
    cart.assessment.blockingReasons.length === 0 &&
    !needsHighValueApproval;

  const budgetPct =
    cart.totals.budgetPaise > 0
      ? Math.min(100, Math.round((cart.totals.payableTotalPaise / cart.totals.budgetPaise) * 100))
      : 0;

  const previewExpiredOrInvalid =
    cart.preview.status === 'EXPIRED' ||
    cart.preview.status === 'INVALIDATED' ||
    (cart.preview.status === 'CREATED' && !cart.preview.matchesCurrentCart);

  const lockedReasonLabel =
    cart.assessment.blockingReasons.length > 0
      ? 'Blocked by TrustShield'
      : needsHighValueApproval
        ? 'Approve ₹2,000+ First'
        : cart.preview.status === 'EXPIRED'
          ? 'Renew Expired Preview to Order'
          : cart.preview.status === 'INVALIDATED'
            ? 'Renew Invalidated Preview'
            : !hasValidPreview
              ? 'Preview Order First to Unlock'
              : 'Place Verified Order';

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/95 shadow-card backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-spice-50 text-spice-600">
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            Live Cart{' '}
            <span
              key={cart.itemCount}
              className="animate-pulse-bump inline-block text-slate-400 tabular-nums"
            >
              ({cart.itemCount})
            </span>
          </h3>
        </div>
        {cart.items.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        )}
      </div>

      <div className={`space-y-3.5 ${compact ? 'p-3' : 'p-4'}`}>
        {cart.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-gradient-to-br from-slate-50 to-orange-50/30 p-6 text-center">
            <ShoppingBag className="mx-auto mb-2 h-7 w-7 text-slate-300" aria-hidden="true" />
            <p className="text-xs font-semibold text-slate-700">Your cart is empty</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Ask Genie for a dish or explore Restaurants to add TrustShield-verified items.
            </p>
          </div>
        ) : (
          <>
            {cart.restaurant && (
              <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-2">
                <FoodImage
                  src={getCuisineImage(cart.restaurant.cuisine, cart.restaurant.id)}
                  alt={`${cart.restaurant.name} (${cart.restaurant.cuisine})`}
                  className="h-11 w-14 shrink-0 rounded-lg"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-900">{cart.restaurant.name}</p>
                  <p className="truncate text-[11px] text-slate-500">
                    {cart.restaurant.city} · {cart.restaurant.cuisine}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    cart.restaurant.isOpen
                      ? 'border border-teal-200 bg-teal-50 text-teal-800'
                      : 'border border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  {cart.restaurant.isOpen ? 'OPEN' : 'CLOSED'}
                </span>
              </div>
            )}

            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
              {cart.items.map((item) => (
                <li
                  key={item.dishId}
                  className="animate-message-in flex items-center gap-2.5 bg-white px-2.5 py-2 transition-colors hover:bg-slate-50/60"
                >
                  <FoodImage
                    src={getDishImage(item.name, cart.restaurant?.cuisine)}
                    fallbackSrc={cart.restaurant ? getCuisineImage(cart.restaurant.cuisine, item.restaurantId) : undefined}
                    alt={item.name}
                    className="h-12 w-14 shrink-0 rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-900">{item.name}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatINR(item.unitPriceRupees)} × {item.quantity} ={' '}
                      <span
                        key={`${item.dishId}-${item.lineTotalPaise}`}
                        className="animate-pulse-bump inline-block font-semibold text-slate-800"
                      >
                        {formatINR(item.lineTotalRupees)}
                      </span>
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="uppercase">{item.vegType}</span>
                      {item.allergens && item.allergens.length > 0 && (
                        <span>· {item.allergens.join(', ')}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                      aria-label={`Decrease quantity of ${item.name}`}
                      className="rounded-md p-1 text-slate-600 transition-colors hover:bg-white hover:shadow-sm disabled:opacity-40"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span
                      key={`${item.dishId}-q-${item.quantity}`}
                      className="animate-pulse-bump w-5 text-center text-xs font-semibold tabular-nums"
                    >
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                      aria-label={`Increase quantity of ${item.name}`}
                      className="rounded-md p-1 text-slate-600 transition-colors hover:bg-white hover:shadow-sm disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Server-computed totals breakdown */}
            <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/90 p-3 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatINR(cart.totals.subtotalRupees)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery fee</span>
                <span>{formatINR(cart.totals.deliveryFeeRupees)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST (5%)</span>
                <span>{formatINR(cart.totals.taxRupees)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                <span>Payable total</span>
                <span key={cart.totals.payableTotalPaise} className="animate-pulse-bump inline-block">
                  {formatINR(cart.totals.payableTotalRupees)}
                </span>
              </div>
              {cart.etaMinutes && (
                <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-slate-500">
                  <Clock className="h-3 w-3" />
                  <span>Estimated delivery: {cart.etaMinutes} min</span>
                </div>
              )}
            </div>

            {/* Budget utilization */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600">
                  Saved budget: <strong className="tabular-nums">{formatINR(cart.totals.budgetRupees)}</strong>
                </span>
                <span
                  className={`font-semibold ${
                    cart.totals.exceedsBudget ? 'text-red-700' : 'text-teal-700'
                  }`}
                >
                  {cart.totals.exceedsBudget ? 'Exceeded' : `${budgetPct}% used`}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out ${
                    cart.totals.exceedsBudget
                      ? 'bg-red-600'
                      : budgetPct > 85
                        ? 'bg-amber-500'
                        : 'bg-teal-600'
                  }`}
                  style={{ width: `${Math.min(100, budgetPct)}%` }}
                />
              </div>
              {cart.totals.exceedsBudget && onNavigateBudget && (
                <button
                  type="button"
                  onClick={onNavigateBudget}
                  className="text-[11px] font-semibold text-blue-700 hover:underline"
                >
                  Revise saved budget in Account / Profile →
                </button>
              )}
            </div>

            {/* Preview / Confirmation lifecycle box */}
            {cart.preview.status === 'INVALIDATED' && (
              <div className="animate-message-in flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Preview invalidated: {cart.preview.invalidatedReason}</span>
              </div>
            )}

            {cart.preview.status === 'EXPIRED' && (
              <div className="animate-message-in flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Confirmation expired — click <strong>Renew Order Preview</strong> below to lock a fresh snapshot.</span>
              </div>
            )}

            {hasValidPreview && cart.preview.confirmationId && (
              <div className="animate-pop-confirm space-y-1.5 rounded-xl border border-teal-200 bg-gradient-to-r from-teal-50 to-emerald-50/50 p-3 text-[11px] text-teal-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" />
                    Preview locked
                  </span>
                  {secondsLeft !== null && (
                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-800 border border-teal-200">
                      {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
                    </span>
                  )}
                </div>
                <p className="truncate font-mono text-[10px] text-teal-800">
                  {cart.preview.confirmationId}
                </p>
              </div>
            )}

            {needsHighValueApproval && cart.preview.confirmationId && (
              <div className="animate-message-in space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-semibold">Extra ₹2,000+ approval required</p>
                    <p className="text-[11px] leading-relaxed text-amber-800">
                      Payable total is <strong>{formatINR(cart.totals.payableTotalRupees)}</strong>, which exceeds the ₹2,000 threshold. Approve this exact snapshot before placing the order.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onApproveHighValue(cart.preview.confirmationId!)}
                  className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-50"
                >
                  Explicitly Approve {formatINR(cart.totals.payableTotalRupees)} Order
                </button>
              </div>
            )}

            {/* Action buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onPreview}
                className={`w-full rounded-xl px-3 py-2.5 text-xs font-semibold shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-navy-900/20 disabled:opacity-50 ${
                  previewExpiredOrInvalid || !hasValidPreview
                    ? 'bg-gradient-to-r from-navy-900 to-navy-800 text-white hover:from-navy-800 hover:to-navy-700'
                    : 'border border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50'
                }`}
              >
                {hasValidPreview
                  ? 'Regenerate Order Preview'
                  : previewExpiredOrInvalid
                    ? 'Renew Order Preview (Verify & Lock)'
                    : 'Preview Order (Verify & Lock)'}
              </button>

              <button
                type="button"
                disabled={busy || !canPlaceOrder}
                onClick={() =>
                  cart.preview.confirmationId &&
                  onPlaceOrder(cart.preview.confirmationId, cart.preview.highValueApproved)
                }
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-700 to-teal-600 px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:from-teal-600 hover:to-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:cursor-not-allowed disabled:border disabled:border-slate-200 disabled:from-slate-100 disabled:to-slate-100 disabled:text-slate-500 disabled:shadow-none"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{canPlaceOrder ? 'Place Verified Order' : lockedReasonLabel}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
