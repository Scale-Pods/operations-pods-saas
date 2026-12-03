import React, { useEffect, useState } from 'react';
import { adminApi } from '../lib/adminApi';
import { AdminPrediction } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  StatusBadge
} from '../components/AdminUI';

export const AdminPredictionsPage: React.FC = () => {
  const [orgs, setOrgs] = useState<{ id: string; organization_name: string }[]>([]);
  const [predictions, setPredictions] = useState<AdminPrediction[]>([]);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [trendFilter, setTrendFilter] = useState('all');
  const [timingFilter, setTimingFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminPrediction | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getPredictions();
    if (!res.ok) {
      setError(res.error);
    } else {
      setOrgs(res.organizations);
      setPredictions(res.predictions);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const statuses = Array.from(new Set(predictions.map((p) => p.prediction_status || 'active')));
  const stages = Array.from(new Set(predictions.map((p) => p.pipeline_stage || 'prediction_due')));
  const trends = Array.from(new Set(predictions.map((p) => p.trend || 'stable')));

  const filtered = predictions.filter((p) => {
    const matchesOrg = orgFilter === 'all' || p.organisation_id === orgFilter;
    const matchesStatus = statusFilter === 'all' || (p.prediction_status || 'active') === statusFilter;
    const matchesStage = stageFilter === 'all' || (p.pipeline_stage || 'prediction_due') === stageFilter;
    const matchesTrend = trendFilter === 'all' || (p.trend || 'stable') === trendFilter;
    const matchesTiming = timingFilter === 'all' || p._timingBucket === timingFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      (p._customerName || '').toLowerCase().includes(q) ||
      (p._orgName || '').toLowerCase().includes(q) ||
      (p.reasoning || '').toLowerCase().includes(q);
    return matchesOrg && matchesStatus && matchesStage && matchesTrend && matchesTiming && matchesSearch;
  });

  const cols: ColumnDef<AdminPrediction>[] = [
    {
      key: 'customer',
      header: 'Customer & Org',
      render: (p) => (
        <div>
          <p className="font-bold text-white">{p._customerName}</p>
          <p className="text-[11px] text-cyan-300 font-semibold">{p._orgName}</p>
          <code className="text-[10px] text-slate-500">{p._sourceTable}</code>
        </div>
      )
    },
    {
      key: 'predicted_date',
      header: 'Predicted Reorder',
      render: (p) => (
        <div>
          <p className="font-mono font-bold text-cyan-300">{p.predicted_next_order_date || '—'}</p>
          <p className="text-[11px] text-emerald-300 font-semibold">
            {p.predicted_order_quantity ?? '—'} {p.quantity_unit || ''}
          </p>
          <p className="text-[10px] text-slate-400">Last: {p.last_order_date || '—'}</p>
        </div>
      )
    },
    {
      key: 'cadence',
      header: 'Cadence & Trend',
      render: (p) => (
        <div className="space-y-1">
          <p className="text-[11px] text-slate-200">{p.cadence || `${p.average_order_interval_days ?? '—'}d avg`}</p>
          <StatusBadge value={p.trend || 'stable'} />
        </div>
      )
    },
    {
      key: 'confidence',
      header: 'Confidence',
      render: (p) => (
        <div>
          <span className="font-bold text-white">{p.confidence_score ?? '—'}%</span>
          <p className="text-[10px] text-slate-400">{p.tier || ''}</p>
        </div>
      )
    },
    {
      key: 'stage',
      header: 'Stage & Timing',
      render: (p) => (
        <div className="space-y-1">
          <StatusBadge value={p.pipeline_stage || 'prediction_due'} />
          <div>
            <StatusBadge value={p._timingBucket || 'upcoming'} />
          </div>
        </div>
      )
    },
    {
      key: 'reasoning',
      header: 'AI Reasoning',
      render: (p) => (
        <p className="text-[11px] text-slate-300 max-w-[240px] line-clamp-2">{p.reasoning || '—'}</p>
      )
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Predictions"
        subtitle="Platform-wide reorder predictions across org_*_predictions and crr_predictions"
        badge={`${filtered.length} OF ${predictions.length} PREDICTIONS`}
      />

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by customer, organization, or reasoning..."
        orgFilter={orgFilter}
        onOrgFilterChange={setOrgFilter}
        organizations={orgs}
        extraFilters={[
          {
            label: 'Timing',
            value: timingFilter,
            onChange: setTimingFilter,
            options: [
              { label: 'All Timings', value: 'all' },
              { label: 'Upcoming', value: 'upcoming' },
              { label: 'Overdue', value: 'overdue' },
              { label: 'Inactive', value: 'inactive' }
            ]
          },
          {
            label: 'Prediction Status',
            value: statusFilter,
            onChange: setStatusFilter,
            options: [
              { label: 'All Pred Statuses', value: 'all' },
              ...statuses.map((s) => ({ label: s, value: s }))
            ]
          },
          {
            label: 'Pipeline Stage',
            value: stageFilter,
            onChange: setStageFilter,
            options: [
              { label: 'All Stages', value: 'all' },
              ...stages.map((s) => ({ label: s.replace(/_/g, ' '), value: s }))
            ]
          },
          {
            label: 'Trend',
            value: trendFilter,
            onChange: setTrendFilter,
            options: [
              { label: 'All Trends', value: 'all' },
              ...trends.map((t) => ({ label: t, value: t }))
            ]
          }
        ]}
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={cols}
        rows={filtered}
        rowKey={(p) => `${p._sourceTable}:${p.id}`}
        isLoading={loading}
        error={error}
        emptyTitle="No predictions found"
        onRowClick={setSelected}
      />

      <AdminDetailDrawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?._customerName || 'Prediction Details'}
        subtitle={`${selected?._orgName || ''} • ${selected?._sourceTable || ''}`}
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Predicted Next Order</span>
                <p className="font-mono font-bold text-cyan-300">{selected.predicted_next_order_date || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Predicted Quantity</span>
                <p className="font-bold text-emerald-300">
                  {selected.predicted_order_quantity ?? '—'} {selected.quantity_unit || ''}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Last Order</span>
                <p className="text-slate-200">
                  {selected.last_order_date || '—'} ({selected.last_order_quantity ?? '—'} {selected.quantity_unit || ''})
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Average Order / Interval</span>
                <p className="text-slate-200">
                  {selected.average_order_quantity ?? '—'} • {selected.average_order_interval_days ?? '—'}d
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Confidence / Alert Type</span>
                <p className="text-slate-200">
                  {selected.confidence_score ?? '—'}% • {selected.alert_type || '—'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Status / Stage</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  <StatusBadge value={selected.prediction_status || 'active'} />
                  <StatusBadge value={selected.pipeline_stage || 'prediction_due'} />
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
              <span className="text-[10px] uppercase text-slate-400 block">AI Reasoning</span>
              <p className="text-slate-200 leading-relaxed">{selected.reasoning || 'No reasoning recorded.'}</p>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
              <span className="text-[10px] uppercase text-slate-400 block">Recommended Action Message</span>
              <p className="text-cyan-200">{selected.action_message || '—'}</p>
            </div>

            {selected.customer_interest && (
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
                <span className="text-[10px] uppercase text-slate-400 block">Customer Interest</span>
                <p className="text-slate-200 mt-1">{selected.customer_interest}</p>
              </div>
            )}
          </div>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
