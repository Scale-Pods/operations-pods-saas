import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileCheck2,
  Layers,
  PackageCheck,
  Receipt,
  Search,
  ShieldAlert,
  Sparkles,
  XCircle
} from 'lucide-react';
import type { AuditDashboardMetrics, AuditQuotaSummary, AuditRun } from '../types';
import { exportRunsCsv, exportRunsJson } from '../lib/auditExport';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge, statusTone } from './AuditStatusBadge';
import { AuditPerformanceChart, ControlHealthRing } from './AuditVisuals';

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

function rowAccent(status: string) {
  return statusTone(status);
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
  const [flowTab, setFlowTab] = useState<'all' | 'purchase' | 'sales'>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'score_desc' | 'score_asc' | 'ref_asc'>('newest');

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

  const filteredRuns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = runs.filter((r) => {
      if (flowTab !== 'all' && r.audit_type !== flowTab) return false;
      if (statusFilter !== 'all' && r.overall_status !== statusFilter) return false;
      if (riskFilter !== 'all' && r.risk_tier !== riskFilter) return false;
      if (q) {
        const hay = `${r.reference_key || ''} ${r.metadata?.extracted_reference_key || ''} ${r.p4_traceability_key || ''} ${r.summary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return Date.parse(a.created_at) - Date.parse(b.created_at);
      if (sortBy === 'score_desc') return Number(b.audit_score || 0) - Number(a.audit_score || 0);
      if (sortBy === 'score_asc') return Number(a.audit_score || 0) - Number(b.audit_score || 0);
      if (sortBy === 'ref_asc') return String(a.reference_key || '').localeCompare(String(b.reference_key || ''));
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });
  }, [runs, flowTab, search, statusFilter, riskFilter, sortBy]);

  const passRate = metrics.total_audits > 0 ? (metrics.passed_audits / metrics.total_audits) * 100 : 0;
  const avgScore = runs.length > 0 ? runs.reduce((acc, r) => acc + Number(r.audit_score || 0), 0) / runs.length : 100;
  const controlHealth = runs.length === 0 ? 100 : Math.round(avgScore * 0.7 + passRate * 0.3);
  const capacityLeftPct = quota.pool_limit > 0 ? Math.max(0, Math.min(100, Math.round((quota.remaining / quota.pool_limit) * 100))) : 0;

  const purchaseRuns = runs.filter((r) => r.audit_type === 'purchase');
  const purchaseCleanPct = purchaseRuns.length > 0
    ? Math.round((purchaseRuns.filter((r) => r.overall_status === 'match').length / purchaseRuns.length) * 100)
    : 100;

  const salesRuns = runs.filter((r) => r.audit_type === 'sales');
  const salesCleanPct = salesRuns.length > 0
    ? Math.round((salesRuns.filter((r) => r.overall_status === 'match').length / salesRuns.length) * 100)
    : 100;

  const kpis = [
    {
      label: 'Total audits',
      value: metrics.total_audits,
      sub: `${purchaseRuns.length} Purchase · ${salesRuns.length} Sales`,
      icon: FileCheck2,
      accent: 'var(--p3-b2)'
    },
    {
      label: 'Passed cleanly',
      value: metrics.passed_audits,
      sub: `${passRate.toFixed(1)}% match rate`,
      icon: CheckCircle2,
      accent: 'var(--p3-grn)'
    },
    {
      label: 'Needs review',
      value: metrics.issues_audits,
      sub: `${metrics.pending_approvals} awaiting sign-off`,
      icon: AlertTriangle,
      accent: 'var(--p3-amb)'
    },
    {
      label: 'Critical mismatch',
      value: metrics.critical_audits,
      sub: metrics.critical_audits > 0 ? 'Action required' : 'All clear',
      icon: XCircle,
      accent: 'var(--p3-red)'
    },
    {
      label: 'Open exceptions',
      value: metrics.open_exceptions,
      sub: metrics.open_exceptions > 0 ? 'Resolve in queue' : 'Zero open flags',
      icon: ShieldAlert,
      accent: 'var(--p3-red)'
    }
  ];

  return (
    <div className="space-y-5">
      {/* Document Page Metering Bar */}
      <section className="p3-card px-6 py-5 md:px-7 md:py-6 flex flex-col md:flex-row md:items-center gap-5">
        <div className="w-14 h-14 rounded-2xl grid place-items-center shrink-0 text-[#8db4ff] bg-[rgba(77,124,255,0.12)] shadow-[0_0_0_1px_var(--p3-line2)_inset,0_10px_22px_-12px_var(--p3-b)]">
          <Layers className="w-6 h-6" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="p3-font-display text-base font-bold text-white">Document page metering</h2>
            <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold tracking-wider uppercase text-[#8db4ff] bg-[rgba(77,124,255,0.15)] border border-[var(--p3-line2)]">
              {planTier} plan
            </span>
          </div>
          <p className="text-xs text-[#8da5d6] mt-1.5">
            <strong className="text-white">{quota.remaining.toLocaleString()}</strong> of{' '}
            {quota.pool_limit.toLocaleString()} monthly pages available · {quota.pool_used.toLocaleString()} used this cycle
            {(quota.topup_remaining || 0) > 0 && (
              <span className="text-cyan-300">
                {' '}· +{Number(quota.topup_remaining).toLocaleString()} top-up active
                {quota.next_topup_expiry ? ` (exp ${quota.next_topup_expiry.slice(0, 10)})` : ''}
              </span>
            )}
            {quota.topup_ceiling_pages !== null && quota.topup_ceiling_pages !== undefined && (
              <span className="text-[#5b76aa]"> · Cap: {quota.topup_ceiling_pages.toLocaleString()}</span>
            )}
          </p>
          <div className="h-2.5 rounded-full bg-[var(--p3-track)] overflow-hidden mt-3">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2f5fe8] to-[#8db4ff] shadow-[0_0_12px_var(--p3-glow)] transition-all duration-700"
              style={{ width: `${Math.min(100, Math.max(quota.usage_pct > 0 ? 3 : 0, quota.usage_pct))}%` }}
            />
          </div>
        </div>

        <div className="md:pl-8 md:border-l md:border-[var(--p3-line)] shrink-0">
          <div className="p3-cap-num text-4xl leading-none tabular-nums">{capacityLeftPct}%</div>
          <p className="text-xs text-[#8da5d6] mt-1">capacity left</p>
        </div>
      </section>

      {/* 5 KPI Cards */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        {kpis.map(({ label, value, sub, icon: Icon, accent }) => (
          <div
            key={label}
            className="p3-card p3-kpi"
            style={{ '--kpi-accent': accent } as React.CSSProperties}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#8da5d6]">
              <span>{label}</span>
              <span className="p3-kpi-icon">
                <Icon className="w-[18px] h-[18px]" />
              </span>
            </div>
            <strong className="block p3-font-display text-[36px] leading-none font-extrabold text-white mt-4 mb-5 tabular-nums">
              {value.toLocaleString()}
            </strong>
            <small className="text-[11.5px] font-semibold" style={{ color: accent }}>
              {sub}
            </small>
          </div>
        ))}
      </section>

      {/* Charts & Control Health Row */}
      <section className="grid grid-cols-1 xl:grid-cols-[1fr_420px] gap-4">
        <div className="p3-card p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div>
              <h3 className="p3-font-display text-base font-bold text-white">Audit performance</h3>
              <p className="text-xs text-[#5b76aa] mt-0.5">Verification score &amp; issue curve across recent audit runs</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#8da5d6]">
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full" style={{ background: 'var(--p3-chart-line)' }} /> Score %
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full" style={{ background: 'var(--p3-chart-risk)' }} /> Risk / Exception %
              </span>
            </div>
          </div>

          <AuditPerformanceChart runs={runs} onSelectRun={onSelectRun} />
        </div>

        <div className="p3-card p-6 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="p3-font-display text-base font-bold text-white">Control health</h3>
              <p className="text-xs text-[#5b76aa] mt-0.5">Live verification readiness</p>
            </div>
            {batchEligibleIds.length > 0 && (
              <button
                type="button"
                disabled={batchBusy}
                onClick={handleBatch}
                className="btn-secondary px-2.5 py-1 rounded-lg text-[11px] inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3 text-[#34d399]" />
                {batchBusy ? 'Approving…' : `Batch approve ${batchEligibleIds.length}`}
              </button>
            )}
          </div>

          <div className="flex items-center gap-5">
            <ControlHealthRing score={controlHealth} />
            <div className="min-w-0">
              <span className={`p3-chip ${controlHealth >= 80 ? 'ok' : controlHealth >= 55 ? 'rev' : 'crit'}`}>
                {controlHealth >= 80 ? 'Strong' : controlHealth >= 55 ? 'Moderate' : 'Attention'}
              </span>
              <p className="text-xs text-[#8da5d6] mt-2 leading-relaxed">
                {runs.length === 0
                  ? 'Ready for inbound and outbound audit runs.'
                  : controlHealth >= 80
                    ? 'Controls are performing strongly across active flows.'
                    : 'Open exceptions or mismatches are impacting overall health.'}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center gap-3 py-3 border-t border-[var(--p3-line)]">
              <span className="w-9 h-9 rounded-full grid place-items-center bg-[rgba(52,211,153,0.14)] text-[#34d399] shadow-[0_0_0_1px_rgba(52,211,153,0.3)_inset]">
                <Check className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white">Sales verification</p>
                <p className="text-[11px] text-[#5b76aa]">{salesRuns.length} run(s) audited</p>
              </div>
              <strong className="p3-font-display text-xs font-bold text-white tabular-nums">{salesCleanPct}%</strong>
            </div>

            <div className="flex items-center gap-3 py-3 border-t border-[var(--p3-line)]">
              <span className="w-9 h-9 rounded-full grid place-items-center bg-[rgba(77,124,255,0.14)] text-[#8db4ff] shadow-[0_0_0_1px_var(--p3-line2)_inset]">
                <Clock className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white">Purchase review</p>
                <p className="text-[11px] text-[#5b76aa]">{purchaseRuns.length} run(s) audited</p>
              </div>
              <strong className="p3-font-display text-xs font-bold text-white tabular-nums">{purchaseCleanPct}%</strong>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--p3-line)]">
              <button type="button" onClick={onStartPurchase} className="btn-secondary py-2 rounded-xl text-xs inline-flex items-center justify-center gap-1.5">
                <PackageCheck className="w-3.5 h-3.5 text-[#8db4ff]" /> Purchase Audit
              </button>
              <button type="button" onClick={onStartSales} className="btn-secondary py-2 rounded-xl text-xs inline-flex items-center justify-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-[#34d399]" /> Sales Audit
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Tabbed Recent Audit Runs Table */}
      <section className="p3-card pt-6 pb-2 overflow-hidden">
        <div className="px-6 pb-3.5 flex items-center justify-between gap-3">
          <div>
            <h3 className="p3-font-display text-base font-bold text-white">Recent audit runs</h3>
            <p className="text-xs text-[#5b76aa] mt-0.5">Inspect intelligence view, raw data matrix, or approval workflow.</p>
          </div>
          <span className="text-xs text-[#5b76aa] tabular-nums">{filteredRuns.length} shown</span>
        </div>

        <div className="p3-tabbar">
          <div className="flex items-center gap-2">
            {([
              { key: 'all', label: 'All flows' },
              { key: 'purchase', label: 'Purchase' },
              { key: 'sales', label: 'Sales' }
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFlowTab(tab.key)}
                className={`p3-tab-btn ${flowTab === tab.key ? 'on' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 py-2.5">
            <button
              type="button"
              disabled={filteredRuns.length === 0}
              onClick={() => exportRunsCsv(filteredRuns)}
              className="btn-secondary px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              disabled={filteredRuns.length === 0}
              onClick={() => exportRunsJson(filteredRuns)}
              className="btn-secondary px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> JSON
            </button>
          </div>
        </div>

        <div className="px-6 py-3.5 border-b border-[var(--p3-line)] flex flex-col lg:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#5b76aa] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Reference, Batch/Lot Key, or Summary..."
              className="liquid-glass-input w-full rounded-xl pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="liquid-glass-input rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="match">Match</option>
              <option value="partial_match">Partial Match</option>
              <option value="mismatch">Mismatch</option>
              <option value="critical">Critical</option>
              <option value="held_quota">Held (Quota)</option>
            </select>
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              aria-label="Filter by risk"
              className="liquid-glass-input rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="all">All risks</option>
              <option value="low">Low Risk</option>
              <option value="medium">Medium Risk</option>
              <option value="high">High Risk</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'score_desc' | 'score_asc' | 'ref_asc')}
              aria-label="Sort runs"
              className="liquid-glass-input rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="score_desc">Sort: Score High → Low</option>
              <option value="score_asc">Sort: Score Low → High</option>
              <option value="ref_asc">Sort: Reference A → Z</option>
            </select>
            {(search || statusFilter !== 'all' || riskFilter !== 'all' || flowTab !== 'all' || sortBy !== 'newest') && (
              <button
                type="button"
                onClick={() => {
                  setFlowTab('all');
                  setSearch('');
                  setStatusFilter('all');
                  setRiskFilter('all');
                  setSortBy('newest');
                }}
                className="btn-secondary px-2.5 py-2 rounded-xl text-xs"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {filteredRuns.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-white font-semibold">No audit runs match this view.</p>
            <p className="text-xs text-[#8da5d6]">
              Start a <strong>Purchase Audit</strong> or <strong>Sales Audit</strong> from the sidebar to upload documents and run verification.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="p3-table min-w-[960px]">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Flow</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Risk</th>
                  <th>Approval</th>
                  <th>Summary</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredRuns.map((run) => {
                  const score = Math.max(0, Math.min(100, Number(run.audit_score || 0)));
                  const isSales = run.audit_type === 'sales';
                  return (
                    <tr
                      key={run.id}
                      data-accent={rowAccent(run.overall_status)}
                      onClick={() => onSelectRun(run.id)}
                      className="cursor-pointer"
                    >
                      <td>
                        <div className="p3-font-display text-[13.5px] font-bold text-white flex items-center gap-2 flex-wrap">
                          <span>{run.reference_key}</span>
                          {run.metadata?.is_duplicate_extracted_key && (
                            <span className="p3-chip crit text-[10px]">Duplicate Doc</span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#5b76aa] mt-0.5 font-mono">
                          {run.metadata?.extracted_reference_key ? `Doc · ${run.metadata.extracted_reference_key}` : `${run.source_mode.toUpperCase()} ingest`}
                          {run.p4_traceability_key ? ` · Key · ${run.p4_traceability_key}` : ''}
                        </div>
                      </td>
                      <td>
                        <div className={`inline-flex items-center gap-2 text-xs font-bold tracking-wider uppercase ${isSales ? 'text-[#34d399]' : 'text-[#8db4ff]'}`}>
                          {isSales ? <Receipt className="w-4 h-4" /> : <PackageCheck className="w-4 h-4" />}
                          {run.audit_type}
                        </div>
                      </td>
                      <td>
                        <AuditStatusBadge status={run.overall_status} />
                      </td>
                      <td>
                        <div className="flex items-center gap-2.5 p3-font-display text-xs font-bold text-white tabular-nums">
                          <span>{score.toFixed(0)}%</span>
                          <div className="w-12 h-1.5 rounded-full bg-[var(--p3-track)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#2f5fe8] to-[#60a5fa]"
                              style={{ width: `${score}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td>
                        <RiskTierBadge tier={run.risk_tier} />
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          <ApprovalStatusBadge
                            status={run.approval_status}
                            currentLevel={run.current_approval_level}
                            requiredLevels={run.required_approval_levels}
                            rejectionCount={Number(run.metadata?.rejection_count || 0)}
                          />
                          {Number(run.metadata?.rejection_count || 0) > 0 && run.approval_status !== 'rejected' && (
                            <span className="text-[10px] font-semibold text-rose-300">
                              Rejected {run.metadata?.rejection_count}× previously
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-xs">
                        <div className="text-xs text-[#8da5d6] truncate">{run.summary}</div>
                        <div className="text-[11px] text-[#5b76aa] mt-0.5">
                          {new Date(run.created_at).toLocaleString()}
                        </div>
                      </td>
                      <td>
                        <span className="p3-go-btn">
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
