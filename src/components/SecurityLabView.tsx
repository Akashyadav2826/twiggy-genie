import { useState } from 'react';
import { CheckCircle2, FlaskConical, Play, XCircle } from 'lucide-react';
import { api, type LabProbeResult } from '../lib/api';

export function SecurityLabView() {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<{
    executedAt: string;
    policyVersion: string;
    total: number;
    passed: number;
    results: LabProbeResult[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSuite = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runSecurityLab();
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Security Lab run failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-card backdrop-blur-sm">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-indigo-900 text-teal-300 shadow-sm">
            <FlaskConical className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">TrustShield Live Security Lab</h2>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-slate-600">
              Executes 10 real end-to-end adversarial probes against an isolated in-memory SQLite database seeded from the Twiggy Genie dataset using the exact same production policy, commerce, and confirmation services. Your active cart and orders are untouched.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={runSuite}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-navy-900 to-navy-800 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:from-navy-800 hover:to-navy-700 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {running ? 'Running real probes…' : 'Run Security Suite'}
        </button>
      </div>

      {!report && !running && !error && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-12 text-center shadow-card">
          <FlaskConical className="mx-auto mb-2.5 h-8 w-8 text-slate-300" />
          <p className="text-sm font-semibold text-slate-800">No probe run executed yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Click <strong>Run Security Suite</strong> above to run live dietary, allergen, unknown-data, ₹2,000+, expiry, replay, closure, cross-user, and prompt-injection checks.
          </p>
        </div>
      )}

      {running && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 animate-shimmer rounded-2xl border border-slate-200 bg-gradient-to-r from-white via-slate-100 to-white bg-[length:200%_100%]" />
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {report && !running && (
        <div className="space-y-3">
          <div className="animate-message-in flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 text-xs shadow-card">
            <div className="flex items-center gap-3">
              <span
                className={`rounded-full border px-3 py-0.5 font-semibold ${
                  report.passed === report.total
                    ? 'border-teal-200 bg-teal-50 text-teal-800'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {report.passed} / {report.total} passed
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                policy: {report.policyVersion}
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              Executed {new Date(report.executedAt).toLocaleString()}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {report.results.map((r, idx) => (
              <div
                key={r.id}
                style={{ animationDelay: `${idx * 35}ms` }}
                className={`animate-card-enter space-y-2 rounded-2xl border bg-white/95 p-4 shadow-card transition-shadow hover:shadow-cardHover ${
                  r.passed ? 'border-slate-200/80' : 'border-red-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                      {r.category}
                    </span>
                    <h3 className="mt-1 text-xs font-bold text-slate-900">{r.title}</h3>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      r.passed
                        ? 'border-teal-200 bg-teal-50 text-teal-800'
                        : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    {r.passed ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                    {r.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  <strong>Expected:</strong> {r.expected}
                </p>
                <p className="text-[11px] text-slate-700">
                  <strong>Actual:</strong> {r.actual}
                </p>
                <div className="flex flex-wrap gap-3 font-mono text-[10px] text-slate-500">
                  {r.errorCode && <span>code: {r.errorCode}</span>}
                  {r.httpStatus && <span>http: {r.httpStatus}</span>}
                  <span>{r.durationMs}ms</span>
                </div>
                <pre className="max-h-24 overflow-auto rounded-lg border border-slate-100 bg-slate-50 p-2 font-mono text-[10px] text-slate-600">
                  {JSON.stringify(r.evidence, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
