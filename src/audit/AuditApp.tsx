import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  LayoutDashboard,
  Layers,
  Menu,
  Moon,
  PackageCheck,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sun,
  X
} from 'lucide-react';
import { ProductSwitcher } from '../components/ProductSwitcher';
import { useCrrTheme } from '../lib/theme';
import type { PlanTier } from '../types';
import {
  correctAuditDocument,
  decideAuditRun,
  executeAudit,
  fetchAuditAnalytics,
  fetchAuditDashboard,
  fetchAuditDocumentUrl,
  fetchAuditProfile,
  fetchAuditRunDetail,
  fetchAuditTenants,
  provisionOrgAudit,
  reconcileAuditGst,
  resolveAuditException,
  saveAuditProfile
} from './lib/auditApi';
import type {
  AuditAnalyticsResponse,
  AuditApprovalEvent,
  AuditCheck,
  AuditDashboardMetrics,
  AuditDocumentRecord,
  AuditDocumentType,
  AuditException,
  AuditGstRecord,
  AuditLegalEntity,
  AuditMasterItem,
  AuditMasterParty,
  AuditProfile,
  AuditQuotaSummary,
  AuditRun,
  AuditStockBook,
  AuditTenant
} from './types';
import { AuditDashboardView } from './components/AuditDashboardView';
import { NewAuditView } from './components/NewAuditView';
import { AuditDetailView } from './components/AuditDetailView';
import { AuditExceptionsView } from './components/AuditExceptionsView';
import { AuditHistoryAnalyticsView } from './components/AuditHistoryAnalyticsView';
import { AuditRulesSetupView } from './components/AuditRulesSetupView';
import { AuditGstView } from './components/AuditGstView';

export type AuditTab = 'dashboard' | 'purchase' | 'sales' | 'exceptions' | 'history' | 'gst' | 'rules';

const EMPTY_METRICS: AuditDashboardMetrics = {
  total_audits: 0,
  passed_audits: 0,
  issues_audits: 0,
  critical_audits: 0,
  held_quota_audits: 0,
  pending_approvals: 0,
  open_exceptions: 0
};

const EMPTY_QUOTA: AuditQuotaSummary = {
  billing_period: new Date().toISOString().slice(0, 7),
  pool_limit: 500,
  pool_used: 0,
  remaining: 500,
  usage_pct: 0,
  alert_80_pct: false
};

interface AuditAppProps {
  onNavigatePath?: (path: string) => void;
}

