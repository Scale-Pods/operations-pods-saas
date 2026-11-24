import React, { useState, useEffect } from 'react';
import { 
  LiquidBackground 
} from './components/LiquidBackground';
import { 
  Navbar 
} from './components/Navbar';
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
  PlanTier, 
  ReorderCycleItem, 
  CustomerHistory, 
  Quotation, 
  SheetConfig, 
  OnboardingData,
  OutreachStage 
} from './types';
import { 
  INITIAL_SHEETS_CONFIG, 
  MOCK_REORDER_CYCLES, 
  MOCK_CUSTOMERS, 
  MOCK_QUOTATIONS 
} from './lib/mockData';
import { getStoredSupabaseConfig } from './lib/supabase';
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
  ArrowRight
} from 'lucide-react';

export const App: React.FC = () => {
  // Plan Tier State (Basic, Growth, Enterprise, Free)
  const [plan, setPlan] = useState<PlanTier>('growth');
  const [activeModule, setActiveModule] = useState<string>('m1_p1');
  const [activeTab, setActiveTab] = useState<'pipeline' | 'customers' | 'sheets' | 'quotes'>('pipeline');

  // Core Data State
  const [sheets, setSheets] = useState<SheetConfig[]>(() => {
    const saved = localStorage.getItem('crr_sheets');
    return saved ? JSON.parse(saved) : INITIAL_SHEETS_CONFIG;
  });

  const [reorderCycles, setReorderCycles] = useState<ReorderCycleItem[]>(() => {
    const saved = localStorage.getItem('crr_reorder_cycles');
    return saved ? JSON.parse(saved) : MOCK_REORDER_CYCLES;
  });

  const [customers, setCustomers] = useState<CustomerHistory[]>(() => {
    const saved = localStorage.getItem('crr_customers');
    return saved ? JSON.parse(saved) : MOCK_CUSTOMERS;
  });

  const [quotations, setQuotations] = useState<Quotation[]>(() => {
    const saved = localStorage.getItem('crr_quotations');
    return saved ? JSON.parse(saved) : MOCK_QUOTATIONS;
  });

  // Integrations state
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState<string>(() => {
    return localStorage.getItem('crr_n8n_webhook') || 'https://automation.yourdomain.com/webhook/crr-sync-sheets';
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Modals
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [isIntegrationsOpen, setIsIntegrationsOpen] = useState<boolean>(false);
  const [rateModalItem, setRateModalItem] = useState<ReorderCycleItem | null>(null);

  // Check if first-time user on mount
  useEffect(() => {
    const hasCompleted = localStorage.getItem('has_completed_crr_setup');
    if (!hasCompleted) {
      // First-time user detected! Launch Onboarding Wizard before tool access
      setIsOnboardingOpen(true);
    }
  }, []);

  // Save to localStorage
  useEffect(() => {
    localStorage.setItem('crr_sheets', JSON.stringify(sheets));
  }, [sheets]);

  useEffect(() => {
    localStorage.setItem('crr_reorder_cycles', JSON.stringify(reorderCycles));
  }, [reorderCycles]);

  useEffect(() => {
    localStorage.setItem('crr_quotations', JSON.stringify(quotations));
  }, [quotations]);

  // Complete Onboarding Callback
  const handleCompleteOnboarding = (data: OnboardingData) => {
    setSheets(data.sheets);
    setN8nWebhookUrl(data.n8nWebhookUrl);
    localStorage.setItem('has_completed_crr_setup', 'true');
    localStorage.setItem('crr_n8n_webhook', data.n8nWebhookUrl);
    localStorage.setItem('crr_org_name', data.orgName);
    setIsOnboardingOpen(false);
  };

  // Stage Advancement in Pipeline
  const handleAdvanceStage = (id: string, nextStage: OutreachStage) => {
    setReorderCycles(prev => prev.map(item => {
      if (item.id === id) {
        return {
          ...item,
          stage: nextStage,
          currentTouchpoint: `Advanced to: ${nextStage.replace('_', ' ').toUpperCase()}`,
        };
      }
      return item;
    }));
  };

  // Simulate Touchpoint Outreach
  const handleSimulateOutreach = (id: string) => {
    setReorderCycles(prev => prev.map(item => {
      if (item.id === id) {
        return {
          ...item,
          stage: 'day0_outreach',
          currentTouchpoint: 'Day 0 Outreach dispatched via WhatsApp & AI Voice call',
          daysUntilReorder: Math.max(0, item.daysUntilReorder - 1)
        };
      }
      return item;
    }));
  };

  // Rate submission from Salesperson modal
  const handleSubmitRate = (
    id: string, 
    confirmedRate: number, 
    validityDays: number, 
    channel: 'whatsapp' | 'email' | 'both'
  ) => {
    const target = reorderCycles.find(r => r.id === id);
    if (!target) return;

    const estimatedQty = parseFloat(target.lastOrderQuantity) || 40;
    const subtotal = confirmedRate * estimatedQty;
    const tax = subtotal * 0.18;
    const total = subtotal + tax;
    const newQuoteNum = `QT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;

    const newQuote: Quotation = {
      id: `qt-${Date.now()}`,
      quoteNumber: newQuoteNum,
      customerId: target.customerId,
      customerName: target.customerName,
      contactPerson: target.contactPerson,
      salesRep: target.salesRep,
      items: [
        {
          description: target.productPreference,
          quantity: estimatedQty,
          unit: 'MT',
          rate: confirmedRate,
          amount: subtotal
        }
      ],
      subtotal,
      tax,
      total,
      status: 'delivered',
      channelDelivered: channel,
      validUntil: new Date(Date.now() + validityDays * 86400000).toISOString().split('T')[0],
      createdAt: 'Just now'
    };

    setQuotations(prev => [newQuote, ...prev]);

    setReorderCycles(prev => prev.map(item => {
      if (item.id === id) {
        return {
          ...item,
          stage: 'quote_sent',
          rateStatus: 'quote_dispatched',
          confirmedUnitRate: confirmedRate,
          quoteAmount: total,
          quoteValidityDays: validityDays,
          currentTouchpoint: `Quotation #${newQuoteNum} built and delivered via ${channel.toUpperCase()}`
        };
      }
      return item;
    }));
  };

  // Trigger Immediate Reorder for a Customer
  const handleTriggerReorderForCustomer = (customerId: string) => {
    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;

    const existingCycle = reorderCycles.find(r => r.customerId === customerId);
    if (existingCycle) {
      setActiveTab('pipeline');
      return;
    }

    const newCycle: ReorderCycleItem = {
      id: `rc-${Date.now()}`,
      customerId: customer.id,
      customerName: customer.customerName,
      contactPerson: customer.customerName.split(' ')[0] + ' (Director)',
      phone: customer.phone,
      email: customer.email,
      salesRep: customer.salesRep,
      productPreference: customer.preferredProducts[0] || 'Standard Steel Tubes',
      lastOrderDate: customer.lastOrderDate,
      lastOrderQuantity: '35 MT',
      lastOrderValue: 28500,
      predictedReorderDate: customer.nextPredictedDate,
      daysUntilReorder: 3,
      reorderProbability: 91,
      stage: 'day0_outreach',
      currentTouchpoint: 'Day 0 Automated Sequence Initiated',
      nextScheduledTouchpoint: 'Day 1 WhatsApp Catalog follow-up tomorrow'
    };

    setReorderCycles(prev => [newCycle, ...prev]);
    setActiveTab('pipeline');
  };

  // Google Sheets Sync via n8n
  const handleTriggerSheetSync = async (sheetId?: string) => {
    setIsSyncing(true);
    try {
      // If live webhook URL exists and valid, we could POST to it
      if (n8nWebhookUrl && n8nWebhookUrl.startsWith('http')) {
        try {
          await fetch(n8nWebhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'sync_sheets',
              sheet_id: sheetId || 'all',
              timestamp: new Date().toISOString()
            })
          });
        } catch (e) {
          // Fallback gracefully for demo/mock
        }
      }
    } finally {
      setTimeout(() => {
        setIsSyncing(false);
        setSheets(prev => prev.map(s => (!sheetId || s.id === sheetId ? { ...s, lastSyncedAt: 'Just now', rowCount: (s.rowCount || 100) + Math.floor(Math.random() * 5) } : s)));
      }, 1000);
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
        supabaseConnected={supabaseConnected}
        n8nConnected={n8nConnected}
      />

      {/* Main Content Area */}
      <main className="relative z-10 max-w-7xl mx-auto px-4 lg:px-8 pt-6 space-y-6">
        
        {/* Module Sub-Header & Status Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 liquid-glass p-5 rounded-3xl border border-white/10 shadow-glass">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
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
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsOnboardingOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-semibold liquid-glass-interactive text-cyan-300 border border-cyan-400/30 hover:bg-cyan-500/10"
              title="First time setup wizard for Google Sheets & Column descriptions"
            >
              <FileSpreadsheet className="w-4 h-4 text-cyan-400" />
              <span>Google Sheets & Columns Setup</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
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
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'pipeline'
                ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 text-cyan-300 border border-cyan-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reorder Pipeline & Touchpoints</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-cyan-400/20 text-cyan-300 font-bold">
              {reorderCycles.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('customers')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'customers'
                ? 'bg-gradient-to-r from-purple-500/20 to-pink-500/20 text-purple-300 border border-purple-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-purple-400" />
            <span>Customer Intelligence & Cadence</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-purple-400/20 text-purple-300 font-bold">
              {customers.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('sheets')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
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
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'quotes'
                ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/20 text-amber-300 border border-amber-400/40 shadow-glass-inset'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>Quotations & Delivery</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-400/20 text-amber-300 font-bold">
              {quotations.length}
            </span>
          </button>
        </div>

        {/* Tab Views */}
        {activeTab === 'pipeline' && (
          <ReorderPipelineView
            items={reorderCycles}
            onOpenRateModal={setRateModalItem}
            onSimulateOutreach={handleSimulateOutreach}
            onAdvanceStage={handleAdvanceStage}
          />
        )}

        {activeTab === 'customers' && (
          <CustomerDirectoryView
            customers={customers}
            onTriggerReorderForCustomer={handleTriggerReorderForCustomer}
          />
        )}

        {activeTab === 'sheets' && (
          <GoogleSheetsManager
            sheets={sheets}
            onUpdateSheet={(id, updates) => {
              setSheets(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
            }}
            onAddSheet={(newSheet) => setSheets(prev => [...prev, newSheet])}
            onDeleteSheet={(id) => setSheets(prev => prev.filter(s => s.id !== id))}
            onTriggerSync={handleTriggerSheetSync}
            isSyncing={isSyncing}
            n8nWebhookUrl={n8nWebhookUrl}
          />
        )}

        {activeTab === 'quotes' && (
          <QuotationManager
            quotations={quotations}
            onUpdateStatus={(id, status) => {
              setQuotations(prev => prev.map(q => q.id === id ? { ...q, status } : q));
            }}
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
                <span className="text-[10px] px-2 py-0.2 rounded-full bg-amber-400/20 text-amber-300 font-semibold border border-amber-400/30">
                  Separate Product
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Automate aged debt collections, dispute resolution, and payment reconciliation with dedicated accounting integrations.
              </p>
            </div>
          </div>
          <button
            onClick={() => alert('Launching ScalePods Receivables Recovery Workspace...')}
            className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition-all"
          >
            <span>Open Receivables Recovery</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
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

    </div>
  );
};

export default App;
