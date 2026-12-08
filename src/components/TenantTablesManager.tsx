import React, { useState } from 'react';
import {
  Building2,
  Database,
  Plus,
  CheckCircle2,
  Table2,
  RefreshCw,
  Copy,
  Check,
  AlertTriangle,
  Sparkles,
  ArrowRight,
  Layers
} from 'lucide-react';
import { TenantOrganization } from '../types';
import {
  sanitizeOrgSlug,
  getOrgTableNames,
  provisionOrgTablesInSupabase,
  getStoredSupabaseConfig
} from '../lib/supabase';

interface TenantTablesManagerProps {
  tenants: TenantOrganization[];
  activeOrgSlug: string;
  onSelectTenant: (tenant: TenantOrganization) => void;
  onTenantProvisioned: (tenant: TenantOrganization) => void;
  onRefreshFromSupabase: () => Promise<void>;
  onOpenIntegrations: () => void;
}

const isValidEmail = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(v.trim());

export const TenantTablesManager: React.FC<TenantTablesManagerProps> = ({
  tenants,
  activeOrgSlug,
  onSelectTenant,
  onTenantProvisioned,
  onRefreshFromSupabase,
  onOpenIntegrations
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [industry, setIndustry] = useState('');
  const [currency, setCurrency] = useState('USD ($)');
  const [salesRep, setSalesRep] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const effectiveSlug = sanitizeOrgSlug(customSlug || newOrgName || 'new_company');
  const previewTables = getOrgTableNames(effectiveSlug);
  const { url, anonKey } = getStoredSupabaseConfig();
  const hasSupabaseCreds = Boolean(url && anonKey);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    if (salesEmail.trim() && !isValidEmail(salesEmail)) {
      setEmailError('Enter a valid email with a domain extension (e.g. name@company.com)');
      return;
    }

    setIsProvisioning(true);
    setStatusBanner(null);

    const result = await provisionOrgTablesInSupabase({
      orgName: newOrgName.trim(),
      orgSlug: effectiveSlug,
      industry: industry.trim(),
      currency,
      salesRep: salesRep.trim(),
      salesEmail: salesEmail.trim()
    });

    onTenantProvisioned(result.tenant);
    setStatusBanner({
      type: result.mode === 'supabase_live' ? 'success' : 'warning',
      text: result.message
    });
    setIsProvisioning(false);

    if (result.mode === 'supabase_live' || result.success) {
      setNewOrgName('');
      setCustomSlug('');
      setIndustry('');
      setSalesRep('');
      setSalesEmail('');
      setShowCreateForm(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await onRefreshFromSupabase();
    setIsRefreshing(false);
  };

  const copyTableList = (tenant: TenantOrganization) => {
    const text = Object.values(tenant.tables).join('\n');
    navigator.clipboard.writeText(text);
    setCopiedId(tenant.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="p-5 rounded-2xl liquid-glass border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-purple-500/15 text-purple-300 border border-purple-500/30 shrink-0">
            <Building2 className="w-5 h-5 text-purple-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="section-title">Organizations &amp; Isolated Workspaces</h3>
              <span className="badge bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                Auto-Provisioned
              </span>
            </div>
            <p className="helper-text mt-1 max-w-2xl">
              Every new user, organization, or company automatically gets 3 dedicated tables (<code className="text-cyan-300">org_&lt;slug&gt;_orders</code>, <code className="text-cyan-300">org_&lt;slug&gt;_predictions</code>, <code className="text-cyan-300">org_&lt;slug&gt;_outreach</code>), while <code className="text-slate-300">crr_organizations</code>, <code className="text-slate-300">crr_sheets_config</code>, <code className="text-slate-300">crr_customers</code>, and <code className="text-slate-300">crr_quotations</code> remain shared.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="btn-secondary min-h-[40px] px-3.5 py-2 text-xs"
            title="Sync organization registry"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Sync Registry</span>
          </button>
          <button
            onClick={() => setShowCreateForm(prev => !prev)}
            className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold glass-btn-primary flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Organization</span>
          </button>
        </div>
      </div>

      {/* Status Notification */}
      {statusBanner && (
        <div className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
          statusBanner.type === 'success'
            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
            : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
        }`}>
          <div className="flex items-center gap-2">
            {statusBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>{statusBanner.text}</span>
          </div>
        </div>
      )}

      {/* Provision New Organization Form */}
      {showCreateForm && (
        <form
          onSubmit={handleProvision}
          className="p-5 rounded-2xl liquid-glass-card border border-cyan-500/30 bg-gradient-to-br from-cyan-950/20 to-purple-950/20 space-y-4 animate-in fade-in duration-200"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>Provision New Company / Organization Tables</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="btn-ghost min-h-[36px] px-3 py-1 text-xs"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-300 mb-1">Company / Org Name *</label>
              <input
                type="text"
                required
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="e.g. ZV Steels Pvt Ltd"
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl liquid-glass-input"
              />
              <p className="helper-text mt-1">Display name shown in the sidebar and reports.</p>
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">Table Prefix Slug (auto-sanitized)</label>
              <input
                type="text"
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
                placeholder={sanitizeOrgSlug(newOrgName || 'zv_steels')}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl liquid-glass-input font-mono"
              />
              <p className="helper-text mt-1">Lowercase letters &amp; underscores used in SQL table names.</p>
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">Industry</label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="e.g. Steel & Pipes"
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl liquid-glass-input"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">Primary Sales Rep</label>
              <input
                type="text"
                value={salesRep}
                onChange={(e) => setSalesRep(e.target.value)}
                placeholder="e.g. Rahul Mehta"
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl liquid-glass-input"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">Sales Rep Email</label>
              <input
                type="email"
                value={salesEmail}
                onChange={(e) => {
                  setSalesEmail(e.target.value);
                  if (emailError) setEmailError('');
                }}
                onBlur={() => {
                  if (salesEmail.trim() && !isValidEmail(salesEmail)) {
                    setEmailError('Enter a valid email with a domain extension (e.g. name@company.com)');
                  } else {
                    setEmailError('');
                  }
                }}
                placeholder="rahul@zvsteels.com"
                className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl liquid-glass-input ${
                  emailError ? 'border border-rose-500/70 focus:border-rose-400' : ''
                }`}
              />
              {emailError ? (
                <p className="mt-1 text-xs text-rose-400">{emailError}</p>
              ) : (
                <p className="helper-text mt-1">Receives spot-rate alerts and quote notifications.</p>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-300 mb-1">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl liquid-glass-input"
              >
                <option value="USD ($)">USD ($)</option>
                <option value="INR (₹)">INR (₹)</option>
                <option value="EUR (€)">EUR (€)</option>
              </select>
            </div>
          </div>

          {/* Live Preview of Tables to be Created */}
          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
              <Table2 className="w-3.5 h-3.5" />
              3 Dedicated Tables That Will Be Created:
            </span>
            <div className="flex flex-wrap gap-2">
              {Object.values(previewTables).map((tbl) => (
                <span
                  key={tbl}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 font-mono text-xs text-cyan-200"
                >
                  {tbl}
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isProvisioning}
              className="min-h-[40px] px-5 py-2.5 rounded-xl text-xs font-bold glass-btn-primary flex items-center gap-2"
            >
              {isProvisioning ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Provisioning Tables in Supabase...</span>
                </>
              ) : (
                <>
                  <Database className="w-3.5 h-3.5" />
                  <span>Create Org &amp; Provision 3 Tables</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Tenant Cards Grid */}
      {isRefreshing && tenants.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-pulse" aria-busy="true">
          <div className="h-44 rounded-2xl liquid-glass border border-white/10" />
          <div className="h-44 rounded-2xl liquid-glass border border-white/10" />
        </div>
      ) : tenants.length === 0 ? (
        <div className="empty-state space-y-2">
          <p className="text-sm font-semibold text-white">No organizations provisioned yet</p>
          <p className="helper-text max-w-md mx-auto">
            Click &ldquo;New Organization&rdquo; above to create your first company workspace and provision its Supabase tables.
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {tenants.map((tenant) => {
          const isActive = tenant.orgSlug === activeOrgSlug;

          return (
            <div
              key={tenant.id}
              className={`p-5 rounded-2xl liquid-glass-card border transition-all space-y-4 ${
                isActive ? 'border-cyan-400/50 bg-cyan-950/15' : 'border-white/10'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-white">{tenant.orgName}</h4>
                    {isActive && (
                      <span className="badge bg-cyan-400/20 text-cyan-300 border-cyan-400/40">
                        ACTIVE WORKSPACE
                      </span>
                    )}
                    <span className={`badge ${
                      tenant.provisionedInSupabase
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-slate-500/15 text-slate-300 border-slate-500/30'
                    }`}>
                      {tenant.provisionedInSupabase ? 'Live in Supabase' : 'Local Draft'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Slug: <code className="text-cyan-300">{tenant.orgSlug}</code>
                    {tenant.industry ? ` • ${tenant.industry}` : ''}
                    {tenant.salesRep ? ` • Rep: ${tenant.salesRep}` : ''}
                  </p>
                </div>

                <button
                  onClick={() => copyTableList(tenant)}
                  className="min-w-[36px] min-h-[36px] p-2 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/10 transition-colors flex items-center justify-center"
                  title="Copy table names"
                  aria-label="Copy table names"
                >
                  {copiedId === tenant.id ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* 3 Dedicated Tables List */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                  Dedicated Org Tables
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { label: 'Orders', table: tenant.tables.orders },
                    { label: 'Predictions', table: tenant.tables.predictions },
                    { label: 'Outreach', table: tenant.tables.outreach }
                  ].map((item) => (
                    <div
                      key={item.table}
                      className="px-2.5 py-2 rounded-lg bg-black/30 border border-white/5 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs text-slate-400">{item.label}:</span>
                      <code className="text-xs font-mono text-cyan-200 truncate">{item.table}</code>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs">
                <span className="text-slate-400">
                  Created: {new Date(tenant.createdAt).toLocaleDateString()}
                </span>
                {!isActive && (
                  <button
                    onClick={() => onSelectTenant(tenant)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 flex items-center gap-1 transition-colors"
                  >
                    <span>Switch Workspace</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
};
