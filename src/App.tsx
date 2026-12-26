import React, { useState, useEffect } from 'react';
import { 
  LiquidBackground 
} from './components/LiquidBackground';
import { 
  Navbar 
} from './components/Navbar';
import { 
  Sidebar 
} from './components/Sidebar';
import { 
  CRRHeaderMetrics 
} from './components/CRRHeaderMetrics';
import { 
  ReorderPipelineView 
} from './components/ReorderPipelineView';
import { 
  CustomerDirectoryView 
} from './components/CustomerDirectoryView';
import { 
  GoogleSheetsManager 
} from './components/GoogleSheetsManager';
import { 
  QuotationManager 
} from './components/QuotationManager';
import { 
  OnboardingModal 
} from './components/OnboardingModal';
import { UploadIssues } from './components/UploadIssues';
import type { UploadIssue } from '../shared/uploadIssues.mjs';
import { 
  RateInputModal 
} from './components/RateInputModal';
import { 
  IntegrationsModal 
} from './components/IntegrationsModal';
import {
  HelpModal
} from './components/HelpModal';
import {
  TenantTablesManager
} from './components/TenantTablesManager';
import { P2CustomerCareShell } from './components/customerCare/P2CustomerCareShell';
import { P2OrgOnboardingView } from './components/customerCare/P2OrgOnboardingView';
import { CcOrganisation, P2Tab } from './types/customerCare';
import { fetchMyP2Organisations } from './lib/customerCareApi';

import { 
  PlanTier, 
  ReorderCycleItem, 
  CustomerHistory, 
  Quotation, 
  SheetConfig, 
  OnboardingData,
  OutreachStage,
  OutreachRecord,
  TenantOrganization
} from './types';
import { 
  INITIAL_SHEETS_CONFIG, 
  MOCK_REORDER_CYCLES, 
  MOCK_CUSTOMERS, 
  MOCK_QUOTATIONS 
} from './lib/mockData';
import {
  provisionOrgTablesInSupabase,
  fetchTenantRegistryFromSupabase,
  sanitizeOrgSlug,
  triggerDirectCrrIngest,
  triggerDirectCrrPredict,
  fetchOrgLiveDashboardData,
  startCrrOutreach,
  fetchCrrOutreach,
  retryCrrOutreach,
  transitionCrrPipelineStage,
  fetchCrrQuotations,
  createCrrQuotation,
  sendCrrQuotation,
  acceptCrrQuotation,
  OrderPreviewRow
} from './lib/supabase';
import { saveSheetPayload, loadAllSheetPayloads, deleteSheetPayload } from './lib/sheetPayloadCache';
import { useCrrTheme } from './lib/theme';
import { CheckCircle2, ArrowRight } from 'lucide-react';

const PAGES = {
  pipeline: { title: 'Reorder pipeline', subtitle: 'Who is due to reorder, and what to send them.' },
  customers: { title: 'Customers', subtitle: 'Buying patterns and account health.' },
  quotes: { title: 'Quotations', subtitle: 'Create, send and track customer quotes.' },
  sheets: { title: 'Data sources', subtitle: 'Connect Google Sheets or upload order files.' },
  tenants: { title: 'Organizations', subtitle: 'Company workspaces and their database tables.' }
};

