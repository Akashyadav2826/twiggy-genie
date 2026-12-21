import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AuditEventView, CartView, InjectionAlert } from '@shared/trustshield';
import { api } from '../lib/api';
import { TrustShieldPanel } from './TrustShieldPanel';

const EVENT_TYPE_FILTERS = [
  '',
  'CART_MUTATION_ALLOWED',
  'CART_MUTATION_BLOCKED',
  'DIETARY_CONSTRAINT_VIOLATION',
  'ALLERGEN_CONSTRAINT_VIOLATION',
  'BUDGET_CONSTRAINT_VIOLATION',
  'RESTAURANT_UNAVAILABLE',
  'ORDER_PREVIEW_CREATED',
  'ORDER_PREVIEW_INVALIDATED',
  'ORDER_PREVIEW_EXPIRED',
  'HIGH_VALUE_APPROVAL_RECORDED',
  'ORDER_CONFIRMATION_REJECTED',
  'ORDER_PLACEMENT_SUCCEEDED',
  'ORDER_ACCESS_DENIED',
  'UNTRUSTED_CONTENT_DETECTED',
];

export function TrustShieldView({
  cart,
  onRefreshCart,
}: {
  cart: CartView | null;
  onRefreshCart: () => void;
}) {
  const [auditItems, setAuditItems] = useState<AuditEventView[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState('');
  const [loading, setLoading] = useState(true);
  const [injections, setInjections] = useState<InjectionAlert[]>([]);

  const loadAudit = async (p = page, et = eventType) => {
    setLoading(true);
    try {
      const res = await api.getAudit({ eventType: et || undefined, page: p, pageSize: 15 });
      setAuditItems(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit(page, eventType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, eventType]);

  useEffect(() => {
    api
      .getInjectionAlerts()
      .then((res) => setInjections(res.alerts))
      .catch(() => undefined);
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <TrustShieldPanel
            assessment={cart?.assessment ?? null}
            preview={cart?.preview ?? null}
          />
        </div>

        {/* Observed untrusted catalog content */}
        <div className="space-y-4 xl:col-span-5">
          <div className="rounded-2xl border border-slate-200/80 bg-white/95 shadow-card backdrop-blur-sm">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Prompt-Injection Observations ({injections.length})
                </h3>
              </div>
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                Isolated as data
              </span>
            </div>
            <div className="max-h-96 space-y-2.5 overflow-y-auto p-4">
              {injections.length === 0 ? (
                <p className="text-xs text-slate-500">No suspicious catalog text observed.</p>
              ) : (
                injections.map((alert) => (
                  <div
                    key={alert.restaurantId}
                    className="space-y-1 rounded-xl border border-amber-200/90 bg-amber-50/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-950">
                        {alert.restaurantName}{' '}
                        <span className="font-mono text-[10px] text-amber-700">({alert.restaurantId})</span>
                      </span>
                      <span className="rounded-md border border-amber-200 bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-800">
                        {alert.severity}
                      </span>
                    </div>
                    <p className="font-mono text-[10px] text-amber-800">
                      {alert.patterns.join(', ')}
                    </p>
                    <p className="text-[11px] italic text-amber-900">"{alert.excerpt}"</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white/95 p-4 text-xs shadow-card backdrop-blur-sm">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-blue-700" />
              Consistency Metadata
            </div>
            <dl className="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-50 p-3 font-mono text-[10px] text-slate-600">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Cart ID:</dt>
                <dd className="truncate">{cart?.cartId ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Snapshot Hash:</dt>
                <dd className="truncate">{cart?.snapshotHash ? `${cart.snapshotHash.slice(0, 20)}…` : '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Policy Version:</dt>
                <dd>{cart?.assessment.policyVersion ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Evaluated At:</dt>
                <dd>{cart?.assessment.evaluatedAt ? new Date(cart.assessment.evaluatedAt).toLocaleTimeString() : '—'}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      {/* Audit Timeline */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 shadow-card backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Persisted Audit Timeline{' '}
              <span className="font-normal text-slate-400">({total} events)</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              Append-only server events scoped to your authenticated account. Secrets and tokens are redacted.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={eventType}
              onChange={(e) => {
                setPage(1);
                setEventType(e.target.value);
              }}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              aria-label="Filter audit events"
            >
              {EVENT_TYPE_FILTERS.map((et) => (
                <option key={et || 'ALL'} value={et}>
                  {et || 'All event types'}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                onRefreshCart();
                loadAudit(page, eventType);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

        <div className="p-4">
          {loading ? (
            <div className="space-y-2 py-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 animate-shimmer rounded-lg bg-gradient-to-r from-slate-100 via-slate-50 to-slate-100 bg-[length:200%_100%]" />
              ))}
            </div>
          ) : auditItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
              No audit events recorded yet for this account/filter. Interact with the cart, chat, or restaurants to generate real backend events.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Event Type</th>
                    <th className="py-2 pr-3">Result</th>
                    <th className="py-2 pr-3">Reason Code</th>
                    <th className="py-2 pr-3">Message</th>
                    <th className="py-2">Resource</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditItems.map((evt) => (
                    <tr key={evt.eventId} className="align-top transition-colors hover:bg-slate-50/80">
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[10px] text-slate-500">
                        {new Date(evt.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[10px] font-semibold text-slate-800">
                        {evt.eventType}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            evt.result === 'ALLOWED'
                              ? 'bg-teal-50 text-teal-800'
                              : evt.result === 'BLOCKED' || evt.result === 'DENIED'
                                ? 'bg-red-50 text-red-800'
                                : evt.result === 'OBSERVED'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-blue-50 text-blue-800'
                          }`}
                        >
                          {evt.result}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[10px] text-slate-600">
                        {evt.reasonCode}
                      </td>
                      <td className="max-w-md py-2.5 pr-3 text-slate-700">
                        {evt.message}
                        {evt.correlationId && (
                          <div className="mt-0.5 font-mono text-[9px] text-slate-400">
                            corr: {evt.correlationId}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 font-mono text-[10px] text-slate-500">
                        {evt.resourceType}:{evt.resourceId.slice(0, 14)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
