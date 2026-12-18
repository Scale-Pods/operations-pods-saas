import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, ExternalLink, Layers, List, ShieldAlert } from 'lucide-react';
import type { AuditException, AuditRun } from '../types';
import { AuditStatusBadge, statusTone } from './AuditStatusBadge';

interface AuditExceptionsViewProps {
  exceptions: AuditException[];
  runs?: AuditRun[];
  onOpenRun: (runId: string) => void;
  onResolveException: (params: {
    exceptionId?: string;
    exceptionIds?: string[];
    resolutionStatus: 'acknowledged' | 'corrected' | 'dismissed';
    resolutionNote: string;
  }) => Promise<void>;
}

const SEV_RANK: Record<string, number> = { warning: 1, mismatch: 2, critical: 3 };

function accentClassFor(severity: string) {
  const tone = statusTone(severity);
  if (tone === 'crit') return 'border-l-[3px] border-l-[#ff5a6e]';
  if (tone === 'mis') return 'border-l-[3px] border-l-[#fb923c]';
  if (tone === 'miss') return 'border-l-[3px] border-l-[#c084fc]';
  if (tone === 'ok') return 'border-l-[3px] border-l-[#34d399]';
  return 'border-l-[3px] border-l-[#f5b83d]';
}

export const AuditExceptionsView: React.FC<AuditExceptionsViewProps> = ({
  exceptions,
  runs = [],
  onOpenRun,
  onResolveException
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('open');
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');
  const [expandedRuns, setExpandedRuns] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const runMap = useMemo(() => new Map(runs.map((r) => [r.id, r])), [runs]);

  const visible = useMemo(
    () =>
      exceptions.filter((e) => {
        if (filter === 'open') return e.resolution_status === 'open';
        if (filter === 'resolved') return e.resolution_status !== 'open';
        return true;
      }),
    [exceptions, filter]
  );

  const groupedByRun = useMemo(() => {
    const groups = new Map<
      string,
      {
        runId: string;
        run?: AuditRun;
        items: AuditException[];
        highestSeverity: string;
        latestAt: string;
      }
    >();

    for (const exc of visible) {
      const key = exc.audit_run_id || exc.id;
      const prev = groups.get(key);
      if (!prev) {
        groups.set(key, {
          runId: exc.audit_run_id,
          run: runMap.get(exc.audit_run_id),
          items: [exc],
          highestSeverity: exc.severity,
          latestAt: exc.created_at
        });
      } else {
        prev.items.push(exc);
        if ((SEV_RANK[exc.severity] || 0) > (SEV_RANK[prev.highestSeverity] || 0)) {
          prev.highestSeverity = exc.severity;
        }
        if (exc.created_at > prev.latestAt) prev.latestAt = exc.created_at;
      }
    }

    return [...groups.values()].sort((a, b) => (b.latestAt || '').localeCompare(a.latestAt || ''));
  }, [visible, runMap]);

  const toggleRun = (runId: string, defaultExpanded: boolean) => {
    setExpandedRuns((prev) => {
      const cur = prev[runId] ?? defaultExpanded;
      return { ...prev, [runId]: !cur };
    });
  };

  const renderExceptionItem = (exc: AuditException, showRunTag = false) => {
    const run = runMap.get(exc.audit_run_id);
    const affectedDocs = Array.isArray(exc.ai_suggested_action?.affected_doc_types)
      ? (exc.ai_suggested_action?.affected_doc_types as string[])
      : [];

    return (
      <div key={exc.id} className={`p3-card p-4 sm:p-5 space-y-3 ${accentClassFor(exc.severity)}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <AuditStatusBadge status={exc.severity} />
            {showRunTag && run && (
              <span className="p3-chip info font-mono text-[11px]">{run.reference_key}</span>
            )}
            <span className="text-xs font-mono text-[#5b76aa]">{exc.exception_type}</span>
            <h3 className="p3-font-display text-sm font-bold text-white">{exc.title}</h3>
          </div>
          {showRunTag && (
            <button
              type="button"
              onClick={() => onOpenRun(exc.audit_run_id)}
              className="btn-secondary px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5 self-start"
            >
              Inspect Audit <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>

        <p className="text-xs text-[#8da5d6] leading-relaxed">{exc.description}</p>

        {affectedDocs.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10.5px] uppercase tracking-wider text-[#5b76aa] font-semibold">Affected docs:</span>
            {affectedDocs.map((dt) => (
              <span key={dt} className="px-2 py-0.5 rounded-md text-[10.5px] bg-[rgba(77,124,255,0.12)] text-[#9dbbff] uppercase font-mono">
                {dt.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        )}

        {exc.resolution_status === 'open' ? (
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="text"
              value={notes[exc.id] || ''}
              onChange={(e) => setNotes((p) => ({ ...p, [exc.id]: e.target.value }))}
              placeholder="Resolution note..."
              className="liquid-glass-input flex-1 rounded-xl px-3 py-2 text-xs"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onResolveException({
                    exceptionId: exc.id,
                    resolutionStatus: 'acknowledged',
                    resolutionNote: notes[exc.id] || ''
                  })
                }
                className="btn-secondary px-3.5 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5 text-[#34d399]" /> Acknowledge
              </button>
              <button
                type="button"
                onClick={() =>
                  onResolveException({
                    exceptionId: exc.id,
                    resolutionStatus: 'dismissed',
                    resolutionNote: notes[exc.id] || ''
                  })
                }
                className="btn-secondary px-3.5 py-2 rounded-xl text-xs text-[#8da5d6]"
              >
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
  };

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
                Deduplicated per audit run — group or inspect duplicate keys, unknown parties, out-of-range rates, and scan flags.
              </p>
            </div>
          </div>
          <span className="text-xs text-[#5b76aa] tabular-nums">
            {viewMode === 'grouped'
              ? `${groupedByRun.length} audit(s) · ${visible.length} issue(s)`
              : `${visible.length} shown`}
          </span>
        </div>

        <div className="p3-tabbar flex items-center justify-between flex-wrap gap-2">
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

          <div className="flex items-center gap-1.5 pr-4">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`p3-tab-btn inline-flex items-center gap-1.5 ${viewMode === 'grouped' ? 'on' : ''}`}
            >
              <Layers className="w-3.5 h-3.5" /> Grouped by Audit
            </button>
            <button
              type="button"
              onClick={() => setViewMode('flat')}
              className={`p3-tab-btn inline-flex items-center gap-1.5 ${viewMode === 'flat' ? 'on' : ''}`}
            >
              <List className="w-3.5 h-3.5" /> All Items
            </button>
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="p3-card p-10 text-center text-xs text-[#8da5d6]">No exceptions in this view.</div>
      ) : viewMode === 'flat' ? (
        <div className="space-y-3">{visible.map((exc) => renderExceptionItem(exc, true))}</div>
      ) : (
        <div className="space-y-3">
          {groupedByRun.map((group, idx) => {
            const defaultExpanded = groupedByRun.length <= 2 || idx === 0;
            const isExpanded = expandedRuns[group.runId] ?? defaultExpanded;
            const openIds = group.items.filter((i) => i.resolution_status === 'open').map((i) => i.id);
            const groupNoteKey = `group:${group.runId}`;
            const refLabel = group.run?.reference_key || `Audit ${group.runId.slice(0, 8)}`;

            return (
              <div key={group.runId} className={`p3-card overflow-hidden ${accentClassFor(group.highestSeverity)}`}>
                <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleRun(group.runId, defaultExpanded)}
                    className="flex items-center gap-3 text-left min-w-0 flex-1"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-[#8da5d6] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#8da5d6] shrink-0" />
                    )}
                    <AuditStatusBadge status={group.highestSeverity} />
                    <span className="p3-font-display text-sm font-bold text-white">{refLabel}</span>
                    {group.run && (
                      <span className="px-2 py-0.5 rounded-md text-[10.5px] uppercase font-semibold bg-[rgba(77,124,255,0.12)] text-[#9dbbff]">
                        {group.run.audit_type}
                      </span>
                    )}
                    <span className="text-xs text-[#8da5d6] tabular-nums">
                      {group.items.length} {group.items.length === 1 ? 'exception' : 'exceptions'}
                    </span>
                    {group.run?.metadata?.extracted_reference_key && (
                      <span className="text-xs text-[#5b76aa] truncate hidden sm:inline">
                        · {group.run.metadata.extracted_reference_key}
                      </span>
                    )}
                  </button>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenRun(group.runId)}
                      className="btn-secondary px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5"
                    >
                      Inspect Audit <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-5 pb-5 space-y-3 border-t border-[var(--p3-line)] pt-4 bg-[rgba(5,10,24,0.35)]">
                    {openIds.length > 1 && (
                      <div className="flex flex-col sm:flex-row gap-2 pb-1">
                        <input
                          type="text"
                          value={notes[groupNoteKey] || ''}
                          onChange={(e) => setNotes((p) => ({ ...p, [groupNoteKey]: e.target.value }))}
                          placeholder={`Bulk note for all ${openIds.length} open exceptions in ${refLabel}...`}
                          className="liquid-glass-input flex-1 rounded-xl px-3 py-2 text-xs"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onResolveException({
                                exceptionIds: openIds,
                                resolutionStatus: 'acknowledged',
                                resolutionNote: notes[groupNoteKey] || ''
                              })
                            }
                            className="btn-secondary px-3.5 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5 text-[#34d399]" /> Acknowledge All ({openIds.length})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onResolveException({
                                exceptionIds: openIds,
                                resolutionStatus: 'dismissed',
                                resolutionNote: notes[groupNoteKey] || ''
                              })
                            }
                            className="btn-secondary px-3.5 py-2 rounded-xl text-xs text-[#8da5d6]"
                          >
                            Dismiss All
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2.5">{group.items.map((exc) => renderExceptionItem(exc, false))}</div>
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