export const AuditApp: React.FC<AuditAppProps> = ({ onNavigatePath }) => {
  const { theme, toggleTheme } = useCrrTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AuditTab>('dashboard');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const [tenants, setTenants] = useState<AuditTenant[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>(() => localStorage.getItem('p3_org_id') || '');
  const selectedTenant = tenants.find((t) => t.id === selectedOrgId) || tenants[0] || null;

  const [entities, setEntities] = useState<AuditLegalEntity[]>([]);
  const [stockBooks, setStockBooks] = useState<AuditStockBook[]>([]);
  const [profile, setProfile] = useState<AuditProfile | null>(null);
  const [documentTypes, setDocumentTypes] = useState<AuditDocumentType[]>([]);
  const [masterParties, setMasterParties] = useState<AuditMasterParty[]>([]);
  const [masterItems, setMasterItems] = useState<AuditMasterItem[]>([]);
  const [quota, setQuota] = useState<AuditQuotaSummary>(EMPTY_QUOTA);

  const [metrics, setMetrics] = useState<AuditDashboardMetrics>(EMPTY_METRICS);
  const [runs, setRuns] = useState<AuditRun[]>([]);
  const [exceptions, setExceptions] = useState<AuditException[]>([]);
  const [analytics, setAnalytics] = useState<AuditAnalyticsResponse | null>(null);

  const [selectedRunDetail, setSelectedRunDetail] = useState<{
    run: AuditRun;
    documents: AuditDocumentRecord[];
    effectiveDocuments: AuditDocumentRecord[];
    checks: AuditCheck[];
    exceptions: AuditException[];
    approvals: AuditApprovalEvent[];
    gst: AuditGstRecord[];
  } | null>(null);

  const loadTenants = useCallback(async () => {
    const res = await fetchAuditTenants();
    if (res.success && res.organizations) {
      setTenants(res.organizations);
      if (!selectedOrgId && res.organizations[0]) {
        setSelectedOrgId(res.organizations[0].id);
        localStorage.setItem('p3_org_id', res.organizations[0].id);
      }
    } else if (res.error) {
      setBanner({ ok: false, text: res.error });
    }
  }, [selectedOrgId]);

  const loadOrgWorkspace = useCallback(async (tenant: AuditTenant | null) => {
    if (!tenant || !tenant.org_slug) return;
    setLoading(true);
    try {
      const profRes = await fetchAuditProfile({ orgId: tenant.id, orgSlug: tenant.org_slug });
      const provisioned = Boolean(profRes.p3Provisioned ?? tenant.p3_provisioned);
      if (profRes.success) {
        setEntities(profRes.entities);
        setStockBooks(profRes.stockBooks);
        setProfile(profRes.profile);
        setDocumentTypes(profRes.documentTypes);
        setMasterParties(profRes.masterParties);
        setMasterItems(profRes.masterItems);
        setQuota(profRes.quota);
        if (profRes.p3Provisioned && !tenant.p3_provisioned) {
          setTenants((prev) => prev.map((t) => (t.id === tenant.id ? { ...t, p3_provisioned: true } : t)));
        }
      }

      if (provisioned) {
        const [dashRes, anRes] = await Promise.all([
          fetchAuditDashboard({ orgId: tenant.id, orgSlug: tenant.org_slug }),
          fetchAuditAnalytics({ orgId: tenant.id, orgSlug: tenant.org_slug })
        ]);
        if (dashRes.success) {
          setMetrics(dashRes.metrics);
          setRuns(dashRes.runs);
          setExceptions(dashRes.exceptions);
          setQuota(dashRes.quota);
        }
        if (anRes.success) setAnalytics(anRes);
      } else {
        setMetrics(EMPTY_METRICS);
        setRuns([]);
        setExceptions([]);
        setAnalytics(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  useEffect(() => {
    setSelectedRunDetail(null);
    loadOrgWorkspace(selectedTenant);
  }, [selectedTenant?.id, selectedTenant?.p3_provisioned, loadOrgWorkspace]);

  const openRunDetail = async (runId: string) => {
    if (!selectedTenant) return;
    const res = await fetchAuditRunDetail({ orgId: selectedTenant.id, orgSlug: selectedTenant.org_slug, runId });
    if (res.success && res.run) {
      setSelectedRunDetail({
        run: res.run,
        documents: res.documents,
        effectiveDocuments: res.effectiveDocuments,
        checks: res.checks,
        exceptions: res.exceptions,
        approvals: res.approvals,
        gst: res.gst
      });
    } else if (res.error) {
      setBanner({ ok: false, text: res.error });
    }
  };

  const handleProvision = async () => {
    if (!selectedTenant) return;
    const res = await provisionOrgAudit({
      orgId: selectedTenant.id,
      orgSlug: selectedTenant.org_slug,
      planTier: profile?.plan_tier || selectedTenant.plan_tier || 'growth',
      industry: selectedTenant.industry_vertical || 'general'
    });
    if (res.success) {
      setBanner({ ok: true, text: `Provisioned P3 audit tables for "${selectedTenant.org_slug}".` });
      await loadTenants();
    } else {
      setBanner({ ok: false, text: res.error || 'Could not provision P3 tables.' });
    }
  };

  const handlePlanChange = async (nextPlan: PlanTier) => {
    if (!selectedTenant || !profile) return;
    const res = await saveAuditProfile({
      orgId: selectedTenant.id,
      orgSlug: selectedTenant.org_slug,
      profilePatch: {
        ...profile,
        plan_tier: nextPlan,
        enabled_flows: { purchase: true, sales: nextPlan === 'enterprise' }
      }
    });
    if (res.success) {
      setProfile(res.profile);
      setQuota(res.quota);
      setBanner({ ok: true, text: `Switched P3 plan to ${nextPlan.toUpperCase()}.` });
    } else {
      setBanner({ ok: false, text: res.error || 'Failed to update plan.' });
    }
  };

  const purchaseCount = runs.filter((r) => r.audit_type === 'purchase').length;
  const salesCount = runs.filter((r) => r.audit_type === 'sales').length;
  const isEnterprise = profile?.plan_tier === 'enterprise';

  const navGroups: Array<{
    group: string;
    items: Array<{ id: AuditTab; label: string; icon: React.ElementType; badge?: number; pill?: string; badgeTone?: string }>;
  }> = [
    {
      group: 'Audit Flows',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
        { id: 'purchase', label: 'Purchase Audit', icon: PackageCheck, badge: purchaseCount, badgeTone: 'bg-cyan-500/20 text-cyan-300' },
        {
          id: 'sales',
          label: 'Sales Audit',
          icon: Receipt,
          badge: isEnterprise ? salesCount : undefined,
          pill: !isEnterprise ? 'ENT' : undefined,
          badgeTone: 'bg-indigo-500/20 text-indigo-300'
        }
      ]
    },
    {
      group: 'Control & Compliance',
      items: [
        { id: 'exceptions', label: 'Exceptions', icon: ShieldAlert, badge: metrics.open_exceptions, badgeTone: 'bg-rose-500/20 text-rose-300' },
        { id: 'history', label: 'History & Analytics', icon: BarChart3 },
        { id: 'gst', label: 'GST (India)', icon: FileSpreadsheet, pill: !isEnterprise ? 'ENT' : undefined },
        { id: 'rules', label: 'Rules & Doc Schema', icon: Sliders }
      ]
    }
  ];

  const tabHeading: Record<AuditTab, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'P3 · Document Verification & Audit Control',
      subtitle: 'Overview, page metering, verification metrics, and approval queue.'
    },
    purchase: {
      title: 'Purchase Audit · Inbound Verification',
      subtitle: 'Verify PO, Supplier Invoice, Packing List, Quality Cert, GRN, E-Way Bill & LR side by side.'
    },
    sales: {
      title: 'Sales Audit · Outbound Verification',
      subtitle: 'Cross-check Sales Invoice, Sales Order (SO), Work Order & ERP dispatch records.'
    },
    exceptions: {
      title: 'Audit Exceptions Queue',
      subtitle: 'Resolve duplicate traceability keys, unknown vendors, rate overrides, and scan confidence flags.'
    },
    history: {
      title: 'Audit History & Analytics',
      subtitle: 'Track clean match percentages, supplier issue trends, and check-category variance rates.'
    },
    gst: {
      title: 'GST Reconciliation (India)',
      subtitle: 'Match GSTR-2B and GSTR-1 entries against audited purchase and sales invoices.'
    },
    rules: {
      title: 'Audit Rules & Dynamic Doc Schema',
      subtitle: 'Configure tolerances, custom item spec fields, approved locations, and master rate bounds.'
    }
  };

  return (
    <div className="min-h-screen text-slate-100 lg:pl-64 relative">
      {/* Subtle ambient glow strictly inside P3 */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-indigo-600/10 via-cyan-500/5 to-transparent"
      />

      {sidebarOpen && <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-40 bg-[rgba(2,6,23,0.55)] lg:hidden" />}

      <aside
        aria-label="P3 navigation"
        className={`fixed inset-y-0 left-0 z-50 w-64 flex flex-col bg-[var(--surface)] border-r border-[var(--line)] transition-transform duration-200 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full invisible lg:visible'
        }`}
      >
        <div className="h-1 bg-gradient-to-r from-cyan-400 via-indigo-500 to-purple-500" />
        <div className="h-16 shrink-0 px-4 flex items-center justify-between border-b border-[var(--line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Layers className="w-4 h-4 text-[#fff]" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white leading-tight">Operations Pod</p>
              <p className="text-xs text-slate-400 truncate">{selectedTenant?.organization_name || 'Select organization'}</p>
            </div>
          </div>
          <button type="button" onClick={() => setSidebarOpen(false)} className="btn-ghost p-1.5 lg:hidden">
            <X className="w-4 h-4" />
          </button>
        </div>

        <ProductSwitcher currentCode="P3" onNavigatePath={onNavigatePath} />

        <div className="px-3 pt-3">
          <label className="block px-1 pb-1 text-[11px] font-medium text-slate-400">Organization</label>
          <select
            value={selectedTenant?.id || ''}
            onChange={(e) => {
              setSelectedOrgId(e.target.value);
              localStorage.setItem('p3_org_id', e.target.value);
            }}
            className="liquid-glass-input w-full rounded-lg px-2.5 py-2 text-xs font-medium"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.organization_name} ({t.org_slug})
              </option>
            ))}
          </select>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{grp.group}</p>
              {grp.items.map(({ id, label, icon: Icon, badge, pill, badgeTone }) => {
                const active = activeTab === id && !selectedRunDetail;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSelectedRunDetail(null);
                      setActiveTab(id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                      active
                        ? 'bg-gradient-to-r from-indigo-500/20 to-cyan-500/10 text-cyan-300 border border-indigo-400/30 shadow-sm'
                        : 'text-slate-300 hover:bg-[var(--raised)] hover:text-white border border-transparent'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-cyan-400' : 'text-slate-400'}`} />
                    <span className="flex-1 text-left truncate">{label}</span>
                    {badge !== undefined && badge > 0 && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums font-semibold ${badgeTone || 'bg-slate-700 text-slate-200'}`}>
                        {badge}
                      </span>
                    )}
                    {pill && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-semibold">
                        {pill}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[var(--line)]">
          <label htmlFor="p3-plan" className="block px-1 pb-1 text-xs text-slate-400">Plan Tier</label>
          <select
            id="p3-plan"
            value={profile?.plan_tier || 'growth'}
            onChange={(e) => handlePlanChange(e.target.value as PlanTier)}
            className="liquid-glass-input w-full rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer"
          >
            <option value="free">Free</option>
            <option value="basic">Basic</option>
            <option value="growth">Growth · Purchase + 500 pgs</option>
            <option value="enterprise">Enterprise · Purchase/Sales/GST + 5,000 pgs</option>
          </select>
        </div>
      </aside>

      <header className="sticky top-0 z-30 h-16 px-4 lg:px-8 flex items-center justify-between gap-3 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--line)]">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={() => setSidebarOpen(true)} className="btn-ghost p-2 lg:hidden">
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-white leading-tight truncate">{tabHeading[activeTab].title}</h1>
            <p className="helper-text truncate hidden sm:block">{tabHeading[activeTab].subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] bg-[var(--raised)] border border-[var(--line)] text-slate-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            {quota.remaining.toLocaleString()} pages left
          </span>
          <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className="btn-secondary w-9 h-9">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => loadOrgWorkspace(selectedTenant)}
            className="btn-secondary px-3 h-9 rounded-lg text-xs flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      <main className="relative max-w-[1400px] mx-auto px-4 lg:px-8 py-6 space-y-5">
        {banner && (
          <div
            role="status"
            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              banner.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="px-1 opacity-70 hover:opacity-100">✕</button>
          </div>
        )}

        {!loading && selectedTenant && !selectedTenant.p3_provisioned && activeTab !== 'rules' && (
          <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-200">Provision P3 tables for "{selectedTenant.organization_name}"</p>
              <p className="text-xs text-amber-300/80">Auto-provisioning did not complete yet — ensure supabase_p3_audit_setup.sql was run, then retry.</p>
            </div>
            <button type="button" onClick={handleProvision} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold shrink-0">
              Retry Provisioning
            </button>
          </div>
        )}

        {profile && (profile.plan_tier === 'free' || profile.plan_tier === 'basic') ? (
          <div className="liquid-glass rounded-2xl p-10 text-center space-y-3 border border-indigo-500/20">
            <h2 className="text-base font-semibold text-white">Document Verification & Audit Control (P3) requires Growth or Enterprise</h2>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              Your current plan ({profile.plan_tier.toUpperCase()}) does not include P3. Upgrade to Growth (Purchase Audit, 500 pages/mo) or Enterprise (Purchase + Sales Audit, GST & multi-level approvals, 5,000 pages/mo).
            </p>
            <button type="button" onClick={() => handlePlanChange('growth')} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">
              Switch to Growth Plan
            </button>
          </div>
        ) : selectedRunDetail ? (
          <AuditDetailView
            run={selectedRunDetail.run}
            documents={selectedRunDetail.documents}
            effectiveDocuments={selectedRunDetail.effectiveDocuments}
            checks={selectedRunDetail.checks}
            exceptions={selectedRunDetail.exceptions}
            approvals={selectedRunDetail.approvals}
            gst={selectedRunDetail.gst}
            onBack={() => setSelectedRunDetail(null)}
            onCorrectDocument={async (payload) => {
              if (!selectedTenant) return;
              const res = await correctAuditDocument({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                runId: selectedRunDetail.run.id,
                ...payload
              });
              if (res.success) {
                setBanner({ ok: true, text: 'Appended corrected document entry and re-evaluated checks.' });
                await openRunDetail(selectedRunDetail.run.id);
                await loadOrgWorkspace(selectedTenant);
              } else {
                setBanner({ ok: false, text: res.error || 'Could not append correction.' });
              }
            }}
            onDecide={async (payload) => {
              if (!selectedTenant) return;
              const res = await decideAuditRun({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                runId: selectedRunDetail.run.id,
                ...payload
              });
              if (res.success) {
                setBanner({ ok: true, text: `Decision recorded (${payload.decision}).` });
                await openRunDetail(selectedRunDetail.run.id);
                await loadOrgWorkspace(selectedTenant);
              } else {
                setBanner({ ok: false, text: res.error || 'Decision failed.' });
              }
            }}
            onGetDocumentUrl={async (storagePath) => {
              if (!selectedTenant) return null;
              const res = await fetchAuditDocumentUrl({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                storagePath
              });
              if (!res.success || !res.signedUrl) {
                setBanner({ ok: false, text: res.error || 'Could not load stored document URL.' });
                return null;
              }
              return res.signedUrl;
            }}
          />
        ) : activeTab === 'dashboard' ? (
          <AuditDashboardView
            metrics={metrics}
            runs={runs}
            quota={quota}
            planTier={profile?.plan_tier || 'growth'}
            onSelectRun={openRunDetail}
            onStartPurchase={() => setActiveTab('purchase')}
            onStartSales={() => setActiveTab('sales')}
            onBatchApprove={async (batchRunIds) => {
              if (!selectedTenant) return;
              const res = await decideAuditRun({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                batchRunIds,
                decision: 'approve',
                comments: 'Batch approval for clean known-vendor audits'
              });
              if (res.success) {
                setBanner({ ok: true, text: `Batch approved ${batchRunIds.length} clean audit(s).` });
                await loadOrgWorkspace(selectedTenant);
              } else {
                setBanner({ ok: false, text: res.error || 'Batch approval failed.' });
              }
            }}
          />
        ) : (activeTab === 'purchase' || activeTab === 'sales') && profile ? (
          <NewAuditView
            flowType={activeTab}
            profile={profile}
            documentTypes={documentTypes}
            recentRuns={runs.filter((r) => r.audit_type === activeTab).slice(0, 6)}
            onSelectRun={openRunDetail}
            onUpgradeEnterprise={() => handlePlanChange('enterprise')}
            onSubmitAudit={async (payload) => {
              if (!selectedTenant) return;
              const res = await executeAudit({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                legalEntityId: entities[0]?.id,
                stockBookId: stockBooks[0]?.id,
                planTier: profile.plan_tier,
                ...payload
              });
              if (res.success && res.run) {
                setBanner({ ok: true, text: `Audit ${res.run.reference_key} completed (${res.run.overall_status}).` });
                await loadOrgWorkspace(selectedTenant);
                await openRunDetail(res.run.id);
              } else {
                setBanner({ ok: false, text: res.error || 'Audit execution failed.' });
              }
            }}
          />
        ) : activeTab === 'exceptions' ? (
          <AuditExceptionsView
            exceptions={exceptions}
            onOpenRun={openRunDetail}
            onResolveException={async (payload) => {
              if (!selectedTenant) return;
              const res = await resolveAuditException({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                ...payload
              });
              if (res.success) {
                setBanner({ ok: true, text: 'Exception updated.' });
                await loadOrgWorkspace(selectedTenant);
              } else {
                setBanner({ ok: false, text: res.error || 'Failed to update exception.' });
              }
            }}
          />
        ) : activeTab === 'history' ? (
          <AuditHistoryAnalyticsView runs={runs} analytics={analytics} onSelectRun={openRunDetail} />
        ) : activeTab === 'gst' ? (
          <AuditGstView
            planTier={profile?.plan_tier || 'growth'}
            onReconcile={async (payload) => {
              if (!selectedTenant) return null;
              const res = await reconcileAuditGst({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                legalEntityId: entities[0]?.id,
                ...payload
              });
              if (!res.success) {
                setBanner({ ok: false, text: res.error || 'GST reconciliation failed.' });
                return null;
              }
              setBanner({ ok: true, text: `GST reconciliation completed (${res.summary?.matched || 0} matched).` });
              return res;
            }}
          />
        ) : activeTab === 'rules' && profile && selectedTenant ? (
          <AuditRulesSetupView
            orgSlug={selectedTenant.org_slug}
            p3Provisioned={selectedTenant.p3_provisioned}
            entities={entities}
            stockBooks={stockBooks}
            profile={profile}
            documentTypes={documentTypes}
            masterParties={masterParties}
            masterItems={masterItems}
            onProvisionP3={handleProvision}
            onSaveProfile={async (payload) => {
              const res = await saveAuditProfile({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                ...payload
              });
              if (res.success) {
                setProfile(res.profile);
                setDocumentTypes(res.documentTypes);
                setMasterParties(res.masterParties);
                setMasterItems(res.masterItems);
                setBanner({ ok: true, text: 'Audit rules and master data saved.' });
              } else {
                setBanner({ ok: false, text: res.error || 'Failed to save rules.' });
              }
            }}
          />
        ) : (
          <div className="liquid-glass rounded-xl p-8 text-center text-xs text-slate-400">
            Select or create an organization first to load P3 Audit Checker.
          </div>
        )}
      </main>
    </div>
  );
};
