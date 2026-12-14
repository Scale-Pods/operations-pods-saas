import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, ClipboardList, Inbox, LayoutDashboard, Layers, Menu, Moon, PackagePlus, RefreshCw, Sliders, Sun, Truck, X } from 'lucide-react';
import { ProductSwitcher } from '../components/ProductSwitcher';
import { useCrrTheme } from '../lib/theme';
import { Approvals } from './Approvals';
import { Dashboard } from './Dashboard';
import { Dispatch } from './Dispatch';
import { Lots } from './Lots';
import { Opening } from './Opening';
import { Receive } from './Receive';
import { SettingsView } from './SettingsView';
import { Call, Org, Overview, p4 } from './lib';

type Tab = 'dashboard' | 'opening' | 'lots' | 'receive' | 'dispatch' | 'approvals' | 'settings';
const NAV: Array<{ id: Tab; label: string; icon: React.ElementType }> = [
  { id: 'dashboard', label: 'Stock overview', icon: LayoutDashboard },
  { id: 'lots', label: 'Stock & lots', icon: Boxes },
  { id: 'opening', label: 'Opening stock', icon: ClipboardList },
  { id: 'receive', label: 'Receive', icon: PackagePlus },
  { id: 'dispatch', label: 'Dispatch', icon: Truck },
  { id: 'approvals', label: 'Approvals', icon: Inbox },
  { id: 'settings', label: 'Settings', icon: Sliders }
];

