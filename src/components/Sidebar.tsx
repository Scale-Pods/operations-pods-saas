import React from 'react';
import { 
  X, 
  Layers, 
  RefreshCw, 
  Users, 
  FileSpreadsheet, 
  FileText, 
  Sparkles, 
  Workflow, 
  Database, 
  ExternalLink, 
  Flame, 
  ShieldCheck, 
  PhoneCall, 
  CheckCircle2, 
  ChevronRight,
  TrendingUp,
  Package,
  FileCheck,
  Headphones,
  Briefcase,
  Compass,
  Zap,
  CreditCard,
  Building2
} from 'lucide-react';
import { PlanTier, OperationsModule } from '../types';
import { OPERATIONS_MODULES } from '../lib/mockData';

const RECEIVABLES_RECOVERY_URL = 'https://scale-pods-receivables-recovery-saa.vercel.app/';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: 'pipeline' | 'customers' | 'sheets' | 'quotes' | 'tenants';
  onTabSelect: (tab: 'pipeline' | 'customers' | 'sheets' | 'quotes' | 'tenants') => void;
  activeModule: string;
  onModuleSelect: (moduleId: string) => void;
  plan: PlanTier;
  onPlanChange: (plan: PlanTier) => void;
  onOpenOnboarding: () => void;
  onOpenIntegrations: () => void;
  reorderCount: number;
  customerCount: number;
  sheetsCount: number;
  quoteCount: number;
  tenantCount: number;
  orgName: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activeTab,
  onTabSelect,
  activeModule,
  onModuleSelect,
  plan,
  onPlanChange,
  onOpenOnboarding,
  onOpenIntegrations,
  reorderCount,
  customerCount,
  sheetsCount,
  quoteCount,
  tenantCount,
  orgName
}) => {
  return (
    <>
      {/* Backdrop overlay for mobile / click-away */}
      {isOpen && (
        <div 
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity duration-300"
        />
      )}

      {/* Sliding Liquid Glass Sidebar Drawer */}
      <aside
        className={`fixed top-0 left-0 bottom-0 z-50 w-80 max-w-[85vw] liquid-glass border-r border-white/15 shadow-glass-lg flex flex-col transition-transform duration-300 ease-out transform ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Iridescent Accent Line */}
        <div className="h-1 w-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600" />

        {/* Sidebar Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="relative flex items-center justify-center w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 shadow-glass-glow p-[1px]">
              <div className="w-full h-full bg-[#0d121f] rounded-[10px] flex items-center justify-center">
                <Layers className="w-4 h-4 text-cyan-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm tracking-tight text-white">OPERATIONS POD</span>
                <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  SAAS
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate max-w-[170px]">{orgName || 'Apex Steel & Tubes'}</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center"
            title="Close Sidebar (Esc)"
            aria-label="Close Sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Navigation Sections */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6 text-xs text-slate-300">
          
          {/* SECTION 1: CRR ACTIVE TOOL PAGES / TABS */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                <span>P1 CRR Engine Views</span>
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-400/10 text-cyan-300 border border-cyan-400/30">
                ACTIVE
              </span>
            </div>

            {/* Group: Operations */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-2 block">
                Operations
              </span>

              {/* Tab: Pipeline */}
              <button
                onClick={() => {
                  onTabSelect('pipeline');
                  onClose();
                }}
                title="Customers likely to reorder soon"
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2.5 rounded-xl font-medium transition-all ${
                  activeTab === 'pipeline'
                    ? 'bg-gradient-to-r from-cyan-500/25 to-blue-500/25 text-cyan-300 border border-cyan-400/40 shadow-glass-inset font-bold'
                    : 'hover:bg-white/[0.06] text-slate-300 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <RefreshCw className={`w-4 h-4 ${activeTab === 'pipeline' ? 'text-cyan-400 animate-spin-slow' : 'text-slate-400'}`} />
                  <span>Reorder Pipeline</span>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-cyan-400/20 text-cyan-300">
                  {reorderCount}
                </span>
              </button>

              {/* Tab: Quotations */}
              <button
                onClick={() => {
                  onTabSelect('quotes');
                  onClose();
                }}
                title="Create and track customer quotes"
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2.5 rounded-xl font-medium transition-all ${
                  activeTab === 'quotes'
                    ? 'bg-gradient-to-r from-amber-500/25 to-orange-500/25 text-amber-300 border border-amber-400/40 shadow-glass-inset font-bold'
                    : 'hover:bg-white/[0.06] text-slate-300 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <FileText className={`w-4 h-4 ${activeTab === 'quotes' ? 'text-amber-400' : 'text-slate-400'}`} />
                  <span>Commercial Quotes</span>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-300">
                  {quoteCount}
                </span>
              </button>
            </div>

            {/* Group: Data */}
            <div className="space-y-1.5 pt-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-2 block">
                Data
              </span>

              {/* Tab: Customer Intelligence */}
              <button
                onClick={() => {
                  onTabSelect('customers');
                  onClose();
                }}
                title="Profiles, risk & buying patterns"
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2.5 rounded-xl font-medium transition-all ${
                  activeTab === 'customers'
                    ? 'bg-gradient-to-r from-purple-500/25 to-pink-500/25 text-purple-300 border border-purple-400/40 shadow-glass-inset font-bold'
                    : 'hover:bg-white/[0.06] text-slate-300 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Users className={`w-4 h-4 ${activeTab === 'customers' ? 'text-purple-400' : 'text-slate-400'}`} />
                  <span>Customer Intelligence</span>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-purple-400/20 text-purple-300">
                  {customerCount}
                </span>
              </button>

              {/* Tab: Google Sheets */}
              <button
                onClick={() => {
                  onTabSelect('sheets');
                  onClose();
                }}
                title="Connect & sync your order data"
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2.5 rounded-xl font-medium transition-all ${
                  activeTab === 'sheets'
                    ? 'bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 text-emerald-300 border border-emerald-400/40 shadow-glass-inset font-bold'
                    : 'hover:bg-white/[0.06] text-slate-300 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet className={`w-4 h-4 ${activeTab === 'sheets' ? 'text-emerald-400' : 'text-slate-400'}`} />
                  <span>Google Sheets Hub</span>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-400/20 text-emerald-300">
                  {sheetsCount}
                </span>
              </button>
            </div>

            {/* Group: Workspace */}
            <div className="space-y-1.5 pt-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-2 block">
                Workspace
              </span>

              {/* Tab: Organizations */}
              <button
                onClick={() => {
                  onTabSelect('tenants');
                  onClose();
                }}
                title="Manage workspaces & tables"
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2.5 rounded-xl font-medium transition-all ${
                  activeTab === 'tenants'
                    ? 'bg-gradient-to-r from-purple-500/25 to-cyan-500/25 text-cyan-300 border border-cyan-400/40 shadow-glass-inset font-bold'
                    : 'hover:bg-white/[0.06] text-slate-300 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Building2 className={`w-4 h-4 ${activeTab === 'tenants' ? 'text-cyan-400' : 'text-slate-400'}`} />
                  <span>Organizations</span>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-cyan-400/20 text-cyan-300">
                  {tenantCount}
                </span>
              </button>
            </div>
          </div>

          {/* SECTION 2: QUICK CRR CONFIG & AUTOMATION */}
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 px-2 block mb-2">
              CRR Engine Tools
            </span>

            <button
              onClick={() => {
                onOpenOnboarding();
                onClose();
              }}
              className="w-full min-h-[40px] flex items-center justify-between px-3 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.06] transition-all"
            >
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                <span>Sheet Setup Wizard</span>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            </button>

            <button
              onClick={() => {
                onOpenIntegrations();
                onClose();
              }}
              className="w-full min-h-[40px] flex items-center justify-between px-3 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.06] transition-all"
            >
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-emerald-400" />
                <span>n8n Workflow Hub</span>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            </button>
          </div>

          {/* SECTION 3: OPERATIONS POD PRODUCTS (P1 to P6) */}
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Operations Pod Modules
              </span>
              <span className="text-xs text-slate-400">6 Products</span>
            </div>

            {OPERATIONS_MODULES.map((mod) => {
              const isSelected = mod.id === activeModule;
              const isP1 = mod.code === 'P1';

              return (
                <button
                  key={mod.id}
                  onClick={() => {
                    onModuleSelect(mod.id);
                    if (isP1) {
                      onTabSelect('pipeline');
                    } else {
                      alert(`${mod.code} - ${mod.name} (${mod.basedOn}): In this deployment, P1 Customer Reorder Engine is actively running. You can configure data flows for ${mod.code} via platform services.`);
                    }
                    onClose();
                  }}
                  className={`w-full min-h-[40px] text-left p-2.5 rounded-xl transition-all border ${
                    isSelected
                      ? 'bg-gradient-to-r from-cyan-500/15 to-purple-500/15 border-cyan-400/30 text-white shadow-glass-inset'
                      : 'border-transparent hover:bg-white/[0.05] text-slate-300 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between mb-0.5">
                    <div className="flex items-center gap-2">
                      <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-cyan-400' : 'bg-slate-500'}`} />
                      <span className="font-bold text-xs">{mod.code}: {mod.name.split('&')[0].trim()}</span>
                    </div>
                    <span className={`text-xs font-semibold px-1.5 py-0.5 rounded uppercase ${
                      mod.minPlan === 'free' ? 'bg-slate-500/20 text-slate-300' :
                      mod.minPlan === 'basic' ? 'bg-cyan-500/20 text-cyan-300' :
                      mod.minPlan === 'growth' ? 'bg-purple-500/20 text-purple-300' :
                      'bg-emerald-500/20 text-emerald-300'
                    }`}>
                      {mod.minPlan}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 truncate pl-3.5">
                    Based on {mod.basedOn}
                  </p>
                </button>
              );
            })}
          </div>

          {/* SECTION 4: RECEIVABLES RECOVERY (DOC SEC 6) */}
          <div className="pt-2 border-t border-white/10">
            <div className="p-3 rounded-2xl liquid-glass-card border border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-transparent space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  Receivables Recovery
                </span>
                <span className="text-xs px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 font-bold">
                  ScalePods
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-snug">
                Standalone debt collection and payment reconciliation dashboard (Doc Section 6).
              </p>
              <a
                href={RECEIVABLES_RECOVERY_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="w-full min-h-[40px] py-2 rounded-xl text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 flex items-center justify-center gap-1.5 transition-all"
              >
                <span>Launch Workspace</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* SECTION 5: PLAN GATES & VOICE POOL */}
          <div className="pt-2 border-t border-white/10 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 px-2 block">
              Subscription & Usage Metering
            </span>

            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Current Plan:</span>
                <select
                  value={plan}
                  onChange={(e) => onPlanChange(e.target.value as PlanTier)}
                  className="bg-transparent text-xs font-bold text-cyan-300 cursor-pointer focus:outline-none min-h-[32px]"
                >
                  <option value="free" className="bg-[#0f172a] text-slate-200">Free</option>
                  <option value="basic" className="bg-[#0f172a] text-cyan-300">Basic (WhatsApp)</option>
                  <option value="growth" className="bg-[#0f172a] text-purple-300">Growth (AI Voice)</option>
                  <option value="enterprise" className="bg-[#0f172a] text-emerald-300">Enterprise</option>
                </select>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400">
                <div className="flex items-center gap-1.5 text-purple-300">
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>AI Voice Pool:</span>
                </div>
                <span className="font-bold text-white">
                  {plan === 'growth' ? '450 min' : plan === 'enterprise' ? '2,250 min' : '0 (Upgrade)'}
                </span>
              </div>
            </div>
          </div>

        </div>

        {/* Sidebar Footer: User & Status */}
        <div className="p-4 border-t border-white/10 bg-[#0d1322]/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 flex items-center justify-center font-bold text-xs">
              VS
            </div>
            <div>
              <p className="text-xs font-bold text-white leading-tight">Vikram Sharma</p>
              <p className="text-xs text-slate-400">Sales Lead & Rate Owner</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5" title="CRR Services Operational">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs text-emerald-400 font-medium">Online</span>
          </div>
        </div>

      </aside>
    </>
  );
};
