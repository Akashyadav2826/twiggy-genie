import { ShieldAlert, X } from 'lucide-react';

export interface BlockedAlertState {
  code: string;
  title: string;
  message: string;
  cartChanged?: boolean;
  nextAction?: string;
}

export function BlockedBanner({
  alert,
  onDismiss,
  onAction,
  actionLabel,
}: {
  alert: BlockedAlertState;
  onDismiss?: () => void;
  onAction?: () => void;
  actionLabel?: string;
}) {
  return (
    <div
      key={`${alert.code}-${alert.message}`}
      className="animate-alert-shake rounded-xl border border-red-200 bg-gradient-to-r from-red-50 via-rose-50/70 to-white p-4 text-red-900 shadow-card"
      role="alert"
      aria-live="assertive"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
            <ShieldAlert className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-red-950">{alert.title}</span>
              <span className="rounded-md bg-red-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-800">
                {alert.code}
              </span>
              {alert.cartChanged === false && (
                <span className="rounded-md border border-red-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-red-800">
                  Cart left unchanged (server confirmed)
                </span>
              )}
            </div>
            <p className="leading-relaxed text-red-800">{alert.message}</p>
            {alert.nextAction && (
              <p className="text-red-700">
                <span className="font-semibold">Next step:</span> {alert.nextAction}
              </p>
            )}
            {onAction && actionLabel && (
              <button
                type="button"
                onClick={onAction}
                className="mt-1.5 inline-flex items-center rounded-lg border border-red-300 bg-white px-3 py-1 text-[11px] font-semibold text-red-800 transition-colors hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-400"
              >
                {actionLabel}
              </button>
            )}
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss alert"
            className="rounded-lg p-1 text-red-600 transition-colors hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
