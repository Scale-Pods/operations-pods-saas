import React, { useState } from 'react';
import { Check, ExternalLink, ShieldAlert } from 'lucide-react';
import type { AuditException } from '../types';
import { AuditStatusBadge, statusTone } from './AuditStatusBadge';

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
      <div className="p3-card overflow-hidden">
        <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p3-kpi-icon" style={{ '--kpi-accent': 'var(--p3-red)' } as React.CSSProperties}>
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="p3-font-display text-base font-bold text-white">Audit Exceptions Queue</h2>
              <p className="text-xs text-[#8da5d6] mt-0.5">
                Duplicate traceability keys, unknown vendors, out-of-range rates, over-invoicing, and scan flags.
              </p>
            </div>
          </div>
          <span className="text-xs text-[#5b76aa] tabular-nums">{visible.length} shown</span>
        </div>

        <div className="p3-tabbar">
          <div className="flex items-center gap-2">
            {(['open', 'resolved', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`p3-tab-btn capitalize ${filter === tab ? 'on' : ''}`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="p3-card p-10 text-center text-xs text-[#8da5d6]">No exceptions in this view.</div>
      ) : (
        <div className="space-y-3">
          {visible.map((exc) => {
            const tone = statusTone(exc.severity);
            const borderAccent =
              tone === 'crit'
                ? 'border-l-[3px] border-l-[#ff5a6e]'
                : tone === 'mis'
                  ? 'border-l-[3px] border-l-[#fb923c]'
                  : tone === 'miss'
                    ? 'border-l-[3px] border-l-[#c084fc]'
                    : tone === 'ok'
                      ? 'border-l-[3px] border-l-[#34d399]'
                      : 'border-l-[3px] border-l-[#f5b83d]';
            return (
              <div key={exc.id} className={`p3-card p-5 space-y-3 ${borderAccent}`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <AuditStatusBadge status={exc.severity} />
                    <span className="text-xs font-mono text-[#5b76aa]">{exc.exception_type}</span>
                    <h3 className="p3-font-display text-sm font-bold text-white">{exc.title}</h3>
                  </div>
                  <button type="button" onClick={() => onOpenRun(exc.audit_run_id)} className="btn-secondary px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5 self-start">
                    Inspect Audit <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                <p className="text-xs text-[#8da5d6] leading-relaxed">{exc.description}</p>

                {exc.resolution_status === 'open' ? (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input type="text" value={notes[exc.id] || ''} onChange={(e) => setNotes((p) => ({ ...p, [exc.id]: e.target.value }))} placeholder="Resolution note..." className="liquid-glass-input flex-1 rounded-xl px-3 py-2 text-xs" />
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => onResolveException({ exceptionId: exc.id, resolutionStatus: 'acknowledged', resolutionNote: notes[exc.id] || '' })} className="btn-secondary px-3.5 py-2 rounded-xl text-xs inline-flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-[#34d399]" /> Acknowledge
                      </button>
                      <button type="button" onClick={() => onResolveException({ exceptionId: exc.id, resolutionStatus: 'dismissed', resolutionNote: notes[exc.id] || '' })} className="btn-secondary px-3.5 py-2 rounded-xl text-xs text-[#8da5d6]">
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="p3-chip ok capitalize">{exc.resolution_status}</span>
                    {exc.resolution_note && <span className="text-xs text-[#8da5d6]">{exc.resolution_note}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