export const App: React.FC = () => {
  // Plan Tier State (Basic, Growth, Enterprise, Free)
  const [plan, setPlan] = useState<PlanTier>('growth');
  const { theme, toggleTheme } = useCrrTheme();
  const [activeTab, setActiveTab] = useState<'pipeline' | 'customers' | 'sheets' | 'quotes' | 'tenants'>('sheets');
  const [activeModule, setActiveModule] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.has('meta_oauth') || params.has('ig_oauth') ? 'm1_p2' : 'm1_p1';
    } catch {
      return 'm1_p1';
    }
  });
  const [activeP2Tab, setActiveP2Tab] = useState<P2Tab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.has('meta_oauth') || params.has('ig_oauth') ? 'settings' : 'overview';
    } catch {
      return 'overview';
    }
  });
  const [p2Orgs, setP2Orgs] = useState<CcOrganisation[]>([]);
  const [activeP2OrgId, setActiveP2OrgId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const orgFromUrl = params.get('organisationId');
      if (params.has('meta_oauth') && orgFromUrl) {
        return orgFromUrl;
      }
      return localStorage.getItem('p2_active_org_id') || '';
    } catch {
      return '';
    }
  });
  const [p2OrgsLoading, setP2OrgsLoading] = useState<boolean>(false);
  const [p2OrgsError, setP2OrgsError] = useState<string | null>(null);
  const [isAddingP2Org, setIsAddingP2Org] = useState<boolean>(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  // Core Data State (Real data only — no dummy/mock data)
  const [sheets, setSheets] = useState<SheetConfig[]>(() => {
    const saved = localStorage.getItem('crr_sheets');
    return saved ? JSON.parse(saved) : [];
  });

  const [reorderCycles, setReorderCycles] = useState<ReorderCycleItem[]>([]);
  const [customers, setCustomers] = useState<CustomerHistory[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [outreachByCustomer, setOutreachByCustomer] = useState<Record<string, OutreachRecord[]>>({});
  const [ordersInDbCount, setOrdersInDbCount] = useState<number>(0);
  const [ordersPreview, setOrdersPreview] = useState<OrderPreviewRow[]>([]);

  const [orgName, setOrgName] = useState<string>(() => {
    return localStorage.getItem('crr_org_name') || '';
  });

  const [activeOrgSlug, setActiveOrgSlug] = useState<string>(() => {
    return localStorage.getItem('crr_org_slug') || '';
  });

  const [tenants, setTenants] = useState<TenantOrganization[]>(() => {
    const saved = localStorage.getItem('crr_tenants');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    if (activeModule !== 'm1_p2') return;
    let cancelled = false;
    const loadP2Orgs = async () => {
      setP2OrgsLoading(true);
      setP2OrgsError(null);
      try {
        const orgs = await fetchMyP2Organisations();
        if (cancelled) return;
        setP2Orgs(orgs);
        const legacyTenantId = (tenants.find((t) => t.orgSlug === activeOrgSlug) || tenants[0])?.id || '';
        let storedId = '';
        try {
          storedId = localStorage.getItem('p2_active_org_id') || '';
        } catch {
          storedId = '';
        }
        const aidSynceOrgId =
          orgs.find((o) => o.company_name?.toLowerCase().includes('aidsynce'))?.id || '';
        const chosenId =
          (storedId && orgs.some((o) => o.id === storedId) ? storedId : '') ||
          aidSynceOrgId ||
          (legacyTenantId && orgs.some((o) => o.id === legacyTenantId) ? legacyTenantId : '') ||
          orgs[0]?.id ||
          legacyTenantId;
        setActiveP2OrgId(chosenId);
        try {
          if (chosenId) {
            localStorage.setItem('p2_active_org_id', chosenId);
          }
        } catch {
          // ignore storage errors
        }
      } catch (err) {
        if (cancelled) return;
        setP2OrgsError(err instanceof Error ? err.message : 'Failed to load organisations');
      } finally {
        if (!cancelled) {
          setP2OrgsLoading(false);
        }
      }
    };
    loadP2Orgs();
    return () => {
      cancelled = true;
    };
  }, [activeModule, tenants, activeOrgSlug]);

  // Integrations state
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState<string>(() => {
    return localStorage.getItem('crr_n8n_webhook') || 'https://automation.yourdomain.com/webhook/crr-sync-sheets';
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isPredicting, setIsPredicting] = useState<boolean>(false);
  const [predictionBanner, setPredictionBanner] = useState<{ success: boolean; message: string } | null>(null);
  const [uploadIssues, setUploadIssues] = useState<UploadIssue[]>([]);

  // Modals
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [isIntegrationsOpen, setIsIntegrationsOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [rateModalItem, setRateModalItem] = useState<ReorderCycleItem | null>(null);

  // Load real organizations & live Supabase data on mount
  useEffect(() => {
    const hasCompleted = localStorage.getItem('has_completed_crr_setup');
    if (!hasCompleted) {
      setIsOnboardingOpen(true);
    }

    (async () => {
      // Hydrate any uploaded file rows/PDFs from IndexedDB first
      const cachedPayloads = await loadAllSheetPayloads();
      if (Object.keys(cachedPayloads).length > 0) {
        setSheets(prev =>
          prev.map(s => (cachedPayloads[s.id] ? { ...s, ...cachedPayloads[s.id] } : s))
        );
      }

      let remoteTenants: TenantOrganization[] = [];
      try {
        remoteTenants = await fetchTenantRegistryFromSupabase();
      } catch (err: any) {
        setPredictionBanner({ success: false, message: err?.message || 'Could not reach the database.' });
      }
      if (remoteTenants.length > 0) {
        setTenants(remoteTenants);
        const currentSlug = localStorage.getItem('crr_org_slug');
        const matched = remoteTenants.find(t => t.orgSlug === currentSlug) || remoteTenants[0];
        if (matched) {
          setOrgName(matched.orgName);
          setActiveOrgSlug(matched.orgSlug);
          const live = await fetchOrgLiveDashboardData(matched.id, matched.orgSlug);
          if (live) {
            setCustomers(live.customers);
            setReorderCycles(live.predictions);
            setOrdersInDbCount(live.ordersCount);
            setOrdersPreview(live.ordersPreview);
            loadOutreachForCycles(matched.orgSlug, live.predictions);
            if (live.sheets.length > 0) {
              setSheets(prev => (prev.some(s => s.parsedRows || s.fileBase64) ? prev : live.sheets));
            }
            if (live.predictions.length > 0) {
              setActiveTab('pipeline');
            }
          }
        }
      }
    })();
  }, []);

  const loadQuotationsFromServer = async (slug: string) => {
    if (!slug) {
      setQuotations([]);
      return;
    }
    const res = await fetchCrrQuotations({ orgSlug: slug });
    if (res.success) {
      setQuotations(res.quotations);
    }
  };

  const loadOutreachForCycles = async (slug: string, cycles: ReorderCycleItem[]) => {
    if (!slug || cycles.length === 0) return;
    const uniqueCustomerIds = Array.from(new Set(cycles.map(c => c.customerId).filter(Boolean)));
    const nextEntries: Record<string, OutreachRecord[]> = {};
    for (let i = 0; i < uniqueCustomerIds.length; i += 10) {
      const batch = uniqueCustomerIds.slice(i, i + 10);
      const results = await Promise.allSettled(
        batch.map(async (customerId) => {
          const res = await fetchCrrOutreach({ orgSlug: slug, customerId });
          return { customerId, res };
        })
      );
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.res.success) {
          nextEntries[r.value.customerId] = r.value.res.rows;
        }
      }
    }
    if (Object.keys(nextEntries).length > 0) {
      setOutreachByCustomer(prev => ({ ...prev, ...nextEntries }));
    }
  };

  const refreshPipelineFromServer = async (overrideOrgId?: string, overrideSlug?: string) => {
    const targetSlug = overrideSlug || activeOrgSlug;
    if (!targetSlug) return;
    const activeTenant = tenants.find(t => t.orgSlug === targetSlug);
    const resolvedId = overrideOrgId || activeTenant?.id;
    if (resolvedId) {
      const live = await fetchOrgLiveDashboardData(resolvedId, targetSlug);
      if (live) {
        setCustomers(live.customers);
        setReorderCycles(live.predictions);
        setOrdersInDbCount(live.ordersCount);
        setOrdersPreview(live.ordersPreview);
        await loadOutreachForCycles(targetSlug, live.predictions);
      }
    }
    await loadQuotationsFromServer(targetSlug);
  };

  // Load quotations when active org changes, and refresh data when the user returns to the tab
  useEffect(() => {
    setOutreachByCustomer({});
    setQuotations([]);
    if (!activeOrgSlug) return;
    loadQuotationsFromServer(activeOrgSlug);

    const activeTenant = tenants.find(t => t.orgSlug === activeOrgSlug);
    if (!activeTenant?.id) return;

    let lastRefresh = Date.now();
    const refreshOnReturn = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 30000) return;
      lastRefresh = Date.now();
      refreshPipelineFromServer(activeTenant.id, activeOrgSlug);
    };
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => document.removeEventListener('visibilitychange', refreshOnReturn);
  }, [activeOrgSlug, tenants]);

  // Keyboard shortcut listener: Ctrl+B or Cmd+B to toggle sidebar, Esc to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarOpen(prev => !prev);
      }
      if (e.key === 'Escape' && isSidebarOpen) {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSidebarOpen]);

  // Save metadata to localStorage & full file rows/PDFs to IndexedDB
  useEffect(() => {
    try {
      const compactSheets = sheets.map(({ fileBase64, parsedRows, ...rest }) => rest);
      localStorage.setItem('crr_sheets', JSON.stringify(compactSheets));
    } catch {
      // Ignore storage quota errors
    }
    sheets.forEach((s) => {
      if (s.parsedRows?.length || s.fileBase64) {
        saveSheetPayload(s.id, {
          parsedRows: s.parsedRows,
          parsedHeaders: s.parsedHeaders,
          fileBase64: s.fileBase64
        });
      }
    });
  }, [sheets]);

  useEffect(() => {
    localStorage.setItem('crr_reorder_cycles', JSON.stringify(reorderCycles));
  }, [reorderCycles]);

  useEffect(() => {
    localStorage.setItem('crr_tenants', JSON.stringify(tenants));
  }, [tenants]);

  const handleRefreshTenants = async () => {
    try {
      const remoteTenants = await fetchTenantRegistryFromSupabase();
      if (remoteTenants.length > 0) setTenants(remoteTenants);
    } catch (err: any) {
      setPredictionBanner({ success: false, message: err?.message || 'Could not reach the database.' });
    }
  };

  // Complete Onboarding Callback (auto-provisions dedicated tables in Supabase!)
  const handleCompleteOnboarding = async (data: OnboardingData) => {
    const slug = sanitizeOrgSlug(data.orgSlug || data.orgName);
    setSheets(data.sheets);
    setN8nWebhookUrl(data.n8nWebhookUrl);
    setOrgName(data.orgName);
    setActiveOrgSlug(slug);
    localStorage.setItem('has_completed_crr_setup', 'true');
    localStorage.setItem('crr_n8n_webhook', data.n8nWebhookUrl);
    localStorage.setItem('crr_org_name', data.orgName);
    localStorage.setItem('crr_org_slug', slug);

    // Provision dedicated org tables (orders, predictions, outreach) + save sheets to crr_sheets_config
    const res = await provisionOrgTablesInSupabase({
      orgName: data.orgName,
      orgSlug: slug,
      industry: data.industry,
      currency: data.currency,
      predictionWindowDays: data.predictionWindowDays,
      salesRep: data.primarySalesContact,
      salesEmail: data.salesEmail,
      n8nWebhookUrl: data.n8nWebhookUrl,
      sheets: data.sheets,
      touchpoints: data.touchpoints
    });

    setTenants(prev => {
      const exists = prev.some(t => t.orgSlug === res.tenant.orgSlug);
      if (exists) {
        return prev.map(t => t.orgSlug === res.tenant.orgSlug ? res.tenant : t);
      }
      return [res.tenant, ...prev];
    });

    // If user uploaded files or pasted sheet URLs, ingest them directly to Supabase now
    if (data.sheets.length > 0 && res.tenant.provisionedInSupabase) {
      const ingestRes = await handleTriggerSheetSync(undefined, res.tenant.id, slug, data.orgName, data.sheets);
      setPredictionBanner(ingestRes);
      setActiveTab(ingestRes.success ? 'customers' : 'sheets');
    } else {
      setPredictionBanner({
        success: res.success,
        message: res.message
      });
      setActiveTab('sheets');
    }

    setIsOnboardingOpen(false);
  };

  // Stage Advancement in Pipeline
  const handleAdvanceStage = async (
    id: string,
    nextStage: OutreachStage
  ): Promise<{ success: boolean; error?: string }> => {
    const target = reorderCycles.find(item => item.id === id);
    if (!target) {
      return { success: false, error: 'Pipeline card not found.' };
    }

    const res = await transitionCrrPipelineStage({
      orgSlug: activeOrgSlug,
      predictionId: id,
      fromStage: target.stage,
      toStage: nextStage
    });

    if (res.status === 409) {
      await refreshPipelineFromServer();
      const notice = 'This card was updated by someone else';
      setPredictionBanner({ success: false, message: notice });
      return { success: false, error: notice };
    }

    if (!res.success) {
      const errMsg = res.error || 'Failed to update pipeline stage.';
      setPredictionBanner({ success: false, message: errMsg });
      return { success: false, error: errMsg };
    }

    setReorderCycles(prev => prev.map(item => (
      item.id === id ? { ...item, stage: res.stage || nextStage } : item
    )));
    return { success: true };
  };

  // Start Day 0 Outreach Sequence
  const handleSimulateOutreach = async (
    id: string
  ): Promise<{ success: boolean; error?: string }> => {
    const target = reorderCycles.find(item => item.id === id);
    if (!target) {
      return { success: false, error: 'Pipeline card not found.' };
    }

    const res = await startCrrOutreach({
      orgSlug: activeOrgSlug,
      predictionId: id
    });

    if (!res.success) {
      const errMsg = res.error || 'Failed to trigger Day 0 outreach sequence.';
      setPredictionBanner({ success: false, message: errMsg });
      return { success: false, error: errMsg };
    }

    if (res.stage) {
      setReorderCycles(prev => prev.map(item => (
        item.id === id ? { ...item, stage: res.stage! } : item
      )));
    } else {
      await refreshPipelineFromServer();
    }

    if (res.outreach) {
      setOutreachByCustomer(prev => ({
        ...prev,
        [target.customerId]: [res.outreach!, ...(prev[target.customerId] || []).filter(r => r.id !== res.outreach!.id)]
      }));
    } else {
      const outreachRes = await fetchCrrOutreach({ orgSlug: activeOrgSlug, customerId: target.customerId });
      if (outreachRes.success) {
        setOutreachByCustomer(prev => ({ ...prev, [target.customerId]: outreachRes.rows }));
      }
    }

    return { success: true };
  };

  // Retry failed outreach row
  const handleRetryOutreach = async (
    outreachId: string,
    customerId: string
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await retryCrrOutreach({ orgSlug: activeOrgSlug, outreachId });
    if (!res.success) {
      const errMsg = res.error || 'Failed to retry outreach.';
      setPredictionBanner({ success: false, message: errMsg });
      return { success: false, error: errMsg };
    }
    const outreachRes = await fetchCrrOutreach({ orgSlug: activeOrgSlug, customerId });
    if (outreachRes.success) {
      setOutreachByCustomer(prev => ({ ...prev, [customerId]: outreachRes.rows }));
    }
    return { success: true };
  };

  // Rate submission from Salesperson modal
  const handleSubmitRate = async (
    id: string,
    confirmedRate: number,
    validityDays: number,
    channel: 'whatsapp' | 'email' | 'both'
  ): Promise<{ success: boolean; error?: string }> => {
    const res = await createCrrQuotation({
      orgSlug: activeOrgSlug,
      predictionId: id,
      unitRate: confirmedRate,
      validityDays,
      channel
    });

    if (!res.success) {
      const errMsg = res.error || 'Failed to create quotation.';
      setPredictionBanner({ success: false, message: errMsg });
      return { success: false, error: errMsg };
    }

    if (res.quotation) {
      setQuotations(prev => [res.quotation!, ...prev.filter(q => q.id !== res.quotation!.id)]);
    }
    await loadQuotationsFromServer(activeOrgSlug);

    setReorderCycles(prev => prev.map(item => {
      if (item.id === id) {
        return {
          ...item,
          stage: res.stage || 'quote_sent',
          rateStatus: 'quote_dispatched',
          confirmedUnitRate: confirmedRate,
          quoteAmount: res.quotation?.total,
          quoteValidityDays: validityDays,
          currency: res.quotation?.currency || item.currency
        };
      }
      return item;
    }));

    setPredictionBanner({
      success: true,
      message: res.quotation?.quoteNumber
        ? `Quotation ${res.quotation.quoteNumber} created and dispatched.`
        : 'Quotation created and dispatched.'
    });
    return { success: true };
  };

  const handleSendQuotation = async (
    quotationId: string,
    channel: 'whatsapp' | 'email' | 'both'
  ): Promise<{ success: boolean; deliveryStatus?: string; error?: string }> => {
    const res = await sendCrrQuotation({ orgSlug: activeOrgSlug, quotationId, channel });
    if (!res.success) {
      const errMsg = res.error || 'Failed to resend quotation.';
      setPredictionBanner({ success: false, message: errMsg });
      return { success: false, error: errMsg };
    }
    await loadQuotationsFromServer(activeOrgSlug);
    setPredictionBanner({
      success: true,
      message: `Quotation sent${res.deliveryStatus ? ` (${res.deliveryStatus})` : ''}.`
    });
    return { success: true, deliveryStatus: res.deliveryStatus };
  };

  const handleAcceptQuotation = async (
    quotationId: string,
    poReference?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const activeTenant = tenants.find(t => t.orgSlug === activeOrgSlug);
    const targetQuote = quotations.find(q => q.id === quotationId);
    const acceptedBy =
      activeTenant?.salesEmail ||
      activeTenant?.salesRep ||
      targetQuote?.salesRep ||
      orgName ||
      'Sales Rep';

    const res = await acceptCrrQuotation({
      orgSlug: activeOrgSlug,
      quotationId,
      acceptedBy,
      poReference
    });

    if (!res.success) {
      const errMsg = res.error || 'Failed to accept quotation.';
      setPredictionBanner({ success: false, message: errMsg });
      return { success: false, error: errMsg };
    }

    if (res.quotation) {
      setQuotations(prev => prev.map(q => (q.id === quotationId ? res.quotation! : q)));
    }
    await loadQuotationsFromServer(activeOrgSlug);

    if (targetQuote?.customerId) {
      setReorderCycles(prev => prev.map(item => (
        item.customerId === targetQuote.customerId
          ? { ...item, stage: res.predictionStage || 'order_confirmed' }
          : item
      )));
    }

    setPredictionBanner({
      success: true,
      message: `Quotation ${targetQuote?.quoteNumber || ''} marked accepted.`
    });
    return { success: true };
  };

  // Navigate to existing Reorder cycle for a Customer
  const handleTriggerReorderForCustomer = (customerId: string) => {
    const existingCycle = reorderCycles.find(r => r.customerId === customerId);
    if (existingCycle) {
      setActiveTab('pipeline');
      return;
    }

    setPredictionBanner({
      success: false,
      message: 'Run prediction for this customer first'
    });
  };

  // Step 1: Ingest & Normalize Google Sheets / CSV / Excel / PDF into Supabase
  const handleTriggerSheetSync = async (
    sheetId?: string,
    overrideOrgId?: string,
    overrideOrgSlug?: string,
    overrideOrgName?: string,
    overrideSheets?: SheetConfig[]
  ): Promise<{ success: boolean; message: string }> => {
    setIsSyncing(true);
    setUploadIssues([]);
    try {
      const targetSlug = overrideOrgSlug || activeOrgSlug;
      const activeTenant = tenants.find(t => t.orgSlug === targetSlug);
      const sourceSheets = overrideSheets || sheets;
      const targetSheets = sheetId ? sourceSheets.filter(s => s.id === sheetId) : sourceSheets;

      const result = await triggerDirectCrrIngest({
        orgId: overrideOrgId || activeTenant?.id || '',
        orgSlug: targetSlug,
        orgName: overrideOrgName || orgName,
        industry: activeTenant?.industry || '',
        sheets: targetSheets
      });
      setUploadIssues(result.issues);
      const failed = new Set(result.failedSheetIds);
      const synced = new Set(targetSheets.map(s => s.id).filter(id => !failed.has(id)));

      if (result.success) {
        setSheets(prev =>
          prev.map(s =>
            synced.has(s.id)
              ? { ...s, status: 'connected', lastSyncedAt: 'Synced to Supabase' }
              : s
          )
        );
        const resolvedId = overrideOrgId || activeTenant?.id;
        if (resolvedId) {
          const live = await fetchOrgLiveDashboardData(resolvedId, targetSlug);
          if (live) {
            setCustomers(live.customers);
            setReorderCycles(live.predictions);
            setOrdersInDbCount(live.ordersCount);
            setOrdersPreview(live.ordersPreview);
            loadOutreachForCycles(targetSlug, live.predictions);
          }
        } else {
          setOrdersInDbCount(result.ordersUpserted || 0);
        }
        const parts = [`Synced ${result.ordersUpserted || 0} orders and ${result.customersCount || 0} customers.`];
        if (result.recordsUpserted) parts.push(`${result.recordsUpserted} reference rows saved.`);
        if (result.columnsAdded) parts.push(`${result.columnsAdded} new column(s) added to your database.`);
        const sr = result.skippedRows;
        if (sr?.noCustomer) parts.push(`${sr.noCustomer} total/blank rows skipped.`);
        if (sr?.noDate) parts.push(`${sr.noDate} row(s) have no readable date and are left out of predictions.`);
        if (result.warnings.length) parts.push(`Warning: ${result.warnings.join(' ')}`);
        if (failed.size) parts.push(`${failed.size} file(s) could not be imported.`);
        const needsLook = result.issues.some(i => i.severity !== 'info');
        if (needsLook) parts.push('See the upload report at the top of the page for what to fix.');
        else if (!result.warnings.length) parts.push('Next: run prediction.');
        return { success: !result.warnings.length && !failed.size, message: parts.join(' ') };
      }

      return {
        success: false,
        message: 'Nothing was imported. See the upload report at the top of the page for the reason and how to fix it.'
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Unexpected error during ingest.'
      };
    } finally {
      setIsSyncing(false);
    }
  };

  // Step 2: Universal Claude AI Prediction (All Customers or Single Customer)
  const handleRunPrediction = async (customerId?: string) => {
    setIsPredicting(true);
    setPredictionBanner(null);
    try {
      const activeTenant = tenants.find(t => t.orgSlug === activeOrgSlug);
      const result = await triggerDirectCrrPredict({
        orgId: activeTenant?.id || '',
        orgSlug: activeOrgSlug,
        orgName,
        industry: activeTenant?.industry || '',
        predictionWindowDays: 7,
        customerId
      });

      if (result.success) {
        if (activeTenant?.id) {
          const live = await fetchOrgLiveDashboardData(activeTenant.id, activeOrgSlug);
          if (live) {
            if (live.customers.length > 0) setCustomers(live.customers);
            if (live.predictions.length > 0) {
              setReorderCycles(live.predictions);
              loadOutreachForCycles(activeOrgSlug, live.predictions);
            }
          }
        }
        setPredictionBanner({
          success: true,
          message: `Updated predictions for ${result.predictionsUpserted || 0} customer(s).${
            result.customersWithoutPurchases
              ? ` ${result.customersWithoutPurchases} customer(s) have no purchases in your data, so there is nothing to predict for them yet.`
              : ''
          }${
            result.dataEndsOn && Date.now() - Date.parse(result.dataEndsOn) > 45 * 86400000
              ? ` Your order data ends on ${result.dataEndsOn}; upload newer orders for more accurate predictions.`
              : ''
          }`
        });
        setActiveTab('pipeline');
      } else {
        setPredictionBanner({
          success: false,
          message: result.error || 'Prediction failed.'
        });
      }
    } catch (err: any) {
      setPredictionBanner({
        success: false,
        message: err?.message || 'Unexpected error during prediction.'
      });
    } finally {
      setIsPredicting(false);
    }
  };

  const orgCurrency = tenants.find(t => t.orgSlug === activeOrgSlug)?.currency;

  const setupSteps = [
    { label: 'Set up your company', done: Boolean(activeOrgSlug), onClick: () => setIsOnboardingOpen(true) },
    { label: 'Add a sheet or file', done: sheets.length > 0 || ordersInDbCount > 0, onClick: () => setActiveTab('sheets') },
    { label: 'Sync your orders', done: ordersInDbCount > 0, onClick: () => setActiveTab('sheets') },
    { label: 'Run prediction', done: reorderCycles.length > 0, onClick: () => handleRunPrediction() }
  ];
  const setupIncomplete = setupSteps.some(step => !step.done);

  return (
    <div className="min-h-screen text-slate-100 lg:pl-60">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeTab={activeTab}
        onTabSelect={setActiveTab}
        activeP2Tab={activeP2Tab}
        onP2TabSelect={setActiveP2Tab}
        activeModule={activeModule}
        onModuleSelect={setActiveModule}
        plan={plan}
        onPlanChange={setPlan}
        onOpenOnboarding={() => setIsOnboardingOpen(true)}
        onOpenIntegrations={() => setIsIntegrationsOpen(true)}
        reorderCount={reorderCycles.length}
        customerCount={customers.length}
        sheetsCount={sheets.length}
        quoteCount={quotations.length}
        orgName={orgName}
        p2Orgs={p2Orgs}
        activeP2OrgId={activeP2OrgId}
        p2OrgsLoading={p2OrgsLoading}
        p2OrgsError={p2OrgsError}
        onP2OrgSelect={(id) => {
          setActiveP2OrgId(id);
          try {
            localStorage.setItem('p2_active_org_id', id);
          } catch {
            // ignore storage errors
          }
          setActiveP2Tab('overview');
          setIsAddingP2Org(false);
        }}
        onP2AddOrg={() => {
          setIsAddingP2Org(true);
        }}
      />

      <Navbar
        title={activeModule === 'm1_p2' ? 'Customer Care & Service Desk' : PAGES[activeTab].title}
        subtitle={activeModule === 'm1_p2' ? 'Support tickets, customers, knowledge base, renewals, and campaigns' : PAGES[activeTab].subtitle}
        theme={theme}
        onToggleTheme={toggleTheme}
        onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onRunPrediction={() => handleRunPrediction()}
        isPredicting={isPredicting}
        canPredict={ordersInDbCount > 0}
        showRunPrediction={activeModule !== 'm1_p2'}
      />

      <main className="max-w-[1400px] mx-auto px-4 lg:px-8 py-6 space-y-5">
        {activeModule === 'm1_p2' ? (
          isAddingP2Org ? (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsAddingP2Org(false)}
                  className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 border border-[var(--line)] hover:bg-[var(--raised)] hover:text-white transition-colors"
                >
                  Cancel
                </button>
              </div>
              <P2OrgOnboardingView
                onCompleted={async (org) => {
                  try {
                    const orgs = await fetchMyP2Organisations();
                    setP2Orgs(orgs);
                  } catch {
                    setP2Orgs((prev) => (prev.some((o) => o.id === org.id) ? prev : [org, ...prev]));
                  }
                  setActiveP2OrgId(org.id);
                  try {
                    localStorage.setItem('p2_active_org_id', org.id);
                  } catch {
                    // ignore storage errors
                  }
                  setActiveP2Tab('overview');
                  setIsAddingP2Org(false);
                }}
              />
            </div>
          ) : (
            <P2CustomerCareShell
              key={activeP2OrgId}
              organizationId={activeP2OrgId}
              activeTab={activeP2Tab}
              onTabSelect={setActiveP2Tab}
            />
          )
        ) : (
        <>
        {predictionBanner && (
          <div
            role="status"
            className={`p-3 rounded-xl border text-sm flex items-start justify-between gap-3 ${
              predictionBanner.success
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}
          >
            <span>{predictionBanner.message}</span>
            <button onClick={() => setPredictionBanner(null)} aria-label="Dismiss" className="px-1 opacity-70 hover:opacity-100">✕</button>
          </div>
        )}

        <UploadIssues issues={uploadIssues} onDismiss={() => setUploadIssues([])} />

        {setupIncomplete && (
          <div className="liquid-glass rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {setupSteps.map((step, i) => (
              <button
                key={step.label}
                type="button"
                onClick={step.onClick}
                className="btn-ghost !justify-start gap-3 px-3 py-2 text-sm text-left"
              >
                {step.done ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                ) : (
                  <span className="w-5 h-5 shrink-0 rounded-full border border-[var(--line-strong)] text-xs flex items-center justify-center">{i + 1}</span>
                )}
                <span className={step.done ? 'text-slate-400' : 'text-white'}>{step.label}</span>
                {!step.done && <ArrowRight className="w-3.5 h-3.5 ml-auto" />}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'pipeline' && (
          <>
            <CRRHeaderMetrics
              plan={plan}
              reorderCycles={reorderCycles}
              customers={customers}
              currency={orgCurrency}
              onOpenRateModal={setRateModalItem}
            />
            <ReorderPipelineView
              items={reorderCycles}
              outreachByCustomer={outreachByCustomer}
              orgCurrency={orgCurrency}
              onOpenRateModal={setRateModalItem}
              onSimulateOutreach={handleSimulateOutreach}
              onAdvanceStage={handleAdvanceStage}
              onRetryOutreach={handleRetryOutreach}
              onRefreshPipeline={() => refreshPipelineFromServer()}
              onRunPrediction={handleRunPrediction}
              isPredicting={isPredicting}
            />
          </>
        )}

        {activeTab === 'customers' && (
          <CustomerDirectoryView
            customers={customers}
            currency={orgCurrency}
            onTriggerReorderForCustomer={handleTriggerReorderForCustomer}
            onPredictCustomer={(cid) => handleRunPrediction(cid)}
            isPredicting={isPredicting}
          />
        )}

        {activeTab === 'sheets' && (
          <GoogleSheetsManager
            sheets={sheets}
            onUpdateSheet={(id, updates) => {
              setSheets(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
            }}
            onAddSheet={(newSheet) => {
              setSheets(prev => [...prev.filter(s => s.name !== newSheet.name), newSheet]);
            }}
            onDeleteSheet={(id) => {
              deleteSheetPayload(id);
              setSheets(prev => prev.filter(s => s.id !== id));
            }}
            onTriggerSync={handleTriggerSheetSync}
            onAutoIngest={(newFiles) => handleTriggerSheetSync(undefined, undefined, undefined, undefined, newFiles)}
            onStartPrediction={() => handleRunPrediction()}
            isSyncing={isSyncing}
            isPredicting={isPredicting}
            n8nWebhookUrl={n8nWebhookUrl}
            orgSlug={activeOrgSlug}
            ordersInDbCount={ordersInDbCount}
            customersInDbCount={customers.length}
            predictionsInDbCount={reorderCycles.length}
            ordersPreview={ordersPreview}
          />
        )}

        {activeTab === 'quotes' && (
          <QuotationManager
            quotations={quotations}
            onAcceptQuote={handleAcceptQuotation}
            onSendQuote={handleSendQuotation}
          />
        )}

        {activeTab === 'tenants' && (
          <TenantTablesManager
            tenants={tenants}
            activeOrgSlug={activeOrgSlug}
            onSelectTenant={async (tenant) => {
              setOrgName(tenant.orgName);
              setActiveOrgSlug(tenant.orgSlug);
              localStorage.setItem('crr_org_name', tenant.orgName);
              localStorage.setItem('crr_org_slug', tenant.orgSlug);
              setCustomers([]);
              setReorderCycles([]);
              setOrdersInDbCount(0);
              const live = await fetchOrgLiveDashboardData(tenant.id, tenant.orgSlug);
              if (live) {
                setCustomers(live.customers);
                setReorderCycles(live.predictions);
                setOrdersInDbCount(live.ordersCount);
                setSheets(live.sheets);
                loadOutreachForCycles(tenant.orgSlug, live.predictions);
              }
            }}
            onTenantProvisioned={(tenant) => {
              setTenants(prev => {
                const exists = prev.some(t => t.orgSlug === tenant.orgSlug);
                if (exists) {
                  return prev.map(t => t.orgSlug === tenant.orgSlug ? tenant : t);
                }
                return [tenant, ...prev];
              });
              setOrgName(tenant.orgName);
              setActiveOrgSlug(tenant.orgSlug);
              localStorage.setItem('crr_org_name', tenant.orgName);
              localStorage.setItem('crr_org_slug', tenant.orgSlug);
            }}
            onRefreshFromSupabase={handleRefreshTenants}
            onOpenIntegrations={() => setIsIntegrationsOpen(true)}
          />
        )}

        </>
        )}
      </main>

      {/* FIRST-TIME USER SETUP WIZARD MODAL */}
      <OnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => setIsOnboardingOpen(false)}
        onComplete={handleCompleteOnboarding}
        initialSheets={sheets}
      />

      {/* SALESPERSON RATE INPUT MODAL */}
      <RateInputModal
        item={rateModalItem}
        isOpen={Boolean(rateModalItem)}
        onClose={() => setRateModalItem(null)}
        currency={tenants.find(t => t.orgSlug === activeOrgSlug)?.currency}
        onSubmitRate={handleSubmitRate}
      />

      {/* N8N & SUPABASE INTEGRATIONS & SQL SCHEMA MODAL */}
      <IntegrationsModal
        isOpen={isIntegrationsOpen}
        onClose={() => setIsIntegrationsOpen(false)}
        n8nWebhookUrl={n8nWebhookUrl}
        onUpdateN8nUrl={(url) => {
          setN8nWebhookUrl(url);
          localStorage.setItem('crr_n8n_webhook', url);
        }}
      />

      {/* PLATFORM OVERVIEW HELP MODAL */}
      <HelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        onStartTour={() => {
          setIsHelpOpen(false);
          setIsOnboardingOpen(true);
        }}
        activeModule={activeModule}
      />

    </div>
  );
};

export default App;
