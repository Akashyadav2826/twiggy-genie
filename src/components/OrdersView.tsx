import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Package, ShieldCheck, XCircle } from 'lucide-react';
import { ORDER_LIFECYCLE, type OrderStatus, type OrderView } from '@shared/trustshield';
import { api, formatINR } from '../lib/api';
import { getDishImage } from '../lib/foodMedia';
import { BlockedBanner, type BlockedAlertState } from './BlockedBanner';
import { FoodImage } from './FoodImage';

export function OrdersView({
  onChanged,
}: {
  onChanged?: () => void;
}) {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [alert, setAlert] = useState<BlockedAlertState | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getOrders();
      setOrders(res.orders);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCancel = async (orderId: string) => {
    setBusyId(orderId);
    setAlert(null);
    try {
      await api.cancelOrder(orderId);
      await load();
      onChanged?.();
    } catch (err) {
      setAlert({
        code: 'ORDER_STATE_INVALID',
        title: 'Cancellation blocked',
        message: err instanceof Error ? err.message : 'Unable to cancel order.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvance = async (order: OrderView) => {
    const idx = ORDER_LIFECYCLE.indexOf(order.status);
    if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) return;
    const next = ORDER_LIFECYCLE[idx + 1] as Exclude<OrderStatus, 'PLACED' | 'CANCELLED'>;
    setBusyId(order.orderId);
    setAlert(null);
    try {
      await api.advanceOrder(order.orderId, next);
      await load();
      onChanged?.();
    } catch (err) {
      setAlert({
        code: 'ORDER_STATE_INVALID',
        title: 'Transition blocked',
        message: err instanceof Error ? err.message : 'Invalid state transition.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {alert && <BlockedBanner alert={alert} onDismiss={() => setAlert(null)} />}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-44 animate-shimmer rounded-2xl border border-slate-200 bg-gradient-to-r from-white via-slate-100 to-white bg-[length:200%_100%]" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/90 p-14 text-center shadow-card">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Package className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-800">No orders placed yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Add compatible dishes, generate a verified order preview, and place your first order.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order, idx) => {
            const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
            const isCancelled = order.status === 'CANCELLED';
            const canCancel = order.status === 'PLACED' || order.status === 'ACCEPTED';
            const canAdvance = !isCancelled && currentIdx >= 0 && currentIdx < ORDER_LIFECYCLE.length - 1;

            return (
              <div
                key={order.orderId}
                style={{ animationDelay: `${Math.min(idx, 5) * 40}ms` }}
                className="animate-card-enter space-y-3.5 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-card backdrop-blur-sm transition-shadow hover:shadow-cardHover"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">{order.restaurantName}</h3>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                        {order.orderId}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                        <ShieldCheck className="h-3 w-3" />
                        Verified
                      </span>
                      {order.highValueApproved && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          ₹2,000+ approved
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Deliver to: {order.deliveryAddress} · Placed {new Date(order.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-base font-bold text-slate-900">{formatINR(order.totals.payableTotalRupees)}</p>
                    <p className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Clock className="h-3 w-3" />
                      ETA {order.etaMinutes} min
                    </p>
                  </div>
                </div>

                {/* Lifecycle stepper */}
                {isCancelled ? (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800">
                    <XCircle className="h-4 w-4" />
                    CANCELLED {order.cancelledAt ? `· ${new Date(order.cancelledAt).toLocaleTimeString()}` : ''}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {ORDER_LIFECYCLE.map((step, i) => {
                      const done = i <= currentIdx;
                      const current = i === currentIdx;
                      return (
                        <div key={step} className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-all duration-300 ${
                              current
                                ? 'animate-pop-confirm border-teal-500 bg-teal-600 text-white shadow-sm'
                                : done
                                  ? 'border-teal-200 bg-teal-50 text-teal-800'
                                  : 'border-slate-200 bg-slate-50 text-slate-400'
                            }`}
                          >
                            {done && <CheckCircle2 className="h-3 w-3" />}
                            {step}
                          </span>
                          {i < ORDER_LIFECYCLE.length - 1 && (
                            <ArrowRight
                              className={`h-3 w-3 ${done && i < currentIdx ? 'text-teal-500' : 'text-slate-300'}`}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 bg-slate-50/70 text-xs">
                  {order.items.map((item) => (
                    <li key={item.dishId} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FoodImage
                          src={getDishImage(item.name)}
                          alt={item.name}
                          className="h-9 w-12 shrink-0 rounded-lg"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">
                            {item.quantity}× {item.name}
                          </p>
                          <p className="text-[10px] uppercase text-slate-400">{item.vegType}</p>
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                        {formatINR(item.lineTotalRupees)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[10px] text-slate-500">
                  <div className="flex flex-wrap gap-3 font-mono">
                    <span>asmt: {order.assessmentId.slice(0, 16)}…</span>
                    <span>snapshot: {order.snapshotHash.slice(0, 12)}…</span>
                    <span>policy: {order.policyVersion}</span>
                  </div>
                  <div className="flex gap-2">
                    {canAdvance && (
                      <button
                        type="button"
                        disabled={busyId === order.orderId}
                        onClick={() => handleAdvance(order)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                      >
                        Advance to {ORDER_LIFECYCLE[currentIdx + 1]}
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        disabled={busyId === order.orderId}
                        onClick={() => handleCancel(order.orderId)}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
