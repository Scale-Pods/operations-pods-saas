import React, { useMemo, useState } from 'react';
import { ChevronRight, Download, PackageCheck, Receipt, Search } from 'lucide-react';
import type { AuditRun } from '../types';
import { exportRunsCsv, exportRunsJson } from '../lib/auditExport';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge, statusTone } from './AuditStatusBadge';

interface AuditHistoryAnalyticsViewProps {
  runs: AuditRun[];
  onSelectRun: (runId: string) => void;
}

export const AuditHistoryAnalyticsView: React.FC<AuditHistoryAnalyticsViewProps> = ({
  runs,
  onSelectRun
}) => {
  const [search, setSearch] = useState('');
  const [flowFilter, setFlowFilter] = useState<'all' | 'purchase' | 'sales'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runs.filter((r) => {
      if (flowFilter !== 'all' && r.audit_type !== flowFilter) return false;
      if (statusFilter !== 'all' && r.overall_status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.reference_key.toLowerCase().includes(q) ||
        (r.metadata?.extracted_reference_key || '').toLowerCase().includes(q) ||
        (r.p4_traceability_key || '').toLowerCase().includes(q) ||
        (r.summary || '').toLowerCase().includes(q)
      );
    });
  }, [runs, search, flowFilter, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="p3-card pt-4 pb-2 overflow-hidden">
        <div className="px-6 pb-3.5 border-b border-[var(--p3-line)] flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#5b76aa] absolute left-3 top-1/2 -translate-y-1/2" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by Reference, Batch/Lot Key, or Summary..." className="liquid-glass-input w-full rounded-xl pl-9 pr-3 py-2 text-xs" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select value={flowFilter} onChange={(e) => setFlowFilter(e.target.value as 'all' | 'purchase' | 'sales')} className="liquid-glass-input rounded-xl px-2.5 py-2 text-xs">
              <option value="all">All flows</option>
              <option value="purchase">Purchase</option>
              <option value="sales">Sales</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="liquid-glass-input rounded-xl px-2.5 py-2 text-xs">
              <option value="all">All statuses</option>
              <option value="match">Match</option>
              <option value="partial_match">Partial Match</option>
              <option value="mismatch">Mismatch</option>
              <option value="critical">Critical</option>
              <option value="held_quota">Held (Quota)</option>
            </select>
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => exportRunsCsv(filtered)}
              className="btn-secondary px-3 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => exportRunsJson(filtered)}
              className="btn-secondary px-3 py-2 rounded-xl text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> JSON
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="p3-table min-w-[880px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Flow</th>
                <th>Status</th>
                <th>Score</th>
                <th>Risk</th>
                <th>Decision</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((run) => {
                const score = Math.max(0, Math.min(100, Number(run.audit_score || 0)));
                const accent = statusTone(run.overall_status);
                const isSales = run.audit_type === 'sales';
                return (
                  <tr key={run.id} data-accent={accent} onClick={() => onSelectRun(run.id)} className="cursor-pointer">
                    <td className="text-xs text-[#8da5d6] whitespace-nowrap">{new Date(run.created_at).toLocaleDateString()}</td>
                    <td>
                      <div className="p3-font-display text-[13px] font-bold text-white flex items-center gap-1.5 flex-wrap">
                        <span>{run.reference_key}</span>
                        {run.metadata?.is_duplicate_extracted_key && (
                          <span className="p3-chip crit text-[10px]">Duplicate Doc</span>
                        )}
                      </div>
                      {(run.metadata?.extracted_reference_key || run.p4_traceability_key) && (
                        <div className="text-[11px] text-[#5b76aa] font-mono">
                          {run.metadata?.extracted_reference_key ? `Doc · ${run.metadata.extracted_reference_key}` : ''}
                          {run.metadata?.extracted_reference_key && run.p4_traceability_key ? ' · ' : ''}
                          {run.p4_traceability_key ? `Key · ${run.p4_traceability_key}` : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${isSales ? 'text-[#34d399]' : 'text-[#8db4ff]'}`}>
                        {isSales ? <Receipt className="w-3.5 h-3.5" /> : <PackageCheck className="w-3.5 h-3.5" />}
                        {run.audit_type}
                      </div>
                    </td>
                    <td><AuditStatusBadge status={run.overall_status} /></td>
                    <td>
                      <div className="flex items-center gap-2 p3-font-display text-xs font-bold text-white tabular-nums">
                        <span>{score.toFixed(0)}%</span>
                        <div className="w-10 h-1.5 rounded-full bg-[var(--p3-track)] overflow-hidden">
                          <div className="h-full rounded-full bg-gradient-to-r from-[#2f5fe8] to-[#60a5fa]" style={{ width: `${score}%` }} />
                        </div>
                      </div>
                    </td>
                    <td><RiskTierBadge tier={run.risk_tier} /></td>
                    <td>
                      <ApprovalStatusBadge status={run.approval_status} currentLevel={run.current_approval_level} requiredLevels={run.required_approval_levels} />
                    </td>
                    <td>
                      <span className="p3-go-btn">
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-xs text-[#8da5d6]">No matching audit records found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
