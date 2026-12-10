import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Gauge,
  Plus,
  ShieldAlert,
  Sparkles,
  XCircle
} from 'lucide-react';
import type { AuditDashboardMetrics, AuditQuotaSummary, AuditRun } from '../types';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge } from './AuditStatusBadge';

interface AuditDashboardViewProps {
  metrics: AuditDashboardMetrics;
  runs: AuditRun[];
  quota: AuditQuotaSummary;
  planTier: string;
  onSelectRun: (runId: string) => void;
  onNewAudit: () => void;
  onBatchApprove: (runIds: string[]) => Promise<void>;
}

export const AuditDashboardView: React.FC<AuditDashboardViewProps> = ({
  metrics,
  runs,
  quota,
  planTier,
  onSelectRun,
  onNewAudit,
  onBatchApprove
}) => {
  const [batchBusy, setBatchBusy] = useState(false);

  const batchEligibleIds = runs
    .filter((r) => r.approval_status !== 'approved' && r.approval_status !== 'rejected' && r.ai_recommendation?.batch_approvable)
    .map((r) => r.id);

  const handleBatch = async () => {
    if (batchEligibleIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchApprove(batchEligibleIds);
    } finally {
      setBatchBusy(false);
    }
  };

  const kpis = [
    { label: 'Total Audits', value: metrics.total_audits, icon: FileCheck2, tone: 'text-cyan-300' },
    { label: 'Passed (Match)', value: metrics.passed_audits, icon: CheckCircle2, tone: 'text-emerald-400' },
    { label: 'With Issues', value: metrics.issues_audits, icon: AlertTriangle, tone: 'text-amber-400' },
    { label: 'Critical Mismatches', value: metrics.critical_audits, icon: XCircle, tone: 'text-red-400' },
    { label: 'Open Exceptions', value: metrics.open_exceptions, icon: ShieldAlert, tone: 'text-rose-300' }
  ];

  return (
    <div className="space-y-5">
      <div className="liquid-glass rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-indigo-500/15 text-cyan-300 border border-indigo-500/30">
            <Gauge className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-white">Document Page Metering</h2>
              <span className="text-[11px] uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--raised)] text-slate-300 border border-[var(--line)]">
                {planTier} plan
              </span>
              {quota.alert_80_pct && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-medium">
                  80%+ monthly pool used
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {quota.pool_limit === 0
                ? 'P3 requires Growth (500 pages/mo) or Enterprise (5,000 pages/mo). Switch plan in the sidebar to test.'
                : `${quota.pool_used.toLocaleString()} / ${quota.pool_limit.toLocaleString()} pages used in ${quota.billing_period} · ${quota.remaining.toLocaleString()} remaining (manual entry uses 0 pages).`}
            </p>
            {quota.pool_limit > 0 && (
              <div className="mt-2 w-full max-w-md h-1.5 rounded-full bg-[var(--raised)] overflow-hidden">
                <div
                  className={`h-full transition-all ${quota.usage_pct >= 80 ? 'bg-amber-400' : 'bg-indigo-500'}`}
                  style={{ width: `${Math.min(100, quota.usage_pct)}%` }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {batchEligibleIds.length > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={handleBatch}
              className="btn-secondary px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              {batchBusy ? 'Approving…' : `Batch approve ${batchEligibleIds.length} clean`}
            </button>
          )}
          <button
            type="button"
            onClick={onNewAudit}
            className="glass-btn-primary px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            New Audit
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {kpis.map(({ label, value, icon: Icon, tone }) => (
          <div key={label} className="liquid-glass rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{label}</span>
              <Icon className={`w-4 h-4 ${tone}`} />
            </div>
            <p className="mt-2 text-2xl font-bold text-white tabular-nums">{value.toLocaleString()}</p>
          </div>
        ))}
      </div>

      <div className="liquid-glass rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Recent Audit Runs</h3>
            <p className="text-xs text-slate-400">Click any run to inspect Intelligence View, Raw Data side-by-side matrix, or approve.</p>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">{runs.length} shown</span>
        </div>

        {runs.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm text-slate-300 font-medium">No audit runs recorded yet for this organization.</p>
            <p className="text-xs text-slate-400">
              Start a Purchase or Sales Audit manually, upload documents, or send documents from n8n to{' '}
              <code className="px-1.5 py-0.5 rounded bg-[var(--raised)] text-cyan-300">/api/audit/ingest</code>.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--raised)] text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">Flow</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Score</th>
                  <th className="px-4 py-2.5">Risk</th>
                  <th className="px-4 py-2.5">Approval</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {runs.map((run) => (
                  <tr
                    key={run.id}
                    onClick={() => onSelectRun(run.id)}
                    className="hover:bg-[var(--raised)]/60 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-medium text-white whitespace-nowrap">
                      <div>{run.reference_key}</div>
                      {run.p4_traceability_key && (
                        <div className="text-[11px] text-slate-400 font-mono">Key: {run.p4_traceability_key}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 uppercase text-slate-300">{run.audit_type}</td>
                    <td className="px-4 py-3"><AuditStatusBadge status={run.overall_status} /></td>
                    <td className="px-4 py-3 tabular-nums text-slate-200 font-semibold">{Number(run.audit_score).toFixed(0)}%</td>
                    <td className="px-4 py-3"><RiskTierBadge tier={run.risk_tier} /></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <ApprovalStatusBadge
                          status={run.approval_status}
                          currentLevel={run.current_approval_level}
                          requiredLevels={run.required_approval_levels}
                        />
                        {run.p4_handoff_ready && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                            P4 Ready
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300 max-w-xs truncate">{run.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
