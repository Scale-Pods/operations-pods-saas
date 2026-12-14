import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileCheck2,
  PackageCheck,
  Receipt,
  ShieldAlert,
  Sparkles,
  XCircle
} from 'lucide-react';
import type { AuditDashboardMetrics, AuditQuotaSummary, AuditRun } from '../types';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge } from './AuditStatusBadge';
import { MiniColumnChart, RadialProgress, SegmentedStatusBar } from './AuditVisuals';

interface AuditDashboardViewProps {
  metrics: AuditDashboardMetrics;
  runs: AuditRun[];
  quota: AuditQuotaSummary;
  planTier: string;
  onSelectRun: (runId: string) => void;
  onStartPurchase: () => void;
  onStartSales: () => void;
  onBatchApprove: (runIds: string[]) => Promise<void>;
}

export const AuditDashboardView: React.FC<AuditDashboardViewProps> = ({
  metrics,
  runs,
  quota,
  planTier,
  onSelectRun,
  onStartPurchase,
  onStartSales,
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

  const passRate = metrics.total_audits > 0 ? (metrics.passed_audits / metrics.total_audits) * 100 : 0;
  const avgScore =
    runs.length > 0 ? runs.reduce((acc, r) => acc + Number(r.audit_score || 0), 0) / runs.length : 0;

  const partialCount = runs.filter((r) => r.overall_status === 'partial_match').length;
  const mismatchCount = runs.filter((r) => r.overall_status === 'mismatch').length;

  const kpis = [
    { label: 'Total Audits', value: metrics.total_audits, icon: FileCheck2, tone: 'text-cyan-300', border: 'border-cyan-500/20' },
    { label: 'Passed (Match)', value: metrics.passed_audits, icon: CheckCircle2, tone: 'text-emerald-400', border: 'border-emerald-500/20' },
    { label: 'With Issues', value: metrics.issues_audits, icon: AlertTriangle, tone: 'text-amber-400', border: 'border-amber-500/20' },
    { label: 'Critical', value: metrics.critical_audits, icon: XCircle, tone: 'text-red-400', border: 'border-red-500/25' },
    { label: 'Open Exceptions', value: metrics.open_exceptions, icon: ShieldAlert, tone: 'text-rose-300', border: 'border-rose-500/20' }
  ];

  const recentChartItems = runs
    .slice(0, 10)
    .reverse()
    .map((r) => ({
      id: r.id,
      label: r.reference_key.slice(-6),
      value: Number(r.audit_score || 0),
      sublabel: r.audit_type.toUpperCase(),
      status: r.overall_status
    }));

  return (
    <div className="space-y-5">
      {/* Top Visual Gauges + Quick Launch */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 liquid-glass rounded-2xl p-5 border border-indigo-500/20 bg-gradient-to-br from-indigo-500/10 via-[var(--surface)] to-cyan-500/5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-white">Audit Health & Metering</h2>
              <p className="text-xs text-slate-400">Live pass rate, average audit score, and monthly document page capacity.</p>
            </div>
            <span className="text-[11px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[var(--raised)] text-cyan-300 border border-[var(--line-strong)] font-semibold">
              {planTier}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <RadialProgress
              percent={passRate}
              tone={passRate >= 75 ? 'emerald' : passRate >= 45 ? 'amber' : 'rose'}
              label="Clean Match Rate"
              sublabel={`${metrics.passed_audits} of ${metrics.total_audits} audits`}
            />
            <RadialProgress
              percent={avgScore}
              tone={avgScore >= 85 ? 'cyan' : avgScore >= 60 ? 'amber' : 'rose'}
              label="Avg Audit Score"
              sublabel={runs.length > 0 ? `Across ${runs.length} run(s)` : 'No runs yet'}
            />
            <RadialProgress
              percent={quota.usage_pct}
              tone={quota.usage_pct >= 80 ? 'amber' : 'indigo'}
              valueText={`${quota.pool_used}`}
              label="Pages Consumed"
              sublabel={
                quota.pool_limit > 0
                  ? `of ${quota.pool_limit.toLocaleString()} (${quota.remaining.toLocaleString()} left)`
                  : 'Upgrade to enable OCR'
              }
            />
          </div>
        </div>

        {/* Quick Launch Purchase & Sales */}
        <div className="liquid-glass rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white">Start Verification</h2>
            <p className="text-xs text-slate-400 mt-0.5">Choose an audit workflow or batch-approve clean runs.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2.5">
            <button
              type="button"
              onClick={onStartPurchase}
              className="p-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/15 transition-colors flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5">
                <PackageCheck className="w-4 h-4 text-cyan-300" />
                <div>
                  <p className="text-xs font-semibold text-white">Purchase Audit</p>
                  <p className="text-[11px] text-slate-400">Inbound bills, PO, GRN</p>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-cyan-300" />
            </button>
            <button
              type="button"
              onClick={onStartSales}
              className="p-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/15 transition-colors flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5">
                <Receipt className="w-4 h-4 text-indigo-300" />
                <div>
                  <p className="text-xs font-semibold text-white">Sales Audit</p>
                  <p className="text-[11px] text-slate-400">SO, WO, Sales Invoice</p>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-indigo-300" />
            </button>
          </div>
          {batchEligibleIds.length > 0 && (
            <button
              type="button"
              disabled={batchBusy}
              onClick={handleBatch}
              className="btn-secondary w-full py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              {batchBusy ? 'Approving…' : `Batch approve ${batchEligibleIds.length} clean`}
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {kpis.map(({ label, value, icon: Icon, tone, border }) => (
          <div key={label} className={`liquid-glass-card rounded-xl p-4 border ${border}`}>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{label}</span>
              <Icon className={`w-4 h-4 ${tone}`} />
            </div>
            <p className="mt-2 text-2xl font-bold text-white tabular-nums">{value.toLocaleString()}</p>
          </div>
        ))}
      </div>

      {/* Charts Row: Status Breakdown + Recent Audit Score Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="liquid-glass rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Audit Outcome Distribution</h3>
            <p className="text-xs text-slate-400">Proportional split across verification results.</p>
          </div>
          <SegmentedStatusBar
            segments={[
              { key: 'match', label: 'Match', count: metrics.passed_audits, colorClass: 'bg-emerald-500', dotClass: 'bg-emerald-400' },
              { key: 'partial', label: 'Partial Match', count: partialCount, colorClass: 'bg-amber-400', dotClass: 'bg-amber-400' },
              { key: 'mismatch', label: 'Mismatch', count: mismatchCount, colorClass: 'bg-rose-500', dotClass: 'bg-rose-400' },
              { key: 'critical', label: 'Critical', count: metrics.critical_audits, colorClass: 'bg-red-600', dotClass: 'bg-red-500' },
              { key: 'held', label: 'Held (Quota)', count: metrics.held_quota_audits, colorClass: 'bg-purple-500', dotClass: 'bg-purple-400' }
            ]}
          />
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--line)] text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span>Purchase Runs</span>
              <strong className="text-white tabular-nums">{runs.filter((r) => r.audit_type === 'purchase').length}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Sales Runs</span>
              <strong className="text-white tabular-nums">{runs.filter((r) => r.audit_type === 'sales').length}</strong>
            </div>
          </div>
        </div>

        <div className="liquid-glass rounded-xl p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">Recent Audit Score Trend</h3>
              <p className="text-xs text-slate-400">Click a bar to open that audit's Intelligence View.</p>
            </div>
            <span className="text-[11px] text-slate-400">Last {recentChartItems.length}</span>
          </div>
          <MiniColumnChart items={recentChartItems} onSelect={onSelectRun} />
        </div>
      </div>

      {/* Recent Runs Table */}
      <div className="liquid-glass rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Recent Audit Runs</h3>
            <p className="text-xs text-slate-400">Click any row to inspect Intelligence View, Raw Data side-by-side matrix, or approve.</p>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">{runs.length} shown</span>
        </div>

        {runs.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm text-slate-300 font-medium">No audit runs recorded yet for this organization.</p>
            <p className="text-xs text-slate-400">
              Start a <strong>Purchase Audit</strong> or <strong>Sales Audit</strong> from the sidebar to upload documents and run verification.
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
                {runs.map((run) => {
                  const score = Number(run.audit_score || 0);
                  return (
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
                      <td className="px-4 py-3 uppercase text-slate-300 font-semibold">{run.audit_type}</td>
                      <td className="px-4 py-3"><AuditStatusBadge status={run.overall_status} /></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-14 h-1.5 rounded-full bg-[var(--raised)] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${score >= 85 ? 'bg-emerald-400' : score >= 55 ? 'bg-amber-400' : 'bg-rose-500'}`}
                              style={{ width: `${Math.min(100, score)}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-slate-200 font-semibold">{score.toFixed(0)}%</span>
                        </div>
                      </td>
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
