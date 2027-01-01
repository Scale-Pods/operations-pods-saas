import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronRight,
  FileSpreadsheet,
  LayoutDashboard,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Sun,
  Table2,
  X
} from 'lucide-react';
import './auditTheme.css';
import { ProductSwitcher } from '../components/ProductSwitcher';
import { useCrrTheme } from '../lib/theme';
import type { PlanTier } from '../types';
import {
  correctAuditDocument,
  decideAuditRun,
  executeAudit,
  fetchAuditDashboard,
  fetchAuditDocumentUrl,
  fetchAuditGstHistory,
  fetchAuditProfile,
  fetchAuditRunDetail,
  fetchAuditTenants,
  markAuditAlertsRead,
  provisionOrgAudit,
  reconcileAuditGst,
  requestAuditUploadUrl,
  resolveAuditException,
  saveAuditProfile
} from './lib/auditApi';
import type {
  AuditApprovalEvent,
  AuditCheck,
  AuditDashboardMetrics,
  AuditDocumentRecord,
  AuditDocumentType,
  AuditException,
  AuditFlowType,
  AuditGstRecord,
  AuditInternalAlert,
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
import { AuditWhatsappSection } from './components/AuditWhatsappSection';
import { AuditGstView } from './components/AuditGstView';
import { AuditExtractionMonitor, type BackgroundAuditJob } from './components/AuditExtractionMonitor';

export type AuditTab = 'dashboard' | 'audits' | 'purchase' | 'sales' | 'exceptions' | 'gst' | 'whatsapp' | 'rules';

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
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('p3_sidebar_open') !== 'false';
    } catch {
      return true;
    }
  });
  const toggleDesktopSidebar = () => {
    setDesktopSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('p3_sidebar_open', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [activeTab, setActiveTab] = useState<AuditTab>('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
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
  const [alerts, setAlerts] = useState<AuditInternalAlert[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [bgJobs, setBgJobs] = useState<BackgroundAuditJob[]>([]);
  const bgJobsRef = useRef<BackgroundAuditJob[]>([]);
  bgJobsRef.current = bgJobs;
  const jobControllersRef = useRef<Map<string, AbortController>>(new Map());
  const [jobNowMs, setJobNowMs] = useState(() => Date.now());
  const [latestSubmitError, setLatestSubmitError] = useState<{ flow: AuditFlowType; message: string } | null>(null);
  const [gstHistory, setGstHistory] = useState<AuditGstRecord[]>([]);
  const [gstPeriods, setGstPeriods] = useState<string[]>([]);

  const [selectedRunDetail, setSelectedRunDetail] = useState<{
    run: AuditRun;
    documents: AuditDocumentRecord[];
    effectiveDocuments: AuditDocumentRecord[];
    checks: AuditCheck[];
    exceptions: AuditException[];
    approvals: AuditApprovalEvent[];
    gst: AuditGstRecord[];
    counterpartyContact?: {
      party_name?: string;
      party_type?: string;
      party_tax_id?: string;
      email?: string;
      whatsapp_phone?: string;
      source?: string;
    };
    webhookActive?: boolean;
  } | null>(null);
  const selectedRunDetailIdRef = useRef<string | null>(null);
  selectedRunDetailIdRef.current = selectedRunDetail?.run?.id || null;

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
        const [dashRes, gstHistRes] = await Promise.all([
          fetchAuditDashboard({ orgId: tenant.id, orgSlug: tenant.org_slug }),
          fetchAuditGstHistory({ orgId: tenant.id, orgSlug: tenant.org_slug })
        ]);
        if (dashRes.success) {
          setMetrics(dashRes.metrics);
          setRuns(dashRes.runs);
          setExceptions(dashRes.exceptions);
          setAlerts(dashRes.alerts || []);
          setQuota(dashRes.quota);
        } else if (dashRes.error) {
          setBanner({ ok: false, text: dashRes.error });
        }
        if (gstHistRes.success) {
          setGstHistory(gstHistRes.records || []);
          setGstPeriods(gstHistRes.periods || []);
        }
      } else {
        setMetrics(EMPTY_METRICS);
        setRuns([]);
        setExceptions([]);
        setAlerts([]);
        setGstHistory([]);
        setGstPeriods([]);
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

  useEffect(() => {
    if (!banner) return;
    const ms = banner.ok ? 4500 : 7500;
    const timer = window.setTimeout(() => setBanner(null), ms);
    return () => window.clearTimeout(timer);
  }, [banner]);

  useEffect(() => {
    if (!bgJobs.some((j) => j.status === 'running')) return;
    setJobNowMs(Date.now());
    const timer = window.setInterval(() => setJobNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [bgJobs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
        gst: res.gst,
        counterpartyContact: res.counterpartyContact,
        webhookActive: res.webhookActive
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const nextSuggestedRef = useCallback(
    (flow: AuditFlowType) => {
      const prefix = flow === 'sales' ? 'SALES' : 'PUR';
      const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
      let max = 0;
      for (const r of runs) {
        const m = String(r.reference_key || '').trim().match(re);
        if (m) max = Math.max(max, Number(m[1]) || 0);
      }
      for (const j of bgJobs) {
        if (j.status === 'running') {
          const m = String(j.label || '').trim().match(re);
          if (m) max = Math.max(max, Number(m[1]) || 0);
        }
      }
      return `${prefix}-${String(max + 1).padStart(2, '0')}`;
    },
    [runs, bgJobs]
  );

  const unreadAlertsCount = alerts.filter((a) => !a.read).length;
  const openGroupedExceptionsCount = useMemo(
    () => new Set(exceptions.filter((e) => e.resolution_status === 'open').map((e) => e.audit_run_id || e.id)).size,
    [exceptions]
  );
  const bellCount = unreadAlertsCount + openGroupedExceptionsCount;

  const isEnterprise = profile?.plan_tier === 'enterprise';

  const navGroups: Array<{
    group: string;
    items: Array<{ id: AuditTab; label: string; icon: React.ElementType; badge?: number; pill?: string; badgeTone?: string }>;
  }> = [
    {
      group: 'Audit Flows',
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
        { id: 'audits', label: 'All Audits', icon: Table2, badge: runs.length, badgeTone: 'bg-slate-500/20 text-slate-200' },
        { id: 'purchase', label: 'Purchase Audit', icon: PackageCheck },
        {
          id: 'sales',
          label: 'Sales Audit',
          icon: Receipt,
          pill: !isEnterprise ? 'ENT' : undefined
        }
      ]
    },
    {
      group: 'Control & Compliance',
      items: [
        { id: 'exceptions', label: 'Exceptions', icon: ShieldAlert, badge: openGroupedExceptionsCount, badgeTone: 'bg-rose-500/20 text-rose-300' },
        { id: 'gst', label: 'GST (India)', icon: FileSpreadsheet, pill: !isEnterprise ? 'ENT' : undefined },
        { id: 'whatsapp', label: 'WhatsApp', icon: MessageSquare },
        { id: 'rules', label: 'Rules & Doc Schema', icon: Sliders }
      ]
    }
  ];

  const tabHeading: Record<AuditTab, { eyebrow: string; breadcrumb: string; title: string; subtitle: string }> = {
    dashboard: {
      eyebrow: 'OPERATIONAL OVERVIEW',
      breadcrumb: 'Overview',
      title: 'Document Verification & Audit Control',
      subtitle: ''
    },
    purchase: {
      eyebrow: 'INBOUND FLOW',
      breadcrumb: 'Purchase audit',
      title: 'Purchase Audit Verification',
      subtitle: 'Verify PO, Supplier Invoice, Packing List, Quality Cert, GRN, E-Way Bill & LR side by side.'
    },
    sales: {
      eyebrow: 'OUTBOUND FLOW',
      breadcrumb: 'Sales audit',
      title: 'Sales Audit Verification',
      subtitle: 'Cross-check Sales Invoice, Sales Order (SO), Work Order & ERP dispatch records.'
    },
    audits: {
      eyebrow: 'AUDIT LEDGER',
      breadcrumb: 'All audits',
      title: 'All Audits',
      subtitle: 'Search, filter, and inspect every Purchase and Sales audit run.'
    },
    exceptions: {
      eyebrow: 'CONTROL & COMPLIANCE',
      breadcrumb: 'Exceptions',
      title: 'Audit Exceptions Queue',
      subtitle: 'Resolve duplicate traceability keys, unknown vendors, rate overrides, and scan confidence flags.'
    },
    gst: {
      eyebrow: 'TAX COMPLIANCE',
      breadcrumb: 'GST (India)',
      title: 'GST Reconciliation (India)',
      subtitle: 'Reconcile GSTR-2B and GSTR-1 returns against audited purchase and sales invoices.'
    },
    whatsapp: {
      eyebrow: 'CHANNELS & INBOX',
      breadcrumb: 'WhatsApp',
      title: 'WhatsApp Business & Inbox',
      subtitle: 'Connect your business number, sync Meta templates, read counterparty replies & documents, and send test alerts.'
    },
    rules: {
      eyebrow: 'TENANT GOVERNANCE',
      breadcrumb: 'Rules & doc schema',
      title: 'Audit Rules & Document Schema',
      subtitle: 'Configure tolerances, custom item spec fields, approved parties, locations, and rate bounds.'
    }
  };

  const filteredRunsByGlobalSearch = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter(
      (r) =>
        r.reference_key.toLowerCase().includes(q) ||
        (r.metadata?.extracted_reference_key || '').toLowerCase().includes(q) ||
        (r.p4_traceability_key || '').toLowerCase().includes(q) ||
        (r.summary || '').toLowerCase().includes(q) ||
        r.audit_type.toLowerCase().includes(q)
    );
  }, [runs, globalSearch]);

  const orgInitials = (selectedTenant?.organization_name || selectedTenant?.org_slug || 'OP')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const quotaRemainPct = quota.pool_limit > 0 ? Math.max(0, Math.min(100, Math.round((quota.remaining / quota.pool_limit) * 100))) : 0;

  return (
    <div className={`p3-shell relative transition-[padding] duration-200 ${desktopSidebarOpen ? 'lg:pl-[284px]' : 'lg:pl-0'}`}>
      {sidebarOpen && <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-30 bg-[rgba(2,6,23,0.62)] backdrop-blur-sm lg:hidden" />}

      <aside
        aria-label="P3 navigation"
        className={`p3-sidebar fixed inset-y-0 left-0 z-40 w-[284px] flex flex-col px-[18px] pt-6 pb-4 gap-5 overflow-y-auto transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full invisible'
        } ${desktopSidebarOpen ? 'lg:translate-x-0 lg:visible' : 'lg:-translate-x-full lg:invisible'}`}
      >
        <div className="flex items-center justify-between px-1.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p3-logo shrink-0">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="p3-font-display text-[17px] font-bold text-white leading-tight tracking-tight">
                Operations <span className="text-[#8db4ff]">Pod</span>
              </p>
              <p className="text-[10px] font-semibold tracking-[0.14em] text-[#5b76aa] uppercase">Audit Intelligence</p>
            </div>
          </div>
          <button
            type="button"
            title="Close navigation sidebar"
            aria-label="Close navigation sidebar"
            onClick={() => {
              setSidebarOpen(false);
              if (window.innerWidth >= 1024) toggleDesktopSidebar();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[var(--p3-hov)]"
          >
            <PanelLeftClose className="w-4 h-4 hidden lg:block" />
            <X className="w-4 h-4 lg:hidden" />
          </button>
        </div>

        <ProductSwitcher currentCode="P3" onNavigatePath={onNavigatePath} />

        {/* Workspace Card */}
        <div className="rounded-2xl border border-[var(--p3-line)] bg-[var(--p3-well)] px-3.5 py-2.5 flex items-center gap-3 shadow-[0_1px_0_var(--p3-hi)_inset]">
          <span className="w-9 h-9 rounded-[11px] bg-[rgba(77,124,255,0.22)] text-[#8db4ff] p3-font-display text-xs font-bold grid place-items-center shrink-0">
            {orgInitials || 'OP'}
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-[10.5px] text-[#5b76aa] leading-none mb-1">Workspace</span>
            <select
              aria-label="Organization"
              value={selectedTenant?.id || ''}
              onChange={(e) => {
                setSelectedOrgId(e.target.value);
                localStorage.setItem('p3_org_id', e.target.value);
              }}
              className="w-full bg-transparent text-[13px] font-bold text-white focus:outline-none cursor-pointer truncate"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id} className="bg-[var(--p3-pop)] text-[var(--p3-tx)]">
                  {t.organization_name} ({t.org_slug})
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav className="flex-1 space-y-5">
          {navGroups.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <p className="px-2.5 pb-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#5b76aa]">
                {grp.group}
              </p>
              {grp.items.map(({ id, label, icon: Icon, badge, pill }) => {
                const active = activeTab === id && !selectedRunDetail;
                const isDanger = id === 'exceptions';
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSelectedRunDetail(null);
                      setActiveTab(id);
                      setSidebarOpen(false);
                    }}
                    className={`p3-nav-link w-full text-left ${active ? 'on' : ''}`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="flex-1 truncate">{label}</span>
                    {badge !== undefined && badge > 0 && (
                      <span className={`p3-cnt ${isDanger ? 'red' : ''}`}>{badge}</span>
                    )}
                    {pill && (
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-[rgba(77,124,255,0.16)] text-[#8db4ff] border border-[var(--p3-line2)] font-bold">
                        {pill}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p3-plan-box mt-auto space-y-2">
          <div className="flex items-center gap-2 text-[#8db4ff] p3-font-display text-xs font-bold">
            <Layers className="w-4 h-4" />
            <span className="capitalize">{profile?.plan_tier || 'growth'} plan</span>
          </div>
          <div>
            <p className="p3-font-display text-lg font-extrabold text-white leading-tight tabular-nums">
              {quota.remaining.toLocaleString()} pages
            </p>
            <p className="text-[11px] text-[#8da5d6]">
              {profile?.plan_tier === 'enterprise' ? 'Purchase · Sales · GST' : 'Purchase · Audit Control'}
            </p>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--p3-track)] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#4d7cff] to-[#8db4ff]"
              style={{ width: `${quotaRemainPct}%` }}
            />
          </div>
          <select
            id="p3-plan"
            aria-label="Plan Tier"
            value={profile?.plan_tier || 'growth'}
            onChange={(e) => handlePlanChange(e.target.value as PlanTier)}
            className="liquid-glass-input w-full rounded-lg px-2 py-1.5 text-[11px] font-medium cursor-pointer mt-1"
          >
            <option value="free">Free (Locked)</option>
            <option value="basic">Basic (Locked)</option>
            <option value="growth">Growth · 500 pgs</option>
            <option value="enterprise">Enterprise · 5,000 pgs</option>
          </select>
        </div>
      </aside>

      {/* Sticky Top Bar */}
      <header className="p3-topbar h-[76px] px-4 lg:px-9 grid grid-cols-[1fr_auto] md:grid-cols-[1fr_minmax(240px,440px)_1fr] items-center gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation sidebar"
            className="btn-secondary w-9 h-9 rounded-[11px] grid place-items-center lg:hidden shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleDesktopSidebar}
            title={desktopSidebarOpen ? 'Collapse navigation sidebar' : 'Expand navigation sidebar'}
            aria-label={desktopSidebarOpen ? 'Collapse navigation sidebar' : 'Expand navigation sidebar'}
            className="hidden lg:grid btn-secondary w-9 h-9 rounded-[11px] place-items-center shrink-0"
          >
            {desktopSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <div className="flex items-center gap-2 text-xs text-[#5b76aa] truncate">
            <span>Audit control</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            <strong className="text-white font-semibold truncate">
              {selectedRunDetail ? selectedRunDetail.run.reference_key : tabHeading[activeTab].breadcrumb}
            </strong>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2.5 px-3.5 h-10 rounded-[13px] border border-[var(--p3-line)] bg-[var(--p3-well)] focus-within:border-[var(--p3-b2)] focus-within:ring-2 focus-within:ring-[var(--p3-b)]/15 transition-all">
          <Search className="w-4 h-4 text-[#5b76aa] shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search audits, invoices, batch keys…"
            className="w-full bg-transparent text-xs text-white placeholder-[#5b76aa] focus:outline-none"
          />
          {globalSearch ? (
            <button type="button" onClick={() => setGlobalSearch('')} className="text-[11px] text-[#8da5d6] hover:text-white">
              Clear
            </button>
          ) : (
            <kbd className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md border border-[var(--p3-line)] bg-[var(--p3-c1)] text-[#8da5d6] shrink-0 shadow-sm">
              ⌘ K
            </kbd>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <div className="hidden xl:inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-[var(--p3-line)] bg-[var(--p3-c1)] shadow-sm text-xs font-semibold text-slate-200">
            <span className="w-2 h-2 rounded-full bg-[#34d399] shadow-[0_0_8px_1px_rgba(16,185,129,0.55)]" />
            Systems operational
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="btn-secondary w-10 h-10 rounded-[13px] grid place-items-center"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <div className="relative">
            <button
              type="button"
              aria-label="Internal Alerts Center"
              onClick={() => setAlertsOpen((v) => !v)}
              className="btn-secondary relative w-10 h-10 rounded-[13px] grid place-items-center"
            >
              <Bell className="w-4 h-4" />
              {bellCount > 0 && (
                <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-[#ff5a6e] shadow-[0_0_8px_#ff5a6e]" />
              )}
            </button>

            {alertsOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[var(--p3-line2)] bg-[var(--p3-pop)] shadow-2xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--p3-line)] flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-white">Internal Alerts ({unreadAlertsCount} unread)</p>
                    <p className="text-[10.5px] text-[#5b76aa]">Quota warnings, held runs, exceptions & approvals</p>
                  </div>
                  {alerts.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!selectedTenant) return;
                        const res = await markAuditAlertsRead({ orgId: selectedTenant.id, orgSlug: selectedTenant.org_slug, markAll: true });
                        if (res.success && res.alerts) setAlerts(res.alerts);
                      }}
                      className="text-[11px] text-[#8db4ff] hover:text-white"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--p3-line)]">
                  {alerts.length === 0 ? (
                    <div className="p-5 text-center text-xs text-[#8da5d6]">No internal alerts yet.</div>
                  ) : (
                    alerts.slice(0, 15).map((al) => (
                      <div key={al.id} className={`p-3 text-xs space-y-1 ${al.read ? 'opacity-70' : 'bg-[rgba(77,124,255,0.06)]'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`font-semibold ${al.severity === 'critical' ? 'text-[#ff5a6e]' : al.severity === 'warning' ? 'text-[#f5b83d]' : 'text-[#8db4ff]'}`}>
                            {al.title}
                          </span>
                          <span className="text-[10px] text-[#5b76aa] shrink-0">{new Date(al.created_at).toLocaleTimeString()}</span>
                        </div>
                        <p className="text-[11px] text-[#8da5d6]">{al.message}</p>
                        {al.run_id && (
                          <button
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              openRunDetail(al.run_id!);
                            }}
                            className="text-[11px] text-cyan-300 hover:underline"
                          >
                            Inspect run →
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
                <div className="px-4 py-2.5 border-t border-[var(--p3-line)] flex items-center justify-between bg-[var(--p3-well)]">
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsOpen(false);
                      setBanner(null);
                      setSelectedRunDetail(null);
                      setActiveTab('exceptions');
                    }}
                    className="text-[11px] font-semibold text-white hover:text-[#8db4ff]"
                  >
                    Open Exceptions Queue ({metrics.open_exceptions})
                  </button>
                  <button type="button" onClick={() => setAlertsOpen(false)} className="text-[11px] text-[#5b76aa] hover:text-white">
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="relative max-w-[1480px] mx-auto px-4 lg:px-9 pt-7 pb-14 space-y-5">
        {/* Page Heading Bar */}
        {!selectedRunDetail && (
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-1">
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-[0.16em] text-[#4d7cff] uppercase mb-2">
                {tabHeading[activeTab].eyebrow}
              </p>
              <h1 className="p3-font-display text-2xl sm:text-[32px] font-bold leading-tight tracking-tight text-white">
                {tabHeading[activeTab].title}
              </h1>
              {tabHeading[activeTab].subtitle && (
                <p className="text-xs sm:text-[13.5px] text-[#8da5d6] mt-2">{tabHeading[activeTab].subtitle}</p>
              )}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={() => loadOrgWorkspace(selectedTenant)}
                className="btn-secondary px-4 h-10 rounded-[13px] text-xs inline-flex items-center gap-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setActiveTab('purchase');
                }}
                className="glass-btn-primary px-5 h-10 rounded-[13px] text-xs inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                New audit
              </button>
            </div>
          </div>
        )}
        {(quota.alert_80_pct || (quota.pool_limit > 0 && quota.remaining === 0)) && !loading && profile && profile.plan_tier !== 'free' && profile.plan_tier !== 'basic' && (
          <div
            role="alert"
            className={`p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              quota.remaining === 0
                ? 'bg-rose-500/12 border-rose-500/40 text-rose-200'
                : 'bg-amber-500/12 border-amber-500/40 text-amber-200'
            }`}
          >
            <div>
              <p className="font-semibold">
                {quota.remaining === 0
                  ? 'Monthly Page Quota Exhausted (100%)'
                  : `80%+ Page Quota Alert (${quota.usage_pct}% of monthly pool used)`}
              </p>
              <p className="opacity-85 mt-0.5">
                {quota.remaining === 0
                  ? 'New OCR runs will be held (never discarded) until monthly reset or top-up.'
                  : `${quota.pool_used.toLocaleString()} of ${quota.pool_limit.toLocaleString()} monthly pages processed (${quota.remaining.toLocaleString()} left including top-ups).`}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {profile.plan_tier !== 'enterprise' && (
                <button type="button" onClick={() => handlePlanChange('enterprise')} className="btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold">
                  Upgrade Plan
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedRunDetail(null);
                  setActiveTab('rules');
                }}
                className="btn-ghost px-2.5 py-1.5 rounded-lg text-xs underline"
              >
                Quota & Billing Info
              </button>
            </div>
          </div>
        )}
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
            orgId={selectedTenant?.id}
            orgSlug={selectedTenant?.org_slug}
            run={selectedRunDetail.run}
            documents={selectedRunDetail.documents}
            effectiveDocuments={selectedRunDetail.effectiveDocuments}
            checks={selectedRunDetail.checks}
            exceptions={selectedRunDetail.exceptions}
            approvals={selectedRunDetail.approvals}
            gst={selectedRunDetail.gst}
            masterParties={masterParties}
            counterpartyContact={selectedRunDetail.counterpartyContact}
            onBack={() => {
              setBanner(null);
              setSelectedRunDetail(null);
            }}
            onCorrectDocument={async (payload) => {
              if (!selectedTenant || !selectedRunDetail) return { ok: false, error: 'No tenant selected.' };
              const nextPayload: Record<string, unknown> = { ...payload };
              const replacementFile = payload.replacementFile;
              const whatsappFile = payload.whatsappFile;
              delete nextPayload.replacementFile;
              delete nextPayload.whatsappFile;

              if (replacementFile instanceof File || (whatsappFile && whatsappFile.storage_path)) {
                const targetRun = selectedRunDetail.run;
                const tenantSnap = selectedTenant;
                const chosenName = replacementFile instanceof File ? replacementFile.name : whatsappFile!.fileName;
                const chosenType = replacementFile instanceof File ? replacementFile.type : whatsappFile?.mimeType || '';
                const isSheet = /\.(csv|xlsx|xls)$/i.test(chosenName);
                const mimeType = chosenType || (isSheet ? 'text/csv' : 'application/pdf');
                const sourceMode: 'sheet' | 'ocr' = isSheet ? 'sheet' : 'ocr';
                const docType = String(payload.docType || 'doc');
                const jobId = `job-rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                const label = `${targetRun.reference_key} (${docType.toUpperCase()})`;

                const newJob: BackgroundAuditJob = {
                  id: jobId,
                  kind: 'reverify',
                  auditType: targetRun.audit_type,
                  sourceMode,
                  label,
                  docs: [{ doc_type: docType, fileName: chosenName }],
                  startedAt: Date.now(),
                  status: 'running',
                  minimized: false
                };
                const ac = new AbortController();
                jobControllersRef.current.set(jobId, ac);
                setBgJobs((prev) => [newJob, ...prev]);

                void (async () => {
                  try {
                    nextPayload.fileName = chosenName;
                    nextPayload.mimeType = mimeType;
                    nextPayload.source_mode = sourceMode;

                    if (whatsappFile?.storage_path && !(replacementFile instanceof File)) {
                      nextPayload.storage_path = whatsappFile.storage_path;
                    } else if (replacementFile instanceof File) {
                      let staged = false;
                      try {
                        const urlRes = await requestAuditUploadUrl(
                          {
                            orgId: tenantSnap.id,
                            orgSlug: tenantSnap.org_slug,
                            auditType: targetRun.audit_type,
                            docType,
                            fileName: replacementFile.name,
                            mimeType,
                            fileSizeBytes: replacementFile.size
                          },
                          { signal: ac.signal }
                        );
                        if (urlRes.success && urlRes.signedUrl && urlRes.storagePath) {
                          const putRes = await fetch(urlRes.signedUrl, {
                            method: 'PUT',
                            signal: ac.signal,
                            headers: { 'Content-Type': mimeType },
                            body: replacementFile
                          });
                          if (putRes.ok) {
                            nextPayload.storage_path = urlRes.storagePath;
                            staged = true;
                          }
                        }
                      } catch (uploadErr) {
                        if (uploadErr instanceof Error && uploadErr.name === 'AbortError') throw uploadErr;
                        staged = false;
                      }

                      if (!staged && !ac.signal.aborted) {
                        nextPayload.fileBase64 = await new Promise<string>((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const r = String(reader.result || '');
                            resolve(r.includes(',') ? r.split(',')[1] : r);
                          };
                          reader.onerror = reject;
                          reader.readAsDataURL(replacementFile);
                        });
                      }
                    }

                    if (ac.signal.aborted) return;

                    const res = await correctAuditDocument(
                      {
                        orgId: tenantSnap.id,
                        orgSlug: tenantSnap.org_slug,
                        runId: targetRun.id,
                        originalDocumentId: String(nextPayload.originalDocumentId),
                        ...(nextPayload as Record<string, unknown>)
                      },
                      { signal: ac.signal }
                    );
                    if (ac.signal.aborted || res.cancelled) return;

                    const currentJob = bgJobsRef.current.find((j) => j.id === jobId);
                    const wasMinimized = Boolean(currentJob?.minimized);

                    if (res.success) {
                      const updatedRun = res.run || targetRun;
                      setBanner({
                        ok: true,
                        text: `Revised ${docType} extracted, appended beside original, and re-verified (${updatedRun.overall_status}).`
                      });
                      setAlerts((prev) => [
                        {
                          id: `local-${jobId}`,
                          alert_type: 'approval_pending',
                          severity: updatedRun.overall_status === 'critical' ? 'critical' : 'info',
                          title: `Re-Verification Ready: ${updatedRun.reference_key}`,
                          message: `${updatedRun.overall_status.toUpperCase()} · Score ${Number(updatedRun.audit_score || 0).toFixed(0)}%`,
                          run_id: updatedRun.id,
                          read: !wasMinimized,
                          created_at: new Date().toISOString()
                        },
                        ...prev
                      ]);

                      if (wasMinimized) {
                        setBgJobs((prev) =>
                          prev.map((j) =>
                            j.id === jobId
                              ? { ...j, status: 'completed', finishedAt: Date.now(), run: updatedRun }
                              : j
                          )
                        );
                        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                          new Notification(`Re-Verification Ready: ${updatedRun.reference_key}`, {
                            body: `${updatedRun.overall_status.toUpperCase()} · Score ${Number(updatedRun.audit_score || 0).toFixed(0)}%`
                          });
                        }
                        if (selectedRunDetailIdRef.current === targetRun.id) {
                          await Promise.all([openRunDetail(targetRun.id), loadOrgWorkspace(tenantSnap)]);
                        } else {
                          await loadOrgWorkspace(tenantSnap);
                        }
                      } else {
                        setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
                        await Promise.all([openRunDetail(targetRun.id), loadOrgWorkspace(tenantSnap)]);
                      }
                    } else {
                      const errMsg = res.error || 'Could not extract revised document.';
                      setBanner({ ok: false, text: errMsg });
                      if (wasMinimized) {
                        setBgJobs((prev) =>
                          prev.map((j) =>
                            j.id === jobId
                              ? { ...j, status: 'failed', finishedAt: Date.now(), error: errMsg, run: targetRun }
                              : j
                          )
                        );
                        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                          new Notification(`Re-Verification Failed: ${label}`, { body: errMsg });
                        }
                      } else {
                        setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
                      }
                    }
                  } catch (err) {
                    if (ac.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
                    const errMsg = err instanceof Error ? err.message : 'Could not extract revised document.';
                    const wasMinimized = Boolean(bgJobsRef.current.find((j) => j.id === jobId)?.minimized);
                    setBanner({ ok: false, text: errMsg });
                    if (wasMinimized) {
                      setBgJobs((prev) =>
                        prev.map((j) =>
                          j.id === jobId ? { ...j, status: 'failed', finishedAt: Date.now(), error: errMsg, run: targetRun } : j
                        )
                      );
                    } else {
                      setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
                    }
                  } finally {
                    jobControllersRef.current.delete(jobId);
                  }
                })();

                return { ok: true, background: true };
              }

              const res = await correctAuditDocument({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                runId: selectedRunDetail.run.id,
                originalDocumentId: String(nextPayload.originalDocumentId),
                ...(nextPayload as Record<string, unknown>)
              });
              if (res.success) {
                setBanner({ ok: true, text: 'Corrected field applied, re-verified checks, and reopened for approval.' });
                await openRunDetail(selectedRunDetail.run.id);
                await loadOrgWorkspace(selectedTenant);
                return { ok: true };
              }
              const errMsg = res.error || 'Could not append correction.';
              setBanner({ ok: false, text: errMsg });
              return { ok: false, error: errMsg };
            }}
            onDecide={async (payload) => {
              if (!selectedTenant) return { ok: false, error: 'No tenant selected.' };
              const res = await decideAuditRun({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                runId: selectedRunDetail.run.id,
                ...payload
              });
              if (res.success) {
                const firstRes = res.results?.[0];
                let msg = `Decision recorded (${payload.decision}).`;
                if (payload.decision === 'reject' && firstRes) {
                  const rejCount = firstRes.rejection_count || 1;
                  const notif = firstRes.notification;
                  const waDirect = notif?.whatsapp_direct;
                  const sentTargets = [notif?.recipient?.email, notif?.recipient?.whatsapp_phone].filter(Boolean).join(', ');
                  const waTag = waDirect?.sent
                    ? ` · WhatsApp via ${waDirect.sender_phone || 'Client WABA'}`
                    : '';
                  if (notif?.sent && notif.channels.length > 0) {
                    msg = `Audit rejected (#${rejCount}) · Alert dispatched via ${notif.channels.join(' & ')}${sentTargets ? ` (${sentTargets})` : ''}${waTag}.${notif.error ? ` Warning: ${notif.error}` : ''}`;
                  } else if (notif?.skipped) {
                    msg = `Audit rejected (#${rejCount}) · Saved (${notif.channels.length === 0 ? 'enter party email/WhatsApp above' : 'check Email webhook URL or WhatsApp config'}).`;
                  } else if (notif?.error) {
                    msg = `Audit rejected (#${rejCount}) · Saved, notification warning: ${notif.error}`;
                  }
                }
                setBanner({ ok: true, text: msg });
                await openRunDetail(selectedRunDetail.run.id);
                await loadOrgWorkspace(selectedTenant);
                return { ok: true, message: msg };
              }
              const errMsg = res.error || 'Decision failed.';
              setBanner({ ok: false, text: errMsg });
              return { ok: false, error: errMsg };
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
            runs={filteredRunsByGlobalSearch}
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
            orgId={selectedTenant?.id}
            orgSlug={selectedTenant?.org_slug}
            flowType={activeTab}
            profile={profile}
            documentTypes={documentTypes}
            suggestedRefKey={nextSuggestedRef(activeTab)}
            externalError={latestSubmitError?.flow === activeTab ? latestSubmitError.message : ''}
            onClearExternalError={() => setLatestSubmitError(null)}
            onGetDocumentUrl={async (storagePath) => {
              if (!selectedTenant) return null;
              const res = await fetchAuditDocumentUrl({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                storagePath
              });
              return res.success && res.signedUrl ? res.signedUrl : null;
            }}
            onUpgradeEnterprise={() => handlePlanChange('enterprise')}
            onSubmitAudit={(payload) => {
              if (!selectedTenant) {
                const msg = 'Select an organization first before running an audit.';
                setBanner({ ok: false, text: msg });
                setLatestSubmitError({ flow: activeTab, message: msg });
                return;
              }
              setLatestSubmitError(null);
              const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              const label = payload.referenceKey.trim() || `${payload.auditType === 'sales' ? 'Sales' : 'Purchase'} Audit`;
              const newJob: BackgroundAuditJob = {
                id: jobId,
                auditType: payload.auditType,
                sourceMode: payload.sourceMode,
                label,
                docs: payload.documents.map((d) => ({
                  doc_type: String(d.doc_type || ''),
                  fileName: d.fileName ? String(d.fileName) : undefined
                })),
                startedAt: Date.now(),
                status: 'running',
                minimized: false
              };
              const ac = new AbortController();
              jobControllersRef.current.set(jobId, ac);
              setBgJobs((prev) => [newJob, ...prev]);

              void (async () => {
                try {
                  const preparedDocuments = await Promise.all(
                    payload.documents.map(async (rawDoc) => {
                      const doc = { ...rawDoc };
                      const rawFile = doc.rawFile instanceof File ? doc.rawFile : null;
                      delete doc.rawFile;

                      if (rawFile && String(doc.source_mode || '').toLowerCase() !== 'manual') {
                        try {
                          const urlRes = await requestAuditUploadUrl(
                            {
                              orgId: selectedTenant.id,
                              orgSlug: selectedTenant.org_slug,
                              auditType: payload.auditType,
                              docType: String(doc.doc_type || 'doc'),
                              fileName: rawFile.name,
                              mimeType: rawFile.type || String(doc.mimeType || 'application/octet-stream'),
                              fileSizeBytes: rawFile.size
                            },
                            { signal: ac.signal }
                          );
                          if (urlRes.success && urlRes.signedUrl && urlRes.storagePath) {
                            const putRes = await fetch(urlRes.signedUrl, {
                              method: 'PUT',
                              signal: ac.signal,
                              headers: { 'Content-Type': rawFile.type || 'application/octet-stream' },
                              body: rawFile
                            });
                            if (putRes.ok) {
                              doc.storage_path = urlRes.storagePath;
                              delete doc.fileBase64;
                              return doc;
                            }
                          }
                        } catch (uploadErr) {
                          if (uploadErr instanceof Error && uploadErr.name === 'AbortError') throw uploadErr;
                        }

                        if (!doc.fileBase64 && rawFile.size <= 10 * 1024 * 1024) {
                          doc.fileBase64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => {
                              const r = String(reader.result || '');
                              resolve(r.includes(',') ? r.split(',')[1] : r);
                            };
                            reader.onerror = reject;
                            reader.readAsDataURL(rawFile);
                          });
                        }
                      }
                      return doc;
                    })
                  );

                  const res = await executeAudit(
                    {
                      orgId: selectedTenant.id,
                      orgSlug: selectedTenant.org_slug,
                      legalEntityId: entities[0]?.id,
                      stockBookId: stockBooks[0]?.id,
                      auditType: payload.auditType,
                      sourceMode: payload.sourceMode,
                      referenceKey: payload.referenceKey,
                      documents: preparedDocuments
                    },
                    { signal: ac.signal }
                  );
                  if (ac.signal.aborted || res.cancelled) {
                    return;
                  }
                  const currentJob = bgJobsRef.current.find((j) => j.id === jobId);
                  const wasMinimized = Boolean(currentJob?.minimized);

                  if (res.success && res.run) {
                    setBanner({ ok: true, text: `Audit ${res.run.reference_key} completed (${res.run.overall_status}).` });
                    setAlerts((prev) => [
                      {
                        id: `local-${jobId}`,
                        alert_type: 'approval_pending',
                        severity: res.run!.overall_status === 'critical' ? 'critical' : 'info',
                        title: `Extraction Completed: ${res.run!.reference_key}`,
                        message: `${res.run!.overall_status.toUpperCase()} · Score ${Number(res.run!.audit_score || 0).toFixed(0)}%`,
                        run_id: res.run!.id,
                        read: !wasMinimized,
                        created_at: new Date().toISOString()
                      },
                      ...prev
                    ]);

                    if (wasMinimized) {
                      setBgJobs((prev) =>
                        prev.map((j) =>
                          j.id === jobId
                            ? { ...j, status: 'completed', finishedAt: Date.now(), run: res.run }
                            : j
                        )
                      );
                      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                        new Notification(`Audit Ready: ${res.run.reference_key}`, {
                          body: `${res.run.overall_status.toUpperCase()} · Score ${Number(res.run.audit_score || 0).toFixed(0)}%`
                        });
                      }
                      await loadOrgWorkspace(selectedTenant);
                    } else {
                      setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
                      setActiveTab('dashboard');
                      setSelectedRunDetail({
                        run: res.run,
                        documents: res.documents || [],
                        effectiveDocuments: res.documents || [],
                        checks: res.checks || [],
                        exceptions: res.exceptions || [],
                        approvals: [],
                        gst: []
                      });
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      await Promise.all([loadOrgWorkspace(selectedTenant), openRunDetail(res.run.id)]);
                    }
                  } else {
                    const errMsg = res.error || 'Audit execution failed.';
                    setBanner({ ok: false, text: errMsg });
                    setLatestSubmitError({ flow: payload.auditType, message: errMsg });
                    if (wasMinimized) {
                      setBgJobs((prev) =>
                        prev.map((j) =>
                          j.id === jobId
                            ? { ...j, status: 'failed', finishedAt: Date.now(), error: errMsg }
                            : j
                        )
                      );
                      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                        new Notification(`Audit Failed: ${label}`, { body: errMsg });
                      }
                    } else {
                      setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
                    }
                    if (res.held) {
                      await loadOrgWorkspace(selectedTenant);
                    }
                  }
                } finally {
                  jobControllersRef.current.delete(jobId);
                }
              })();
            }}
          />
        ) : activeTab === 'exceptions' ? (
          <AuditExceptionsView
            exceptions={exceptions}
            runs={runs}
            onOpenRun={openRunDetail}
            onResolveException={async (payload) => {
              if (!selectedTenant) return;
              const res = await resolveAuditException({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                ...payload
              });
              if (res.success) {
                const count = payload.exceptionIds?.length || 1;
                setBanner({ ok: true, text: count > 1 ? `Updated ${count} exceptions.` : 'Exception updated.' });
                await loadOrgWorkspace(selectedTenant);
              } else {
                setBanner({ ok: false, text: res.error || 'Failed to update exception.' });
              }
            }}
          />
        ) : activeTab === 'audits' ? (
          <AuditHistoryAnalyticsView runs={filteredRunsByGlobalSearch} onSelectRun={openRunDetail} />
        ) : activeTab === 'gst' ? (
          <AuditGstView
            planTier={profile?.plan_tier || 'growth'}
            savedHistory={gstHistory}
            savedPeriods={gstPeriods}
            onOpenRun={openRunDetail}
            onRefreshHistory={async (filters) => {
              if (!selectedTenant) return;
              const res = await fetchAuditGstHistory({
                orgId: selectedTenant.id,
                orgSlug: selectedTenant.org_slug,
                ...filters
              });
              if (res.success) {
                setGstHistory(res.records || []);
                setGstPeriods(res.periods || []);
              }
            }}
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
        ) : activeTab === 'whatsapp' && profile && selectedTenant ? (
          <AuditWhatsappSection
            orgId={selectedTenant.id}
            orgSlug={selectedTenant.org_slug}
            planTier={profile.plan_tier}
          />
        ) : activeTab === 'rules' && profile && selectedTenant ? (
          <AuditRulesSetupView
            orgSlug={selectedTenant.org_slug}
            p3Provisioned={selectedTenant.p3_provisioned}
            entities={entities}
            stockBooks={stockBooks}
            profile={profile}
            quota={quota}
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
                return { ok: true };
              } else {
                const err = res.error || 'Failed to save rules.';
                setBanner({ ok: false, text: err });
                return { ok: false, error: err };
              }
            }}
          />
        ) : (
          <div className="liquid-glass rounded-xl p-8 text-center text-xs text-slate-400">
            Select or create an organization first to load P3 Audit Checker.
          </div>
        )}
      </main>

      <AuditExtractionMonitor
        jobs={bgJobs}
        nowMs={jobNowMs}
        onMinimize={(jobId) =>
          setBgJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, minimized: true } : j)))
        }
        onExpand={(jobId) =>
          setBgJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, minimized: false } : j)))
        }
        onCancel={(jobId) => {
          const ctrl = jobControllersRef.current.get(jobId);
          ctrl?.abort();
          jobControllersRef.current.delete(jobId);
          setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
          setBanner({ ok: false, text: 'Audit extraction cancelled — token processing stopped.' });
        }}
        onOpenRun={async (runId, jobId) => {
          setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
          setActiveTab('dashboard');
          await openRunDetail(runId);
        }}
        onRetryFlow={(flow, jobId) => {
          setBgJobs((prev) => prev.filter((j) => j.id !== jobId));
          setSelectedRunDetail(null);
          setActiveTab(flow);
        }}
        onDismiss={(jobId) => setBgJobs((prev) => prev.filter((j) => j.id !== jobId))}
      />
    </div>
  );
};
