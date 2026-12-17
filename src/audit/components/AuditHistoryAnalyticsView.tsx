import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronRight, Download, PackageCheck, Receipt, Search } from 'lucide-react';
import type { AuditAnalyticsResponse, AuditRun } from '../types';
import { exportRunsCsv, exportRunsJson } from '../lib/auditExport';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge, statusTone } from './AuditStatusBadge';
import { RadialProgress } from './AuditVisuals';

interface AuditHistoryAnalyticsViewProps {
  runs: AuditRun[];
  analytics: AuditAnalyticsResponse | null;
  onSelectRun: (runId: string) => void;
}

export const AuditHistoryAnalyticsView: React.FC<AuditHistoryAnalyticsViewProps> = ({
  runs,
  analytics,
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
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Radial Performance Rings */}
          <div className="liquid-glass rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <BarChart3 className="w-4 h-4 text-cyan-400" />
              <span className="font-semibold text-white">Audit Success vs Error Rate</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <RadialProgress
                percent={analytics.summary.success_rate_pct}
                size={84}
                strokeWidth={8}
                tone="emerald"
                label="Match Rate"
                sublabel={`${analytics.summary.passed_audits} passed`}
              />
              <RadialProgress
                percent={analytics.summary.error_rate_pct}
                size={84}
                strokeWidth={8}
                tone="rose"
                label="Issue Rate"
                sublabel={`${analytics.summary.total_audits - analytics.summary.passed_audits} flagged`}
              />
            </div>
          </div>

          {/* Supplier / Party Issue Bars */}
          <div className="liquid-glass rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider">Party Issue Rate</h3>
            {analytics.supplierIssues.length === 0 ? (
              <p className="text-xs text-slate-400">No party metrics yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-40 overflow-y-auto text-xs">
                {analytics.supplierIssues.map((s) => {
                  const pct = s.total_audits > 0 ? Math.round((s.issue_audits / s.total_audits) * 100) : 0;
                  return (
                    <div key={s.party} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-200 truncate">{s.party}</span>
                        <span className="text-slate-400 tabular-nums shrink-0">
                          {s.issue_audits}/{s.total_audits} ({s.critical_audits} crit)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--raised)] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${s.critical_audits > 0 ? 'bg-red-500' : pct > 0 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Category Mismatch Bar Chart */}
          <div className="liquid-glass rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider">Mismatch Frequency by Category</h3>
            {analytics.categoryBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400">No check category data yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-40 overflow-y-auto text-xs">
                {analytics.categoryBreakdown.map((c) => {
                  const pct = c.total > 0 ? Math.round((c.mismatches / c.total) * 100) : 0;
                  return (
                    <div key={c.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="capitalize text-slate-200">{c.category}</span>
                        <span className="text-slate-400 tabular-nums">{c.mismatches}/{c.total} ({pct}%)</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--raised)] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${pct >= 50 ? 'bg-rose-500' : pct > 0 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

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
                        <div className="w-10 h-1 rounded-full bg-[rgba(120,165,255,0.16)] overflow-hidden">
                          <div className="h-full rounded-full bg-gradient-to-r from-[#2f5fe8] to-[#8db4ff]" style={{ width: `${score}%` }} />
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
