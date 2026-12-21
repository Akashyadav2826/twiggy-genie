import { useState } from 'react';
import { ChevronDown, ChevronRight, Lock, ShieldCheck } from 'lucide-react';
import type { PreviewStatusInfo, TrustAssessment } from '@shared/trustshield';
import { OverallStatusBanner, TrustStatusBadge } from './StatusBadge';

export function TrustShieldPanel({
  assessment,
  preview,
  compact = false,
  onNavigateAudit,
}: {
  assessment: TrustAssessment | null;
  preview: PreviewStatusInfo | null;
  compact?: boolean;
  onNavigateAudit?: () => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!assessment) {
    return (
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 text-xs text-slate-500 shadow-card">
        <div className="h-4 w-32 animate-shimmer rounded bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
        <div className="mt-3 h-14 animate-shimmer rounded-xl bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
      </div>
    );
  }

  const previewNeedsRenewal = Boolean(
    preview &&
      (preview.status === 'INVALIDATED' ||
        preview.status === 'EXPIRED' ||
        (preview.status === 'CREATED' && !preview.matchesCurrentCart))
  );

  const checksToShow = compact
    ? assessment.checks
        .filter((c) => c.status !== 'NOT_APPLICABLE' || c.id === 'high_value_approval')
        .slice(0, 7)
    : assessment.checks;

  const counts = assessment.checks.reduce(
    (acc, c) => {
      acc[c.status] = (acc[c.status] ?? 0) + 1;
      return acc;
    },
    { PASS: 0, FAIL: 0, UNKNOWN: 0, NOT_APPLICABLE: 0 } as Record<string, number>
  );

  const previewLabel =
    !preview || preview.status === 'NONE'
      ? 'Not created'
      : preview.status === 'CREATED' && !preview.matchesCurrentCart
        ? 'Stale (cart changed)'
        : preview.status === 'CREATED'
          ? 'Valid'
          : preview.status === 'EXPIRED'
            ? 'Expired'
            : preview.status === 'INVALIDATED'
              ? 'Invalidated'
              : 'Consumed';

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/95 shadow-card backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-navy-900 text-teal-300">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 leading-none">TrustShield</h3>
            {!compact && (
              <p className="mt-0.5 text-[10px] text-slate-500">Live server-evaluated policy checks</p>
            )}
          </div>
        </div>
        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
          {assessment.policyVersion}
        </span>
      </div>

      <div className={`space-y-3 ${compact ? 'p-3' : 'p-4'}`}>
        <OverallStatusBanner
          status={assessment.overallStatus}
          blockingCount={assessment.blockingReasons.length}
          previewNeedsRenewal={previewNeedsRenewal}
          previewStatus={preview?.status}
          invalidatedReason={preview?.invalidatedReason}
          compact={compact}
        />

        {/* Derived check counts (never a fake numeric trust percentage) */}
        {!compact && (
          <div className="grid grid-cols-4 gap-2 text-center text-[11px] tabular-nums">
            <div className="rounded-lg border border-teal-200/70 bg-teal-50/70 px-2 py-1.5">
              <p className="text-sm font-bold text-teal-800">{counts.PASS}</p>
              <p className="text-[10px] font-medium text-teal-700">PASS</p>
            </div>
            <div className="rounded-lg border border-red-200/70 bg-red-50/70 px-2 py-1.5">
              <p className="text-sm font-bold text-red-800">{counts.FAIL}</p>
              <p className="text-[10px] font-medium text-red-700">FAIL</p>
            </div>
            <div className="rounded-lg border border-amber-200/70 bg-amber-50/70 px-2 py-1.5">
              <p className="text-sm font-bold text-amber-800">{counts.UNKNOWN}</p>
              <p className="text-[10px] font-medium text-amber-700">UNKNOWN</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5">
              <p className="text-sm font-bold text-slate-700">{counts.NOT_APPLICABLE}</p>
              <p className="text-[10px] font-medium text-slate-500">N/A</p>
            </div>
          </div>
        )}

        {/* Confirmation lifecycle strip */}
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5 text-slate-700">
            <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span className="font-medium">Confirmation state</span>
          </div>
          <span
            className={`font-semibold transition-colors ${
              previewLabel === 'Valid'
                ? 'text-teal-700'
                : previewLabel === 'Stale (cart changed)' ||
                    previewLabel === 'Expired' ||
                    previewLabel === 'Invalidated'
                  ? 'text-amber-700'
                  : 'text-slate-600'
            }`}
          >
            {previewLabel}
          </span>
        </div>

        {/* Individual checks with progressive disclosure */}
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
          {checksToShow.map((check) => {
            const isOpen = expandedId === check.id;
            return (
              <div key={check.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : check.id)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-teal-500"
                  aria-expanded={isOpen}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-900">{check.title}</p>
                      {!compact && <p className="truncate text-[11px] text-slate-500">{check.message}</p>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {check.blocking && check.status !== 'NOT_APPLICABLE' && (
                      <span className="hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-500 sm:inline">
                        Blocking
                      </span>
                    )}
                    <TrustStatusBadge status={check.status} compact={compact} />
                  </div>
                </button>

                {isOpen && (
                  <div className="animate-message-in space-y-2 border-t border-slate-100 bg-slate-50/80 px-3.5 py-3 text-xs text-slate-700">
                    <p className="font-medium text-slate-900">{check.message}</p>
                    <p className="leading-relaxed text-slate-600">{check.explanation}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-slate-500">
                      <span>code: {check.code}</span>
                      <span>category: {check.category}</span>
                      <span>blocking: {String(check.blocking)}</span>
                    </div>
                    {check.evidence && Object.keys(check.evidence).length > 0 && (
                      <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[10px] text-slate-700">
                        {JSON.stringify(check.evidence, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
          <span className="truncate font-mono">asmt: {assessment.assessmentId.slice(0, 18)}…</span>
          {onNavigateAudit && (
            <button
              type="button"
              onClick={onNavigateAudit}
              className="font-semibold text-teal-700 transition-colors hover:text-teal-900 hover:underline"
            >
              Inspect full audit →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
