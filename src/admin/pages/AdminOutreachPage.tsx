import React, { useEffect, useState } from 'react';
import { adminApi } from '../lib/adminApi';
import { AdminOutreach } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  StatusBadge,
  formatDateTime
} from '../components/AdminUI';

export const AdminOutreachPage: React.FC = () => {
  const [orgs, setOrgs] = useState<{ id: string; organization_name: string }[]>([]);
  const [records, setRecords] = useState<AdminOutreach[]>([]);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [directionFilter, setDirectionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminOutreach | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getOutreach();
    if (!res.ok) {
      setError(res.error);
    } else {
      setOrgs(res.organizations);
      setRecords(res.outreach);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const channels = Array.from(new Set(records.map((r) => r.channel)));
  const directions = Array.from(new Set(records.map((r) => r.direction || 'outbound')));
  const statuses = Array.from(new Set(records.map((r) => r.outreach_status || 'scheduled')));

  const filtered = records.filter((r) => {
    const matchesOrg = orgFilter === 'all' || r.organisation_id === orgFilter;
    const matchesChannel = channelFilter === 'all' || r.channel === channelFilter;
    const matchesDir = directionFilter === 'all' || (r.direction || 'outbound') === directionFilter;
    const matchesStatus = statusFilter === 'all' || (r.outreach_status || 'scheduled') === statusFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      (r._customerName || '').toLowerCase().includes(q) ||
      (r._orgName || '').toLowerCase().includes(q) ||
      (r.message_content || '').toLowerCase().includes(q) ||
      (r.provider_message_id || '').toLowerCase().includes(q);
    return matchesOrg && matchesChannel && matchesDir && matchesStatus && matchesSearch;
  });

  const cols: ColumnDef<AdminOutreach>[] = [
    {
      key: 'customer',
      header: 'Customer & Org',
      render: (r) => (
        <div>
          <p className="font-bold text-white">{r._customerName}</p>
          <p className="text-[11px] text-cyan-300 font-semibold">{r._orgName}</p>
        </div>
      )
    },
    {
      key: 'channel',
      header: 'Channel / Direction',
      render: (r) => (
        <div className="space-y-1">
          <StatusBadge value={r.channel} />
          <p className="text-[10px] text-slate-400">
            {r.direction || 'outbound'} • Touchpoint #{r.touchpoint_number ?? 0}
          </p>
        </div>
      )
    },
    {
      key: 'status',
      header: 'Status & Sentiment',
      render: (r) => (
        <div className="space-y-1">
          <StatusBadge value={r.outreach_status || 'scheduled'} />
          {r.sentiment && <StatusBadge value={r.sentiment} />}
          {r.stop_outreach && <StatusBadge value="stop_outreach" tone="rose" />}
        </div>
      )
    },
    {
      key: 'timestamps',
      header: 'Contacted / Responded',
      render: (r) => (
        <div className="text-[11px] space-y-0.5">
          <p className="text-slate-200">Sent: {formatDateTime(r.contacted_at)}</p>
          <p className="text-slate-400">Reply: {formatDateTime(r.responded_at)}</p>
        </div>
      )
    },
    {
      key: 'message',
      header: 'Message',
      render: (r) => (
        <p className="text-[11px] text-slate-300 max-w-[240px] line-clamp-2">{r.message_content || '—'}</p>
      )
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Outreach"
        subtitle="Multi-organization outreach logs from org_*_outreach and crr_outreach (no fabricated records)"
        badge={`${records.length} RECORDS`}
      />

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by customer, org, message content, or provider ID..."
        orgFilter={orgFilter}
        onOrgFilterChange={setOrgFilter}
        organizations={orgs}
        extraFilters={[
          {
            label: 'Channel',
            value: channelFilter,
            onChange: setChannelFilter,
            options: [{ label: 'All Channels', value: 'all' }, ...channels.map((c) => ({ label: c, value: c }))]
          },
          {
            label: 'Direction',
            value: directionFilter,
            onChange: setDirectionFilter,
            options: [{ label: 'All Directions', value: 'all' }, ...directions.map((d) => ({ label: d, value: d }))]
          },
          {
            label: 'Status',
            value: statusFilter,
            onChange: setStatusFilter,
            options: [{ label: 'All Statuses', value: 'all' }, ...statuses.map((s) => ({ label: s, value: s }))]
          }
        ]}
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={cols}
        rows={filtered}
        rowKey={(r) => `${r._sourceTable}:${r.id}`}
        isLoading={loading}
        error={error}
        emptyTitle="No outreach records found in database"
        emptySubtitle="The backend ingestion and prediction workflows do not currently write outreach records to org_*_outreach or crr_outreach."
        onRowClick={setSelected}
      />

      <AdminDetailDrawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Outreach to ${selected?._customerName || ''}`}
        subtitle={`${selected?._orgName || ''} • ${selected?._sourceTable || ''}`}
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Channel / Direction</span>
                <p className="text-white font-semibold">
                  {selected.channel} ({selected.direction || 'outbound'})
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Outreach Type / Touchpoint</span>
                <p className="text-slate-200">
                  {selected.outreach_type || '—'} (#{selected.touchpoint_number ?? 0})
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Sentiment / Stop Flag</span>
                <p className="text-slate-200">
                  {selected.sentiment || '—'} • Stop: {selected.stop_outreach ? 'Yes' : 'No'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Provider Message ID</span>
                <p className="font-mono text-[11px] text-slate-300">{selected.provider_message_id || '—'}</p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[10px] uppercase text-slate-400 block mb-1">Outbound Message Content</span>
              <p className="text-slate-200 whitespace-pre-wrap">{selected.message_content || '—'}</p>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[10px] uppercase text-slate-400 block mb-1">Customer Response</span>
              <p className="text-slate-200 whitespace-pre-wrap">{selected.response_message || 'No response recorded.'}</p>
            </div>

            {selected._prediction && (
              <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20">
                <span className="text-[10px] uppercase text-cyan-300 block mb-1">Linked Prediction</span>
                <p className="text-slate-200">
                  Predicted Date: {selected._prediction.predicted_next_order_date || '—'} • Qty:{' '}
                  {selected._prediction.predicted_order_quantity ?? '—'} {selected._prediction.quantity_unit || ''}
                </p>
              </div>
            )}
          </div>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
