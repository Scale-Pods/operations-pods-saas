import React, { useState } from 'react';
import { Check, ExternalLink, ShieldAlert } from 'lucide-react';
import type { AuditException } from '../types';

interface AuditExceptionsViewProps {
  exceptions: AuditException[];
  onOpenRun: (runId: string) => void;
  onResolveException: (params: {
    exceptionId: string;
    resolutionStatus: 'acknowledged' | 'corrected' | 'dismissed';
    resolutionNote: string;
  }) => Promise<void>;
}

export const AuditExceptionsView: React.FC<AuditExceptionsViewProps> = ({
  exceptions,
  onOpenRun,
  onResolveException
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('open');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const visible = exceptions.filter((e) => {
    if (filter === 'open') return e.resolution_status === 'open';
    if (filter === 'resolved') return e.resolution_status !== 'open';
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="liquid-glass rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">Audit Exceptions Queue</h2>
            <p className="text-xs text-slate-400">
              Duplicate traceability keys, unknown vendors, out-of-range rates, over-invoicing, and low scan confidence.
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg p-1 bg-[var(--raised)] border border-[var(--line)] text-xs">
          {(['open', 'resolved', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1 rounded-md capitalize ${filter === tab ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400'}`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="liquid-glass rounded-xl p-8 text-center text-xs text-slate-400">No exceptions in this view.</div>
      ) : (
        <div className="space-y-3">
          {visible.map((exc) => (
            <div key={exc.id} className="liquid-glass rounded-xl p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] uppercase border ${
                      exc.severity === 'critical'
                        ? 'bg-red-500/20 text-red-200 border-red-500/50 font-bold'
                        : exc.severity === 'mismatch'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {exc.severity}
                  </span>
                  <span className="text-xs font-mono text-slate-400">{exc.exception_type}</span>
                  <h3 className="text-sm font-semibold text-white">{exc.title}</h3>
                </div>
                <button type="button" onClick={() => onOpenRun(exc.audit_run_id)} className="btn-secondary px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 self-start">
                  Inspect Audit <ExternalLink className="w-3 h-3" />
                </button>
              </div>

              <p className="text-xs text-slate-300">{exc.description}</p>

              {exc.resolution_status === 'open' ? (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input type="text" value={notes[exc.id] || ''} onChange={(e) => setNotes((p) => ({ ...p, [exc.id]: e.target.value }))} placeholder="Resolution note..." className="liquid-glass-input flex-1 rounded-lg px-2.5 py-1.5 text-xs" />
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => onResolveException({ exceptionId: exc.id, resolutionStatus: 'acknowledged', resolutionNote: notes[exc.id] || '' })} className="btn-secondary px-3 py-1.5 rounded-lg text-xs flex items-center gap-1">
                      <Check className="w-3.5 h-3.5 text-emerald-400" /> Acknowledge
                    </button>
                    <button type="button" onClick={() => onResolveException({ exceptionId: exc.id, resolutionStatus: 'dismissed', resolutionNote: notes[exc.id] || '' })} className="btn-ghost px-3 py-1.5 rounded-lg text-xs text-slate-400">
                      Dismiss
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-emerald-300">
                  Status: {exc.resolution_status} {exc.resolution_note ? `— ${exc.resolution_note}` : ''}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
