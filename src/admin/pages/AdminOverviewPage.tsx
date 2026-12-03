import React, { useEffect, useState } from 'react';
import {
  Building2,
  Users,
  UserCheck,
  Contact,
  ShoppingCart,
  Sparkles,
  MessageSquare,
  FileText,
  RefreshCw,
  AlertCircle,
  Clock,
  UploadCloud
} from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { AdminOverviewPayload, AdminRoute } from '../types';
import { AdminPageHeader, StatusBadge, formatDateTime, IntegrationPendingBanner } from '../components/AdminUI';

interface AdminOverviewPageProps {
  onNavigate: (route: AdminRoute) => void;
}

export const AdminOverviewPage: React.FC<AdminOverviewPageProps> = ({ onNavigate }) => {
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getOverview();
    if (!res.ok) {
      setError(res.error);
    } else {
      setData(res);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const m = data?.metrics;

  const cards = [
    {
      label: 'Total Organizations',
      value: m ? String(m.totalOrganizations) : '—',
      icon: Building2,
      color: 'text-cyan-400',
      route: '/admin/organizations' as AdminRoute
    },
    {
      label: 'Total Users (Auth)',
      value: m ? (m.totalUsers === null ? 'Unavailable' : String(m.totalUsers)) : '—',
      sub: m?.totalMemberships !== null && m?.totalMemberships !== undefined ? `${m.totalMemberships} org memberships` : undefined,
      icon: Users,
      color: 'text-purple-400',
      route: '/admin/users' as AdminRoute
    },
    {
      label: 'Total Customers',
      value: m ? (m.totalCustomers === null ? 'Unavailable' : String(m.totalCustomers)) : '—',
      icon: UserCheck,
      color: 'text-emerald-400',
      route: '/admin/customers' as AdminRoute
    },
    {
      label: 'Total Contacts',
      value: m ? (m.totalContacts === null ? 'Unavailable' : String(m.totalContacts)) : '—',
      icon: Contact,
      color: 'text-blue-400',
      route: '/admin/customers' as AdminRoute
    },
    {
      label: 'Total Orders',
      value: m ? String(m.totalOrders) : '—',
      icon: ShoppingCart,
      color: 'text-cyan-300',
      route: '/admin/orders' as AdminRoute
    },
    {
      label: 'Total Predictions',
      value: m ? String(m.totalPredictions) : '—',
      icon: Sparkles,
      color: 'text-purple-300',
      route: '/admin/predictions' as AdminRoute
    },
    {
      label: 'Outreach Activities',
      value: m ? String(m.totalOutreach) : '—',
      icon: MessageSquare,
      color: 'text-amber-300',
      route: '/admin/outreach' as AdminRoute
    },
    {
      label: 'Total Quotations',
      value: m ? (m.totalQuotations === null ? 'Pending' : String(m.totalQuotations)) : '—',
      sub: m?.totalQuotations === null ? 'Schema unverified' : undefined,
      icon: FileText,
      color: 'text-amber-400',
      route: '/admin/quotations' as AdminRoute
    }
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Master Platform Overview"
        subtitle="Real-time visibility across all registered organizations, orders, predictions, and data pipelines"
        badge="LIVE BACKEND DATA"
        actions={
          <button
            onClick={load}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold liquid-glass-interactive text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Overview</span>
          </button>
        }
      />

      {error && (
        <div className="p-4 rounded-2xl liquid-glass border border-rose-500/30 bg-rose-500/10 flex items-start gap-3 text-xs text-rose-200">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {data?.warnings?.length ? (
        <IntegrationPendingBanner
          title="Partial Data Source Notices"
          message={data.warnings.join(' • ')}
        />
      ) : null}

      {/* 8 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              onClick={() => onNavigate(card.route)}
              className="text-left p-4 rounded-2xl liquid-glass-card border border-white/10 hover:border-cyan-400/40 transition-all"
            >
              <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                <span className="font-semibold text-slate-300">{card.label}</span>
                <div className="p-1.5 rounded-lg bg-white/5 border border-white/10">
                  <Icon className={`w-4 h-4 ${card.color}`} />
                </div>
              </div>
              <div className="text-2xl font-black text-white">
                {loading ? <span className="inline-block w-14 h-7 rounded bg-white/10 animate-pulse" /> : card.value}
              </div>
              {card.sub && <p className="text-[11px] text-slate-400 mt-1">{card.sub}</p>}
            </button>
          );
        })}
      </div>

      {/* Middle Grid: Prediction Status Distribution & Outreach Summary */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-400" />
                <span>Prediction Status Distribution</span>
              </h2>
              <button onClick={() => onNavigate('/admin/predictions')} className="text-[11px] text-cyan-300 hover:underline">
                View All →
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <span className="text-slate-400 text-[11px]">Active</span>
                <p className="text-lg font-black text-emerald-300">{data.predictionStatusDistribution.active}</p>
              </div>
              <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20">
                <span className="text-slate-400 text-[11px]">Upcoming</span>
                <p className="text-lg font-black text-cyan-300">{data.predictionStatusDistribution.upcoming}</p>
              </div>
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <span className="text-slate-400 text-[11px]">Overdue</span>
                <p className="text-lg font-black text-rose-300">{data.predictionStatusDistribution.overdue}</p>
              </div>
              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <span className="text-slate-400 text-[11px]">Inactive</span>
                <p className="text-lg font-black text-slate-300">{data.predictionStatusDistribution.inactive}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {Object.entries(data.predictionStatusDistribution.byStage).map(([stage, count]) => (
                <span key={stage} className="text-[11px] px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300">
                  {stage.replace(/_/g, ' ')}: <strong className="text-white">{count}</strong>
                </span>
              ))}
              {Object.keys(data.predictionStatusDistribution.byStage).length === 0 && (
                <span className="text-xs text-slate-500">No prediction records found across organizations.</span>
              )}
            </div>
          </div>

          <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-400" />
                <span>Outreach Status Summary</span>
              </h2>
              <button onClick={() => onNavigate('/admin/outreach')} className="text-[11px] text-cyan-300 hover:underline">
                View All →
              </button>
            </div>
            {data.metrics.totalOutreach === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-white/10 text-xs text-slate-400">
                0 outreach records recorded in <code className="text-cyan-300">org_*_outreach</code> or <code className="text-cyan-300">crr_outreach</code>. Outreach automation has not yet written database logs.
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  {Object.entries(data.outreachSummary.byStatus).map(([status, count]) => (
                    <span key={status} className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300">
                      {status}: <strong className="text-white">{count}</strong>
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(data.outreachSummary.byChannel).map(([ch, count]) => (
                    <span key={ch} className="px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-200">
                      {ch}: <strong>{count}</strong>
                    </span>
                  ))}
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300">
                    Stop-outreach flagged: <strong>{data.outreachSummary.stopCount}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Organization-Wise Operational Overview */}
      {data && (
        <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Organization-Wise Operational Overview</h2>
            <button onClick={() => onNavigate('/admin/organizations')} className="text-[11px] text-cyan-300 hover:underline">
              Manage Organizations →
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-3">Organization</th>
                  <th className="py-2.5 px-3">Industry / Currency</th>
                  <th className="py-2.5 px-3 text-right">Members</th>
                  <th className="py-2.5 px-3 text-right">Customers</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">Predictions</th>
                  <th className="py-2.5 px-3 text-right">Outreach</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.organizationSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-500">
                      No organizations registered in <code className="text-cyan-300">crr_organizations</code>.
                    </td>
                  </tr>
                ) : (
                  data.organizationSummaries.map((org) => (
                    <tr key={org.id} className="hover:bg-white/[0.03]">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-white">{org.organization_name}</div>
                        <div className="text-[10px] font-mono text-cyan-300">{org.org_slug}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">
                        {org.industry_vertical || '—'} • {org.currency}
                      </td>
                      <td className="py-2.5 px-3 text-right">{org.membersCount}</td>
                      <td className="py-2.5 px-3 text-right">{org.customersCount}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-cyan-300">{org.ordersCount}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-purple-300">{org.predictionsCount}</td>
                      <td className="py-2.5 px-3 text-right">{org.outreachCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bottom 2x2 Grid: Recent Orgs, Upcoming Predictions, Recent Orders/Customers, Recent Imports */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Recently Registered Organizations */}
          <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-cyan-400" />
              <span>Recently Registered Organizations</span>
            </h2>
            <div className="space-y-2 text-xs">
              {data.recentOrganizations.length === 0 ? (
                <p className="text-slate-500">No organizations registered.</p>
              ) : (
                data.recentOrganizations.map((org) => (
                  <div key={org.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-white">{org.organization_name}</p>
                      <p className="text-[11px] text-slate-400">
                        {org.industry_vertical || 'General'} • Window: {org.prediction_window_days ?? 7}d • {org.currency || 'USD'}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-400">{formatDateTime(org.created_at)}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Upcoming Reorder Predictions */}
          <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-400" />
              <span>Upcoming Reorder Predictions</span>
            </h2>
            <div className="space-y-2 text-xs">
              {data.upcomingPredictions.length === 0 ? (
                <p className="text-slate-500">No predictions available yet.</p>
              ) : (
                data.upcomingPredictions.map((p) => (
                  <div key={`${p._sourceTable}:${p.id}`} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{p.customer_name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {p.organization_name} • Qty: {p.predicted_order_quantity ?? '—'} {p.quantity_unit || ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-cyan-300 font-semibold">{p.predicted_next_order_date}</p>
                      <StatusBadge value={p.pipeline_stage || p.prediction_status} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Recent Customer & Order Activity */}
          <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-cyan-400" />
              <span>Recent Order & Customer Activity</span>
            </h2>
            <div className="space-y-2 text-xs">
              {data.recentOrders.length === 0 ? (
                <p className="text-slate-500">No orders ingested yet.</p>
              ) : (
                data.recentOrders.map((o) => (
                  <div key={`${o._sourceTable}:${o.id}`} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {o._customerName} <span className="text-slate-400 font-normal">• {o.product_name || 'Order Item'}</span>
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {o._orgName} • Order #{o.order_number || 'N/A'} • {o.order_date || 'No date'}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-semibold text-emerald-300">
                      {o.quantity ?? 0} {o.quantity_unit || ''}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Recent Data Import Activity */}
          <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-emerald-400" />
              <span>Recent Data Import Configurations</span>
            </h2>
            <div className="space-y-2 text-xs">
              {data.recentImports.length === 0 ? (
                <p className="text-slate-500">No entries in <code className="text-cyan-300">crr_sheets_config</code>.</p>
              ) : (
                data.recentImports.map((imp) => (
                  <div key={imp.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{imp.source_name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {imp.organization_name} • {imp.source_type} ({imp.sheet_purpose || 'custom'})
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <StatusBadge value={imp.sync_status} />
                      <p className="text-[10px] text-slate-400">{formatDateTime(imp.last_synced_at || imp.created_at)}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
