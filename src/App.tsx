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
  getStoredSupabaseConfig,
  getSupabaseClient,
  provisionOrgTablesInSupabase,
  fetchTenantRegistryFromSupabase,
  getOrgTableNames,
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
import { 
  RefreshCw, 
  Layers, 
  FileSpreadsheet, 
  Users, 
  FileText, 
  Sparkles, 
  HelpCircle,
  ExternalLink,
  Flame,
  Workflow,
  Zap,
  ArrowRight,
  Menu,
  Building2,
  CheckCircle2
} from 'lucide-react';

const RECEIVABLES_RECOVERY_URL = 'https://scale-pods-receivables-recovery-saa.vercel.app/';

export const App: React.FC = () => {
  // Plan Tier State (Basic, Growth, Enterprise, Free)
  const [plan, setPlan] = useState<PlanTier>('growth');
  const [activeModule, setActiveModule] = useState<string>('m1_p1');
  const [activeTab, setActiveTab] = useState<'pipeline' | 'customers' | 'sheets' | 'quotes' | 'tenants'>('sheets');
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

  // Integrations state
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState<string>(() => {
    return localStorage.getItem('crr_n8n_webhook') || 'https://automation.yourdomain.com/webhook/crr-sync-sheets';
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isPredicting, setIsPredicting] = useState<boolean>(false);
  const [predictionBanner, setPredictionBanner] = useState<{ success: boolean; message: string } | null>(null);
  const [mappingConfirm, setMappingConfirm] = useState<{
    warning: { source: string; mapping: Record<string, any>; missing: string[] };
    retryArgs: {
      sheetId?: string;
      overrideOrgId?: string;
      overrideOrgSlug?: string;
      overrideOrgName?: string;
      overrideSheets?: SheetConfig[];
    };
  } | null>(null);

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

      const remoteTenants = await fetchTenantRegistryFromSupabase();
      if (remoteTenants && remoteTenants.length > 0) {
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

  // Load quotations when active org changes & subscribe to Supabase Realtime
  useEffect(() => {
    setOutreachByCustomer({});
    setQuotations([]);
    if (!activeOrgSlug) return;
    loadQuotationsFromServer(activeOrgSlug);

    const activeTenant = tenants.find(t => t.orgSlug === activeOrgSlug);
    const client = getSupabaseClient();
    if (!client || !activeTenant?.id || !String(activeTenant.id).match(/^[0-9a-f-]{36}$/i)) {
      return;
    }

    const tables = getOrgTableNames(activeOrgSlug);
    const channel = client
      .channel(`crr-live-${activeOrgSlug}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tables.predictions },
        () => {
          refreshPipelineFromServer(activeTenant.id, activeOrgSlug);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: tables.outreach },
        () => {
          refreshPipelineFromServer(activeTenant.id, activeOrgSlug);
        }
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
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
    const remoteTenants = await fetchTenantRegistryFromSupabase();
    if (remoteTenants && remoteTenants.length > 0) {
      setTenants(remoteTenants);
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
    overrideSheets?: SheetConfig[],
    force?: boolean
  ): Promise<{ success: boolean; message: string }> => {
    setIsSyncing(true);
    setMappingConfirm(null);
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
        sheets: targetSheets,
        force
      });

      if (result.needsConfirmation && result.mappingWarning) {
        setMappingConfirm({
          warning: result.mappingWarning,
          retryArgs: { sheetId, overrideOrgId, overrideOrgSlug, overrideOrgName, overrideSheets }
        });
        return {
          success: false,
          message: `Mapping confirmation needed for "${result.mappingWarning.source}" (missing: ${result.mappingWarning.missing.join(', ')}).`
        };
      }

      if (result.success) {
        setSheets(prev =>
          prev.map(s =>
            !sheetId || s.id === sheetId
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
        const sr = result.skippedRows;
        const skippedMsg = sr
          ? ` Skipped rows — no customer: ${sr.noCustomer}, no date: ${sr.noDate}, zero qty: ${sr.zeroQty}.`
          : '';
        return {
          success: true,
          message: `Synced ${result.ordersUpserted || 0} orders & ${result.customersCount || 0} customers into Supabase!${skippedMsg} Now click "2. Start Prediction".`
        };
      }

      return {
        success: false,
        message: result.error || 'Ingest failed. Check file/sheet sharing and ANTHROPIC_API_KEY.'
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
          message: `Claude AI generated ${result.predictionsUpserted || 0} order & quantity prediction(s) in org_${activeOrgSlug}_predictions!`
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
      setTimeout(() => setPredictionBanner(null), 7000);
    }
  };

  const storedSupabase = getStoredSupabaseConfig();
  const supabaseConnected = Boolean(storedSupabase.url && storedSupabase.anonKey);
  const n8nConnected = Boolean(n8nWebhookUrl);

  return (
    <div className="min-h-screen text-slate-100 relative pb-16">
      
      {/* Liquid Glass Background */}
      <LiquidBackground />

      {/* Top Navbar */}
      <Navbar
        plan={plan}
        onPlanChange={setPlan}
        activeModule={activeModule}
        onModuleSelect={setActiveModule}
        onOpenOnboarding={() => setIsOnboardingOpen(true)}
        onOpenIntegrations={() => setIsIntegrationsOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        supabaseConnected={supabaseConnected}
        n8nConnected={n8nConnected}
        onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
        isSidebarOpen={isSidebarOpen}
      />

      {/* Sliding Liquid Glass Sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeTab={activeTab}
        onTabSelect={setActiveTab}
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
        tenantCount={tenants.length}
        orgName={orgName}
      />

      {/* Main Content Area */}
      <main className="relative z-10 max-w-7xl mx-auto px-4 lg:px-8 pt-6 space-y-6">
        
        {/* Module Sub-Header & Status Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 liquid-glass p-5 rounded-3xl border border-white/10 shadow-glass">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsSidebarOpen(true)}
                className="lg:hidden min-w-[40px] min-h-[40px] p-2 rounded-lg liquid-glass-interactive text-cyan-300 mr-1 flex items-center justify-center"
                title="Open Sidebar"
                aria-label="Open Sidebar"
              >
                <Menu className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-cyan-400/20 text-cyan-300 border border-cyan-400/30">
                MODULE 1 • P1
              </span>
              <h1 className="text-xl md:text-2xl font-black text-white tracking-tight">
                Customer Reorder & Quotation Engine
              </h1>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Predict each client’s replenishment cycle, launch multi-touchpoint reorder outreach (Email, WhatsApp, AI voice), alert sales reps for spot rates, and auto-dispatch instant quotations.
            </p>
          </div>

          {/* Quick Setup / Reconfigure Action Button */}
          <div className="flex items-center gap-2.5">
            {/* <button
              onClick={() => setIsSidebarOpen(true)}
              className="hidden sm:flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-2xl text-xs font-semibold liquid-glass-interactive text-slate-300 border border-white/15 hover:text-white"
              title="Open Navigation Sidebar (Ctrl+B)"
            >
              <Menu className="w-3.5 h-3.5 text-cyan-400" />
              <span>Sidebar Navigator</span>
              <kbd className="text-xs font-mono px-1.5 py-0.5 rounded bg-white/10 text-slate-300 border border-white/10">Ctrl+B</kbd>
            </button> */}

            <button
              onClick={() => setIsOnboardingOpen(true)}
              className="flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-2xl text-xs font-semibold glass-btn-primary"
              title="First time setup wizard for Google Sheets & Column descriptions"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Google Sheets & Columns</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Step-by-Step Guided User Journey Bar */}
        <div className="p-4 rounded-2xl liquid-glass border border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Step 1: Org */}
          <div
            onClick={() => setIsOnboardingOpen(true)}
            className="cursor-pointer p-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-cyan-400/40 transition-all flex items-center gap-3"
          >
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
              activeOrgSlug ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
            }`}>
              {activeOrgSlug ? <CheckCircle2 className="w-4 h-4" /> : '1'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">1. Organization Setup</p>
              <p className="text-xs text-slate-400 truncate">{orgName || 'Click to set up company'}</p>
            </div>
          </div>

          {/* Step 2: Upload / Connect Data */}
          <div
            onClick={() => setActiveTab('sheets')}
            className="cursor-pointer p-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-cyan-400/40 transition-all flex items-center gap-3"
          >
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
              sheets.length > 0 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
            }`}>
              {sheets.length > 0 ? <CheckCircle2 className="w-4 h-4" /> : '2'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">2. Upload Data Sources</p>
              <p className="text-xs text-slate-400 truncate">{sheets.length} sheet(s) / file(s) added</p>
            </div>
          </div>

          {/* Step 3: Sync to Supabase */}
          <div
            className="text-left p-3 rounded-xl bg-white/[0.03] border border-white/10 transition-all flex items-center gap-3 pointer-events-none cursor-default"
          >
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
              ordersInDbCount > 0 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
            }`}>
              {isSyncing ? <RefreshCw className="w-4 h-4 animate-spin" /> : ordersInDbCount > 0 ? <CheckCircle2 className="w-4 h-4" /> : '3'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">3. Sync to Supabase</p>
              <p className="text-xs text-cyan-300 truncate">
                {isSyncing ? 'Syncing via Claude...' : ordersInDbCount > 0 ? `${ordersInDbCount} orders in Supabase ✓` : 'Click to sync uploaded data'}
              </p>
            </div>
          </div>

          {/* Step 4: Start Prediction */}
          <div
            className="text-left p-3 rounded-xl bg-gradient-to-r from-cyan-500/15 to-purple-500/15 border border-cyan-400/30 transition-all flex items-center gap-3 pointer-events-none cursor-default"
          >
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
              reorderCycles.length > 0 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
            }`}>
              {isPredicting ? <Sparkles className="w-4 h-4 animate-spin" /> : reorderCycles.length > 0 ? <CheckCircle2 className="w-4 h-4" /> : '4'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">4. Start AI Prediction</p>
              <p className="text-xs text-purple-300 truncate">
                {isPredicting ? 'Predicting patterns...' : reorderCycles.length > 0 ? `${reorderCycles.length} predictions ready ✓` : 'Click to predict orders & qty'}
              </p>
            </div>
          </div>
        </div>

        {/* Header Metric Cards */}
        <CRRHeaderMetrics
          plan={plan}
          reorderCycles={reorderCycles}
          customers={customers}
          onOpenRateModal={setRateModalItem}
        />

        {/* Tab Navigation Navigation Strip */}
        <div className="flex items-center gap-2 border-b border-white/10 pb-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab('pipeline')}
            className={`min-h-[40px] flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === 'pipeline'
                ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 text-cyan-300 border border-cyan-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reorder Pipeline & Touchpoints</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-300 font-bold">
              {reorderCycles.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('customers')}
            className={`min-h-[40px] flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === 'customers'
                ? 'bg-gradient-to-r from-purple-500/20 to-pink-500/20 text-purple-300 border border-purple-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-purple-400" />
            <span>Customer Intelligence & Cadence</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-purple-400/20 text-purple-300 font-bold">
              {customers.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('sheets')}
            className={`min-h-[40px] flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === 'sheets'
                ? 'bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 text-emerald-300 border border-emerald-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Connected Google Sheets ({sheets.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('quotes')}
            className={`min-h-[40px] flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === 'quotes'
                ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/20 text-amber-300 border border-amber-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>Quotations & Delivery</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-bold">
              {quotations.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('tenants')}
            className={`min-h-[40px] flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === 'tenants'
                ? 'bg-gradient-to-r from-purple-500/20 to-cyan-500/20 text-cyan-300 border border-cyan-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 text-cyan-400" />
            <span>Organizations</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-300 font-bold">
              {tenants.length}
            </span>
          </button>
        </div>

        {/* Prediction Status Banner */}
        {predictionBanner && (
          <div className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 animate-in fade-in ${
            predictionBanner.success
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
          }`}>
            <span className="font-medium">{predictionBanner.message}</span>
            <button onClick={() => setPredictionBanner(null)} className="min-w-[32px] min-h-[32px] text-xs opacity-70 hover:opacity-100">✕</button>
          </div>
        )}

        {/* Tab Page Header */}
        <div className="flex flex-col gap-1 px-1">
          <h2 className="page-title">
            {activeTab === 'pipeline' && 'Reorder Pipeline'}
            {activeTab === 'customers' && 'Customer Intelligence'}
            {activeTab === 'sheets' && 'Google Sheets Hub'}
            {activeTab === 'quotes' && 'Commercial Quotes'}
            {activeTab === 'tenants' && 'Organizations'}
          </h2>
          <p className="helper-text">
            {activeTab === 'pipeline' && 'See which customers are due to reorder and send them a quote.'}
            {activeTab === 'customers' && 'Review customer profiles, retention risk, and historical buying patterns.'}
            {activeTab === 'sheets' && 'Connect Google Sheets or upload order files and sync them to Supabase.'}
            {activeTab === 'quotes' && 'Create, dispatch, and track customer quotations and order approvals.'}
            {activeTab === 'tenants' && 'Manage company workspaces and provisioned Supabase database tables.'}
          </p>
        </div>

        {/* Tab Views */}
        {activeTab === 'pipeline' && (
          <ReorderPipelineView
            items={reorderCycles}
            outreachByCustomer={outreachByCustomer}
            orgCurrency={tenants.find(t => t.orgSlug === activeOrgSlug)?.currency}
            onOpenRateModal={setRateModalItem}
            onSimulateOutreach={handleSimulateOutreach}
            onAdvanceStage={handleAdvanceStage}
            onRetryOutreach={handleRetryOutreach}
            onRefreshPipeline={() => refreshPipelineFromServer()}
            onRunPrediction={handleRunPrediction}
            isPredicting={isPredicting}
          />
        )}

        {activeTab === 'customers' && (
          <CustomerDirectoryView
            customers={customers}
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

        {/* ScalePods Receivables Recovery Discovery Card (Doc Section 6 requirement) */}
        <div className="p-4 rounded-2xl liquid-glass border border-amber-500/25 bg-gradient-to-r from-amber-500/10 via-transparent to-purple-500/10 flex flex-col sm:flex-row items-center justify-between gap-4 mt-8">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/30">
              <Flame className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-white">ScalePods Receivables Recovery</h4>
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-semibold border border-amber-400/30">
                  Separate Product
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Automate aged debt collections, dispute resolution, and payment reconciliation with dedicated accounting integrations.
              </p>
            </div>
          </div>
          <a
            href={RECEIVABLES_RECOVERY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition-all"
          >
            <span>Open Receivables Recovery</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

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
      />

      {mappingConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-amber-500/30 bg-slate-900/95 p-6 text-slate-100 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-amber-300">
              Confirm Column Mapping — {mappingConfirm.warning.source}
            </h3>
            <div className="text-xs text-slate-300">
              <span className="font-semibold text-amber-200">Missing required fields: </span>
              {mappingConfirm.warning.missing.join(', ')}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-400 mb-1">Detected Mapping:</p>
              <pre className="max-h-60 overflow-auto rounded-xl bg-black/40 border border-white/10 p-3 text-xs text-cyan-200 whitespace-pre-wrap">
                {JSON.stringify(mappingConfirm.warning.mapping, null, 2)}
              </pre>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setMappingConfirm(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/10 text-slate-200 hover:bg-white/20 transition-all"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const args = mappingConfirm.retryArgs;
                  const res = await handleTriggerSheetSync(
                    args.sheetId,
                    args.overrideOrgId,
                    args.overrideOrgSlug,
                    args.overrideOrgName,
                    args.overrideSheets,
                    true
                  );
                  setPredictionBanner(res);
                }}
                disabled={isSyncing}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-all disabled:opacity-50"
              >
                Proceed anyway
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default App;
