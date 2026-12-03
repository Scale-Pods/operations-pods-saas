import React, { useEffect, useState } from 'react';
import { Database, Sparkles, FileSpreadsheet, Workflow, RefreshCw, AlertCircle, ShieldAlert } from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { AdminPageHeader, StatusBadge, formatDateTime } from '../components/AdminUI';

export const AdminIntegrationsPage: React.FC = () => {
  const [data, setData] = useState<{
    supabase: any;
    claude: any;
    googleSheets: any;
    n8n: any;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (probe = false) => {
    if (probe) setProbing(true);
    else setLoading(true);
    setError(null);
    const res = await adminApi.getIntegrations(probe);
    if (!res.ok) setError(res.error);
    else setData(res.integrations);
    setLoading(false);
    setProbing(false);
  };

  useEffect(() => {
    load(false);
  }, []);

  const healthBadge = (healthy: boolean | null, configured?: boolean) => {
    if (healthy === true) return <StatusBadge value="Healthy (Verified)" tone="emerald" />;
    if (healthy === false) return <StatusBadge value="Unhealthy / Error" tone="rose" />;
    if (configured === false) return <StatusBadge value="Not Configured" tone="amber" />;
    return <StatusBadge value="Not Probed" tone="slate" />;
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Integrations"
        subtitle="Real server-side integration checks for Supabase, Anthropic Claude, Google Sheets, and n8n (secrets masked)"
        actions={
          <button
            onClick={() => load(true)}
            disabled={probing || loading}
            className="px-4 py-2 rounded-xl text-xs font-bold glass-btn-primary flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
            <span>{probing ? 'Probing APIs...' : 'Run Live Health Check'}</span>
          </button>
        }
      />

      {error && (
        <div className="p-4 rounded-2xl liquid-glass border border-rose-500/30 bg-rose-500/10 flex items-start gap-2.5 text-xs text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 rounded-2xl liquid-glass border border-white/10 animate-pulse" />
          ))}
        </div>
      ) : (
        data && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {/* Supabase */}
            <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Supabase</h3>
                    <p className="text-[11px] text-slate-400 font-mono">{data.supabase.urlHost || 'No URL'}</p>
                  </div>
                </div>
                {healthBadge(data.supabase.healthy, data.supabase.configured)}
              </div>

              <p className="text-slate-300">{data.supabase.details}</p>

              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Server Service Key:</span>
                  <span className="text-emerald-300 font-semibold">
                    {data.supabase.configured ? 'Configured (Server-Only)' : 'Missing'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Public Anon Key:</span>
                  <span className={data.supabase.anonKeyConfigured ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                    {data.supabase.anonKeyConfigured ? 'Configured' : 'Missing / Invalid'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Last Verified:</span>
                  <span className="text-slate-300">{formatDateTime(data.supabase.checkedAt)}</span>
                </div>
              </div>

              {data.supabase.anonKeyIsServiceRoleWarning && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 flex items-start gap-2 text-[11px]">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>
                    Warning: <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in env carries a <code className="font-mono">service_role</code> claim and was rejected by the Admin server.
                  </span>
                </div>
              )}
            </div>

            {/* Claude / Anthropic */}
            <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-300">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Anthropic Claude</h3>
                    <p className="text-[11px] text-slate-400 font-mono">Model: {data.claude.modelConfigured}</p>
                  </div>
                </div>
                {healthBadge(data.claude.healthy, data.claude.configured)}
              </div>

              <p className="text-slate-300">{data.claude.details}</p>

              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">ANTHROPIC_API_KEY:</span>
                  <span className={data.claude.configured ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                    {data.claude.configured ? 'Present in Server Env (Masked)' : 'Missing'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Last Live Probe:</span>
                  <span className="text-slate-300">{formatDateTime(data.claude.checkedAt)}</span>
                </div>
              </div>
            </div>

            {/* Google Sheets */}
            <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Google Sheets Ingestion</h3>
                    <p className="text-[11px] text-slate-400">Public CSV gviz endpoint</p>
                  </div>
                </div>
                <StatusBadge value={`${data.googleSheets.configuredCount} Configured`} tone="cyan" />
              </div>

              <p className="text-slate-300">{data.googleSheets.details}</p>
            </div>

            {/* n8n */}
            <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300">
                    <Workflow className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">n8n Webhooks</h3>
                    <p className="text-[11px] text-slate-400">Stored per organization (sanitized)</p>
                  </div>
                </div>
                <StatusBadge value={`${data.n8n.configuredCount} Orgs`} tone="amber" />
              </div>

              <p className="text-slate-300">{data.n8n.details}</p>

              {data.n8n.organizations?.length > 0 && (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {data.n8n.organizations.map((item: any) => (
                    <div key={item.organisation_id} className="p-2 rounded-lg bg-black/30 border border-white/10 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-white">{item.organization_name}</span>
                      <code className="font-mono text-cyan-300 truncate max-w-[220px]">{item.webhook_endpoint}</code>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
};
