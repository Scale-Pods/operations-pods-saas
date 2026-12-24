import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Layers,
  TrendingUp,
  Users,
  Database,
  FileText,
  Building2,
  Wand2,
  Workflow,
  ExternalLink,
  Headphones,
  LayoutDashboard,
  Ticket,
  BookOpen,
  CalendarClock,
  Megaphone,
  Settings,
  Check,
  ChevronDown,
  Plus,
} from 'lucide-react';
import { PlanTier } from '../types';
import { CcOrganisation, P2Tab } from '../types/customerCare';
import { ProductSwitcher } from './ProductSwitcher';

const RECEIVABLES_RECOVERY_URL = 'https://scale-pods-receivables-recovery-saa.vercel.app/';

export type CrrTab = 'pipeline' | 'customers' | 'sheets' | 'quotes' | 'tenants';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: CrrTab;
  onTabSelect: (tab: CrrTab) => void;
  activeP2Tab: P2Tab;
  onP2TabSelect: (tab: P2Tab) => void;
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
  orgName: string;
  p2Orgs?: CcOrganisation[];
  activeP2OrgId?: string;
  p2OrgsLoading?: boolean;
  p2OrgsError?: string | null;
  onP2OrgSelect?: (id: string) => void;
  onP2AddOrg?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activeTab,
  onTabSelect,
  activeP2Tab,
  onP2TabSelect,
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
  orgName,
  p2Orgs = [],
  activeP2OrgId,
  p2OrgsLoading = false,
  p2OrgsError = null,
  onP2OrgSelect,
  onP2AddOrg,
}) => {
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const orgMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!orgMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (orgMenuRef.current && !orgMenuRef.current.contains(e.target as Node)) {
        setOrgMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [orgMenuOpen]);

  const activeP2Org = p2Orgs.find((o) => o.id === activeP2OrgId);
  const headerOrgName = activeModule === 'm1_p2' ? (activeP2Org?.company_name || 'No organization yet') : (orgName || 'No organization yet');
  const groups: { label: string; items: { tab: CrrTab; label: string; icon: React.ElementType; count?: number }[] }[] = [
    {
      label: 'Sales',
      items: [
        { tab: 'pipeline', label: 'Reorder pipeline', icon: TrendingUp, count: reorderCount },
        { tab: 'customers', label: 'Customers', icon: Users, count: customerCount },
        { tab: 'quotes', label: 'Quotations', icon: FileText, count: quoteCount }
      ]
    },
    {
      label: 'Workspace',
      items: [
        { tab: 'sheets', label: 'Data sources', icon: Database, count: sheetsCount },
        { tab: 'tenants', label: 'Organizations', icon: Building2 }
      ]
    }
  ];

  const action = (label: string, Icon: React.ElementType, onClick: () => void) => (
    <button
      type="button"
      onClick={() => {
        onClick();
        onClose();
      }}
      className="btn-ghost w-full !justify-start gap-3 px-3 py-2 text-sm"
    >
      <Icon className="w-4 h-4" />
      <span>{label}</span>
    </button>
  );

  return (
    <>
      {isOpen && <div onClick={onClose} className="fixed inset-0 z-40 bg-[rgba(2,6,23,0.55)] lg:hidden" />}

      <aside
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-50 w-64 lg:w-60 flex flex-col bg-[var(--surface)] border-r border-[var(--line)] transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full invisible lg:visible'
        }`}
      >
        <div className="h-16 shrink-0 px-4 flex items-center justify-between border-b border-[var(--line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-indigo-600 flex items-center justify-center">
              <Layers className="w-4 h-4 text-[#fff]" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white leading-tight">Operations Pod</p>
              <p className="text-xs text-slate-400 truncate">{headerOrgName}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close navigation" className="btn-ghost p-1.5 lg:hidden">
            <X className="w-4 h-4" />
          </button>
        </div>

        <ProductSwitcher
          activeModule={activeModule}
          onModuleSelect={(modId) => {
            onModuleSelect(modId);
            if (modId === 'm1_p2') {
              onP2TabSelect('overview');
            }
          }}
        />

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {activeModule === 'm1_p2' ? (
            <div className="space-y-0.5">
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                P2 · Customer Care
              </p>
              {[
                { id: 'overview' as P2Tab, label: 'Overview', icon: LayoutDashboard },
                { id: 'tickets' as P2Tab, label: 'Tickets', icon: Ticket },
                { id: 'workspace' as P2Tab, label: 'Workspace', icon: Workflow },
                { id: 'customers' as P2Tab, label: 'Customers', icon: Users },
                { id: 'team' as P2Tab, label: 'Team', icon: Users },
                { id: 'knowledge_base' as P2Tab, label: 'Knowledge Base', icon: BookOpen },
                { id: 'renewals' as P2Tab, label: 'Renewals', icon: CalendarClock },
                { id: 'campaigns' as P2Tab, label: 'Campaigns', icon: Megaphone },
                { id: 'settings' as P2Tab, label: 'Settings', icon: Settings },
              ].map(({ id, label, icon: Icon }) => {
                const active = activeP2Tab === id;
                return (
                  <React.Fragment key={id}>
                    {id === 'settings' && (
                      <div ref={orgMenuRef} className="relative">
                        <button
                          type="button"
                          onClick={() => setOrgMenuOpen((prev) => !prev)}
                          aria-expanded={orgMenuOpen}
                          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-slate-300 hover:bg-[var(--raised)] hover:text-white"
                        >
                          <Building2 className="w-4 h-4 shrink-0" />
                          <span className="flex-1 text-left truncate">
                            Organisation
                          </span>
                          <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${orgMenuOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {orgMenuOpen && (
                          <div className="mt-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] shadow-lg py-1 z-20">
                            {p2OrgsLoading ? (
                              <div className="px-3 py-2 text-xs text-slate-400">Loading organisations...</div>
                            ) : p2OrgsError ? (
                              <div className="px-3 py-2 text-xs text-rose-400">{p2OrgsError}</div>
                            ) : p2Orgs.length === 0 ? (
                              <div className="px-3 py-2 text-xs text-slate-400">No organisations yet</div>
                            ) : (
                              <div className="max-h-48 overflow-y-auto">
                                {p2Orgs.map((org) => {
                                  const isSelected = org.id === activeP2OrgId;
                                  return (
                                    <button
                                      key={org.id}
                                      type="button"
                                      onClick={() => {
                                        onP2OrgSelect?.(org.id);
                                        setOrgMenuOpen(false);
                                        onClose();
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left text-slate-300 hover:bg-[var(--raised)] hover:text-white transition-colors"
                                    >
                                      <span className="flex-1 truncate">{org.company_name}</span>
                                      {isSelected && <Check className="w-3.5 h-3.5 text-cyan-300 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            <div className="border-t border-[var(--line)] mt-1 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setOrgMenuOpen(false);
                                  onP2AddOrg?.();
                                  onClose();
                                }}
                                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left text-cyan-300 hover:bg-[var(--raised)] transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5 shrink-0" />
                                <span>Add organisation</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        onP2TabSelect(id);
                        onClose();
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                        active ? 'bg-indigo-500/15 text-cyan-300' : 'text-slate-300 hover:bg-[var(--raised)] hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="flex-1 text-left">{label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.label} className="space-y-0.5">
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{group.label}</p>
                {group.items.map(({ tab, label, icon: Icon, count }) => {
                  const active = activeTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        onTabSelect(tab);
                        onClose();
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                        active ? 'bg-indigo-500/15 text-cyan-300' : 'text-slate-300 hover:bg-[var(--raised)] hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="flex-1 text-left">{label}</span>
                      {count !== undefined && count > 0 && (
                        <span className="text-xs tabular-nums text-slate-400">{count.toLocaleString()}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}

          <div className="space-y-0.5">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Modules</p>
            <button
              type="button"
              onClick={() => {
                onModuleSelect('m1_p1');
                onClose();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeModule !== 'm1_p2' ? 'bg-indigo-500/15 text-cyan-300' : 'text-slate-300 hover:bg-[var(--raised)] hover:text-white'
              }`}
            >
              <TrendingUp className="w-4 h-4" />
              <span className="flex-1 text-left">P1 · Reorder Engine</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onModuleSelect('m1_p2');
                onP2TabSelect('overview');
                onClose();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeModule === 'm1_p2' ? 'bg-indigo-500/15 text-cyan-300' : 'text-slate-300 hover:bg-[var(--raised)] hover:text-white'
              }`}
            >
              <Headphones className="w-4 h-4" />
              <span className="flex-1 text-left">P2 · Customer Care</span>
            </button>
          </div>

          <div className="space-y-0.5">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Setup</p>
            {action('Setup wizard', Wand2, onOpenOnboarding)}
            {action('Integrations', Workflow, onOpenIntegrations)}
            <a
              href={RECEIVABLES_RECOVERY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost w-full !justify-start gap-3 px-3 py-2 text-sm"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Receivables Recovery</span>
            </a>
          </div>
        </nav>

        <div className="p-3 border-t border-[var(--line)]">
          <label htmlFor="crr-plan" className="block px-1 pb-1 text-xs text-slate-400">
            Plan
          </label>
          <select
            id="crr-plan"
            value={plan}
            onChange={(e) => onPlanChange(e.target.value as PlanTier)}
            className="liquid-glass-input w-full rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer"
          >
            <option value="free">Free</option>
            <option value="basic">Basic · WhatsApp</option>
            <option value="growth">Growth · 450 voice credits</option>
            <option value="enterprise">Enterprise · 2,250 voice credits</option>
          </select>
        </div>
      </aside>
    </>
  );
};