export const P4App: React.FC<{ onNavigatePath: (path: string) => void }> = ({ onNavigatePath }) => {
  const { theme, toggleTheme } = useCrrTheme();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [orgId, setOrgId] = useState(() => localStorage.getItem('p4_org_id') || '');
  const [actor, setActor] = useState(() => localStorage.getItem('p4_actor') || '');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);

  const org = orgs?.find((o) => o.id === orgId) || orgs?.[0] || null;
  const activeId = org?.id || '';

  const notify = useCallback((ok: boolean, text: string) => setBanner({ ok, text }), []);
  const actorRef = React.useRef(actor);
  actorRef.current = actor;
  const call = useCallback<Call>((path, body = {}) => p4(path, { ...body, orgId: activeId, actor: actorRef.current }), [activeId]);
  const money = useMemo(() => {
    const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: org?.currency || 'INR', maximumFractionDigits: 2 });
    return (n: number) => format.format(n || 0);
  }, [org?.currency]);

  const loadOverview = useCallback(async () => {
    if (!activeId) return;
    const res = await call('overview');
    if (res.success) setOverview(res);
    else notify(false, res.error);
  }, [activeId, call, notify]);

  useEffect(() => {
    p4('tenants').then((res) => {
      setOrgs(res.success ? res.organizations : []);
      if (!res.success) notify(false, res.error);
    });
  }, [notify]);

  useEffect(() => {
    setOverview(null);
    setBanner(null);
    loadOverview();
  }, [loadOverview]);

  const refresh = useCallback(() => { loadOverview(); }, [loadOverview]);
  const viewProps = { call, notify, money, refresh, settings: overview?.settings!, keyTypes: overview?.keyTypes!, units: overview?.units || [] };
  const pending = overview?.summary?.pending_entries || 0;
  const ready = overview?.eligible && !overview.setupNeeded;

  return (
    <div className="min-h-screen text-slate-100 lg:pl-60">
      {menuOpen && <div onClick={() => setMenuOpen(false)} className="fixed inset-0 z-40 bg-[rgba(2,6,23,0.55)] lg:hidden" />}

      <aside aria-label="P4 navigation" className={`fixed inset-y-0 left-0 z-50 w-64 lg:w-60 flex flex-col bg-[var(--surface)] border-r border-[var(--line)] transition-transform duration-200 lg:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full invisible lg:visible'}`}>
        <div className="h-16 shrink-0 px-4 flex items-center justify-between border-b border-[var(--line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-indigo-600 flex items-center justify-center"><Layers className="w-4 h-4 text-[#fff]" /></div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white leading-tight">Operations Pod</p>
              <p className="text-xs text-slate-400 truncate">{org?.name || 'Select organization'}</p>
            </div>
          </div>
          <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="btn-ghost p-1.5 lg:hidden"><X className="w-4 h-4" /></button>
        </div>

        <ProductSwitcher currentCode="P4" onNavigatePath={onNavigatePath} />

        <div className="px-3 pt-3">
          <label htmlFor="p4-org" className="block px-1 pb-1 text-[11px] text-slate-400">Organization</label>
          <select id="p4-org" value={activeId} onChange={(e) => { setOrgId(e.target.value); localStorage.setItem('p4_org_id', e.target.value); }} className="liquid-glass-input w-full rounded-lg px-2.5 py-2 text-xs font-medium">
            {(orgs || []).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.slug})</option>)}
          </select>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV.filter((n) => n.id !== 'opening' || !overview?.settings?.opening_closed_at).map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" disabled={!ready} aria-current={tab === id ? 'page' : undefined}
              onClick={() => { setTab(id); setMenuOpen(false); setBanner(null); loadOverview(); }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-40 ${tab === id ? 'bg-indigo-500/15 text-cyan-300' : 'text-slate-300 hover:bg-[var(--raised)] hover:text-white'}`}>
              <Icon className="w-4 h-4" />
              <span className="flex-1 text-left">{label}</span>
              {id === 'approvals' && pending > 0 && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 tabular-nums">{pending}</span>}
            </button>
          ))}
        </nav>
        <p className="p-4 border-t border-[var(--line)] text-xs text-slate-400">Enterprise · includes P3</p>
      </aside>

      <header className="sticky top-0 z-30 h-16 px-4 lg:px-8 flex items-center justify-between gap-3 bg-[var(--surface)] border-b border-[var(--line)]">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)} className="btn-ghost p-2 lg:hidden"><Menu className="w-5 h-5" /></button>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-white leading-tight truncate">P4 · Inventory & Traceability</h1>
            <p className="helper-text truncate hidden sm:block">Stock ledger, lots, dispatch, landed cost and ageing.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input aria-label="Your name" placeholder="Your name" value={actor} onChange={(e) => { setActor(e.target.value); localStorage.setItem('p4_actor', e.target.value); }} className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs w-28 sm:w-40" />
          <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className="btn-secondary w-9 h-9">{theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}</button>
          <button type="button" aria-label="Refresh" onClick={() => { setVersion((v) => v + 1); loadOverview(); }} className="btn-secondary w-9 h-9"><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
      </header>

      <main className="max-w-[1400px] mx-auto px-4 lg:px-8 py-6 space-y-5">
        {banner && (
          <div role="status" className={`p-3 rounded-xl border text-sm flex items-start justify-between gap-3 ${banner.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
            <span>{banner.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)} className="px-1 opacity-70 hover:opacity-100">✕</button>
          </div>
        )}

        {orgs !== null && orgs.length === 0 ? (
          <div className="empty-state"><p className="text-sm text-white">Create an organization in P1 first.</p></div>
        ) : !overview ? (
          <p className="helper-text">Loading…</p>
        ) : !overview.eligible ? (
          <div className="liquid-glass rounded-2xl p-8 text-center space-y-3">
            <h2 className="text-base font-semibold text-white">{!overview.p3Ready ? 'Set up P3 first' : 'P4 is part of the Enterprise plan'}</h2>
            <p className="helper-text max-w-lg mx-auto">
              {!overview.p3Ready ? 'P4 creates stock from purchases approved in P3. Open P3 and choose this organization to set it up.' : `This organization is on the ${overview.plan} plan. Switch it to Enterprise in P3.`}
            </p>
            <button type="button" onClick={() => onNavigatePath('/p3')} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">Open P3</button>
          </div>
        ) : overview.setupNeeded ? (
          <div className="liquid-glass rounded-2xl p-6 space-y-2">
            <h2 className="text-base font-semibold text-white">One database step is left</h2>
            <p className="helper-text">{overview.setupMessage}</p>
            <button type="button" onClick={loadOverview} className="btn-secondary px-3 py-2 rounded-lg text-xs">Check again</button>
          </div>
        ) : (
          <div key={`${activeId}-${version}`}>
            {tab === 'dashboard' && <Dashboard overview={overview} money={money} onGo={setTab} />}
            {tab === 'lots' && <Lots {...viewProps} />}
            {tab === 'opening' && <Opening {...viewProps} onClosed={() => setTab('dashboard')} />}
            {tab === 'receive' && <Receive {...viewProps} />}
            {tab === 'dispatch' && <Dispatch {...viewProps} aiReady={overview.aiReady} />}
            {tab === 'approvals' && <Approvals {...viewProps} actor={actor} />}
            {tab === 'settings' && <SettingsView {...viewProps} industries={overview.industries!} vendorRules={overview.vendorRules || []} />}
          </div>
        )}
      </main>
    </div>
  );
};
