import React, { useMemo, useState } from 'react';
import { BarChart3, Search } from 'lucide-react';
import type { AuditAnalyticsResponse, AuditRun } from '../types';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge } from './AuditStatusBadge';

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
        (r.p4_traceability_key || '').toLowerCase().includes(q) ||
        (r.summary || '').toLowerCase().includes(q)
      );
    });
  }, [runs, search, flowFilter, statusFilter]);

  return (
    <div className="space-y-5">
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="liquid-glass rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <BarChart3 className="w-4 h-4 text-cyan-400" />
              <span>Audit Performance</span>
            </div>
            <div className="flex items-baseline gap-4">
              <div>
                <p className="text-2xl font-bold text-emerald-400 tabular-nums">{analytics.summary.success_rate_pct}%</p>
                <p className="text-[11px] text-slate-400">Clean match rate</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-rose-400 tabular-nums">{analytics.summary.error_rate_pct}%</p>
                <p className="text-[11px] text-slate-400">Issue / discrepancy rate</p>
              </div>
            </div>
          </div>

          <div className="liquid-glass rounded-xl p-4 space-y-2">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider">Supplier / Party Issue Breakdown</h3>
            {analytics.supplierIssues.length === 0 ? (
              <p className="text-xs text-slate-400">No party metrics yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto text-xs">
                {analytics.supplierIssues.map((s) => (
                  <div key={s.party} className="flex items-center justify-between gap-2">
                    <span className="text-slate-200 truncate">{s.party}</span>
                    <span className="text-slate-400 tabular-nums shrink-0">
                      {s.issue_audits}/{s.total_audits} issues ({s.critical_audits} crit)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="liquid-glass rounded-xl p-4 space-y-2">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider">Mismatch Frequency by Category</h3>
            {analytics.categoryBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400">No check category data yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto text-xs">
                {analytics.categoryBreakdown.map((c) => (
                  <div key={c.category} className="flex items-center justify-between gap-2">
                    <span className="capitalize text-slate-200">{c.category}</span>
                    <span className="text-slate-400 tabular-nums">{c.mismatches}/{c.total} mismatches</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="liquid-glass rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[var(--line)] flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by Reference, Batch/Lot Key, or Summary..." className="liquid-glass-input w-full rounded-lg pl-9 pr-3 py-2 text-xs" />
          </div>
          <div className="flex items-center gap-2">
            <select value={flowFilter} onChange={(e) => setFlowFilter(e.target.value as 'all' | 'purchase' | 'sales')} className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs">
              <option value="all">All flows</option>
              <option value="purchase">Purchase</option>
              <option value="sales">Sales</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs">
              <option value="all">All statuses</option>
              <option value="match">Match</option>
              <option value="partial_match">Partial Match</option>
              <option value="mismatch">Mismatch</option>
              <option value="critical">Critical</option>
              <option value="held_quota">Held (Quota)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--raised)] text-slate-400 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Reference</th>
                <th className="px-4 py-2.5">Flow</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Risk</th>
                <th className="px-4 py-2.5">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filtered.map((run) => (
                <tr key={run.id} onClick={() => onSelectRun(run.id)} className="hover:bg-[var(--raised)]/60 cursor-pointer">
                  <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">{new Date(run.created_at).toLocaleDateString()}</td>
                  <td className="px-4 py-2.5 text-white font-mono">{run.reference_key}</td>
                  <td className="px-4 py-2.5 uppercase text-slate-300">{run.audit_type}</td>
                  <td className="px-4 py-2.5"><AuditStatusBadge status={run.overall_status} /></td>
                  <td className="px-4 py-2.5"><RiskTierBadge tier={run.risk_tier} /></td>
                  <td className="px-4 py-2.5">
                    <ApprovalStatusBadge status={run.approval_status} currentLevel={run.current_approval_level} requiredLevels={run.required_approval_levels} />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">No matching audit records found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
