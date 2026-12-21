import { AlertTriangle, CheckCircle2, HelpCircle, MinusCircle, XCircle } from 'lucide-react';
import type { OverallStatus, TrustStatus } from '@shared/trustshield';

export function TrustStatusBadge({ status, compact = false }: { status: TrustStatus; compact?: boolean }) {
  const styles: Record<TrustStatus, { cls: string; label: string; Icon: typeof CheckCircle2 }> = {
    PASS: {
      cls: 'bg-teal-50 text-teal-800 border-teal-200/90',
      label: 'PASS',
      Icon: CheckCircle2,
    },
    FAIL: {
      cls: 'bg-red-50 text-red-800 border-red-200/90',
      label: 'FAIL',
      Icon: XCircle,
    },
    UNKNOWN: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200/90',
      label: 'UNKNOWN',
      Icon: AlertTriangle,
    },
    NOT_APPLICABLE: {
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
      label: 'N/A',
      Icon: MinusCircle,
    },
  };

  const { cls, label, Icon } = styles[status] ?? {
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
    label: status,
    Icon: HelpCircle,
  };

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold tracking-wide transition-colors duration-200 ${cls} ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      }`}
    >
      <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function OverallStatusBanner({
  status,
  blockingCount,
  previewNeedsRenewal,
  previewStatus,
  invalidatedReason,
  compact = false,
}: {
  status: OverallStatus;
  blockingCount: number;
  previewNeedsRenewal: boolean;
  previewStatus?: string | null;
  invalidatedReason?: string | null;
  compact?: boolean;
}) {
  if (previewNeedsRenewal && status !== 'BLOCKED') {
    const title =
      previewStatus === 'EXPIRED'
        ? 'Order preview expired'
        : previewStatus === 'INVALIDATED'
          ? 'Order preview invalidated'
          : 'Cart changed since preview';
    const subtitle =
      previewStatus === 'EXPIRED'
        ? 'Your confirmation window elapsed. Generate a fresh preview before placing the order.'
        : previewStatus === 'INVALIDATED'
          ? invalidatedReason || 'Your previous preview was invalidated after a state change. Generate a fresh preview.'
          : 'Your cart, profile, or prices changed after the last preview. Generate a fresh preview before placing the order.';

    return (
      <div
        className={`flex items-start gap-3 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50/60 transition-colors duration-200 ${
          compact ? 'p-2.5' : 'p-4'
        }`}
        role="status"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-amber-950`}>
            {title}
          </p>
          <p className="text-xs text-amber-800">{subtitle}</p>
        </div>
      </div>
    );
  }

  const config: Record<
    OverallStatus,
    {
      wrap: string;
      iconWrap: string;
      titleCls: string;
      textCls: string;
      title: string;
      subtitle: string;
      Icon: typeof CheckCircle2;
    }
  > = {
    PASS: {
      wrap: 'border-teal-200 bg-gradient-to-r from-teal-50 via-emerald-50/60 to-white',
      iconWrap: 'bg-teal-100 text-teal-700',
      titleCls: 'text-teal-950',
      textCls: 'text-teal-800',
      title: 'All required checks passed',
      subtitle: 'Server-side dietary, allergen, budget, and availability checks are satisfied.',
      Icon: CheckCircle2,
    },
    BLOCKED: {
      wrap: 'border-red-200 bg-gradient-to-r from-red-50 via-rose-50/60 to-white',
      iconWrap: 'bg-red-100 text-red-700',
      titleCls: 'text-red-950',
      textCls: 'text-red-800',
      title: 'Order blocked',
      subtitle: `${blockingCount} blocking TrustShield check(s) must be resolved before ordering.`,
      Icon: XCircle,
    },
    REVIEW_REQUIRED: {
      wrap: 'border-amber-200 bg-gradient-to-r from-amber-50 via-yellow-50/60 to-white',
      iconWrap: 'bg-amber-100 text-amber-700',
      titleCls: 'text-amber-950',
      textCls: 'text-amber-800',
      title: 'Additional review required',
      subtitle: 'Review pending high-value approval or untrusted-content observations before placing the order.',
      Icon: AlertTriangle,
    },
  };

  const c = config[status];
  const Icon = c.Icon;

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border transition-colors duration-200 ${c.wrap} ${
        compact ? 'p-2.5' : 'p-4'
      }`}
      role="status"
    >
      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${c.iconWrap}`}>
        <Icon className="h-4.5 w-4.5" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold ${c.titleCls}`}>{c.title}</p>
        <p className={`text-xs ${c.textCls}`}>{c.subtitle}</p>
      </div>
    </div>
  );
}
