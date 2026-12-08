import React from 'react';
import { 
  Sparkles, 
  Layers, 
  Settings2, 
  Database, 
  FileSpreadsheet, 
  ExternalLink, 
  HelpCircle,
  PhoneCall,
  Flame,
  CheckCircle2,
  RefreshCw,
  Menu,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import { PlanTier, OperationsModule } from '../types';
import { OPERATIONS_MODULES } from '../lib/mockData';

const RECEIVABLES_RECOVERY_URL = 'https://scale-pods-receivables-recovery-saa.vercel.app/';

interface NavbarProps {
  plan: PlanTier;
  onPlanChange: (plan: PlanTier) => void;
  activeModule: string;
  onModuleSelect: (moduleId: string) => void;
  onOpenOnboarding: () => void;
  onOpenIntegrations: () => void;
  onOpenHelp: () => void;
  supabaseConnected: boolean;
  n8nConnected: boolean;
  onToggleSidebar: () => void;
  isSidebarOpen: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  plan,
  onPlanChange,
  activeModule,
  onModuleSelect,
  onOpenOnboarding,
  onOpenIntegrations,
  onOpenHelp,
  supabaseConnected,
  n8nConnected,
  onToggleSidebar,
  isSidebarOpen
}) => {
  return (
    <header className="sticky top-0 z-40 w-full max-w-full liquid-glass border-b border-white/10 px-4 lg:px-6 py-3 transition-all">
      <div className="flex items-center justify-between gap-3 w-full max-w-full">
        
        {/* Left: Sidebar Toggle + Brand & Pod Badge */}
        <div className="flex items-center gap-3 shrink-0">
          
          {/* Sliding Sidebar Toggle Button */}
          <button
            onClick={onToggleSidebar}
            title={isSidebarOpen ? "Close Sidebar" : "Open Navigation Sidebar"}
            aria-label={isSidebarOpen ? "Close Sidebar" : "Open Navigation Sidebar"}
            className="min-w-[40px] min-h-[40px] p-2 rounded-xl liquid-glass-interactive text-slate-300 hover:text-cyan-300 border border-white/10 hover:border-cyan-400/40 transition-all flex items-center justify-center group"
          >
            <Menu className="w-5 h-5 text-slate-300 group-hover:text-cyan-400 transition-colors" />
          </button>

          <div className="flex items-center gap-3">
            <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 shadow-glass-glow p-[1px]">
              <div className="w-full h-full bg-[#0d121f]/90 rounded-[11px] flex items-center justify-center">
                <Layers className="w-5 h-5 text-cyan-400 animate-pulse-glow" />
              </div>
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-cyan-500"></span>
              </span>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-300 bg-clip-text text-transparent">
                  OPERATIONS POD
                </span>
                <span className="hidden sm:inline-block text-xs font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  P1 • CRR
                </span>
              </div>
              <p className="hidden sm:block text-xs text-slate-400 font-medium">Customer Reorder & Quotation Engine</p>
            </div>
          </div>
        </div>

        {/* Center: Module Switcher (Operations Pod Products P1 - P6) */}
        <div className="hidden 2xl:flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-1 rounded-2xl liquid-glass-pill bg-white/[0.04] border border-white/10 [&>:first-child]:ml-auto [&>:last-child]:mr-auto">
          {OPERATIONS_MODULES.map((mod) => {
            const isActive = mod.id === activeModule;
            return (
              <button
                key={mod.id}
                onClick={() => onModuleSelect(mod.id)}
                title={`${mod.code}: ${mod.name} (${mod.basedOn})`}
                className={`relative shrink-0 whitespace-nowrap min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/20 text-cyan-300 border border-cyan-400/30 shadow-glass-inset'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-cyan-400' : 'bg-slate-500'}`} />
                <span className="font-semibold">{mod.code}</span>
                <span className="truncate max-w-[90px]">{mod.code === 'P1' ? 'CRR Engine' : mod.code === 'P4' ? 'Audit PO' : mod.code === 'P5' ? 'Inventory' : mod.code === 'P6' ? 'Analytics' : mod.name.split(' ')[1]}</span>
                {mod.code === 'P1' && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-cyan-400/20 text-cyan-300 font-bold ml-0.5">ACTIVE</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right Actions: Connection Status, Plan, Voice Credits, Receivables Recovery, Help & Tour */}
        <div className="flex items-center gap-2 shrink-0">
          
          {/* Plan Selector */}
          <div className="hidden sm:flex items-center gap-1.5 liquid-glass-pill px-2.5 py-1.5 min-h-[40px] rounded-xl text-xs border border-white/10">
            <span className="text-xs text-slate-400 font-medium">Plan:</span>
            <select
              value={plan}
              onChange={(e) => onPlanChange(e.target.value as PlanTier)}
              className="bg-transparent text-xs font-semibold text-cyan-300 focus:outline-none cursor-pointer"
            >
              <option value="free" className="bg-[#0f172a] text-slate-200">Free Tier</option>
              <option value="basic" className="bg-[#0f172a] text-cyan-300">Basic Tier (WhatsApp)</option>
              <option value="growth" className="bg-[#0f172a] text-purple-300">Growth Tier (AI Voice)</option>
              <option value="enterprise" className="bg-[#0f172a] text-emerald-300">Enterprise Tier</option>
            </select>
          </div>

          {/* Voice Credits Meter Pill (Growth & Enterprise) */}
          <div 
            title="Shared AI Voice outreach pool (Sec 5 in doc)"
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 min-h-[40px] rounded-xl text-xs liquid-glass-pill border border-purple-500/25 bg-purple-500/10 text-purple-200"
          >
            <PhoneCall className="w-3.5 h-3.5 text-purple-400" />
            <span className="font-semibold">{plan === 'growth' ? '450' : plan === 'enterprise' ? '2,250' : '0'}</span>
            <span className="text-xs text-purple-300/80">voice credits</span>
          </div>

          {/* Connection Status Dots (Supabase & n8n) */}
          <div className="hidden md:flex items-center gap-1 liquid-glass-pill px-2 py-1 min-h-[40px] rounded-xl border border-white/10">
            <button
              type="button"
              onClick={onOpenIntegrations}
              title={supabaseConnected ? 'Connected' : 'Not connected – click to set up'}
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <span className={`w-2 h-2 rounded-full ${supabaseConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span>Supabase</span>
            </button>
            <span className="text-white/15">|</span>
            <button
              type="button"
              onClick={onOpenIntegrations}
              title={n8nConnected ? 'Connected' : 'Not connected – click to set up'}
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <span className={`w-2 h-2 rounded-full ${n8nConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span>n8n</span>
            </button>
          </div>

          {/* Receivables Recovery Direct Link (Doc Section 6 requirement!) */}
          <a
            href={RECEIVABLES_RECOVERY_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="ScalePods Receivables Recovery standalone SaaS dashboard (Doc Sec 6)"
            className="hidden lg:flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap bg-amber-500/10 text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 transition-all shadow-glass"
          >
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden 2xl:inline">Receivables Recovery</span>
            <ExternalLink className="w-3 h-3 text-amber-400/80" />
          </a>

          {/* Help Overview Button */}
          <button
            type="button"
            onClick={onOpenHelp}
            aria-label="Help"
            title="Platform overview and feature guide"
            className="btn-secondary min-w-[40px] min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs whitespace-nowrap"
          >
            <HelpCircle className="w-4 h-4 text-cyan-400" />
            <span className="hidden sm:inline">Help</span>
          </button>

          {/* First-Time Setup Wizard / Tour Re-trigger */}
          {/* <button
            type="button"
            onClick={onOpenOnboarding}
            className="flex items-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap glass-btn-primary"
            title="Take a guided setup tour for Google Sheets & CRR parameters"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Take a tour</span>
            <span className="sm:hidden">Tour</span>
          </button> */}
        </div>

      </div>
    </header>
  );
};
