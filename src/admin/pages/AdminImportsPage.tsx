import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { AdminImportItem } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  StatusBadge,
  IntegrationPendingBanner,
  formatDateTime
} from '../components/AdminUI';

export const AdminImportsPage: React.FC = () => {
  const [orgs, setOrgs] = useState<{ id: string; organization_name: string }[]>([]);
  const [imports, setImports] = useState<AdminImportItem[]>([]);
  const [missingNote, setMissingNote] = useState<string>('');
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminImportItem | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getImports();
    if (!res.ok) {
      setError(res.error);
    } else {
      setOrgs(res.organizations);
      setImports(res.imports);
      setMissingNote(res.missingCapabilityNote);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const syncStatuses = Array.from(new Set(imports.map((i) => i.sync_status || 'unknown')));

  const filtered = imports.filter((imp) => {
    const matchesOrg = orgFilter === 'all' || imp.organisation_id === orgFilter;
    const matchesStatus = statusFilter === 'all' || (imp.sync_status || 'unknown') === statusFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      imp.source_name.toLowerCase().includes(q) ||
      imp.organization_name.toLowerCase().includes(q) ||
      (imp.source_type || '').toLowerCase().includes(q) ||
      (imp.sheet_purpose || '').toLowerCase().includes(q);
    return matchesOrg && matchesStatus && matchesSearch;
  });

  const cols: ColumnDef<AdminImportItem>[] = [
    {
      key: 'source',
      header: 'Source / File Name',
      render: (imp) => (
        <div>
          <p className="font-bold text-white">{imp.source_name}</p>
          <p className="text-[11px] text-slate-400">
            Tab: {imp.tab_name || '—'} • {imp.detected_columns.length} columns
          </p>
        </div>
      )
    },
    {
      key: 'org',
      header: 'Organization',
      render: (imp) => <span className="font-semibold text-cyan-300">{imp.organization_name}</span>
    },
    {
      key: 'type',
      header: 'Type & Purpose',
      render: (imp) => (
        <div className="space-y-1">
          <StatusBadge value={imp.source_type} />
          <p className="text-[10px] text-slate-400">Purpose: {imp.sheet_purpose || '—'}</p>
        </div>
      )
    },
    {
      key: 'status',
      header: 'Sync / Mapping Status',
      render: (imp) => (
        <div className="space-y-1">
          <StatusBadge value={imp.sync_status} />
          <div>
            <StatusBadge value={imp.mapping_status} />
          </div>
        </div>
      )
    },
    {
      key: 'synced_at',
      header: 'Last Synced',
      render: (imp) => (
        <span className="text-[11px] text-slate-400">{formatDateTime(imp.last_synced_at || imp.created_at)}</span>
      )
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Data Imports"
        subtitle="Configured Google Sheets and uploaded file mappings from crr_sheets_config"
        badge={`${imports.length} SOURCES`}
      />

      {missingNote && (
        <IntegrationPendingBanner
          title="Per-Run Import Job History Not Supported in Current Schema"
          message={missingNote}
        />
      )}

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by source name, organization, type, or purpose..."
        orgFilter={orgFilter}
        onOrgFilterChange={setOrgFilter}
        organizations={orgs}
        extraFilters={[
          {
            label: 'Sync Status',
            value: statusFilter,
            onChange: setStatusFilter,
            options: [
              { label: 'All Sync Statuses', value: 'all' },
              ...syncStatuses.map((s) => ({ label: s, value: s }))
            ]
          }
        ]}
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={cols}
        rows={filtered}
        rowKey={(imp) => imp.id}
        isLoading={loading}
        error={error}
        emptyTitle="No data import configurations found"
        onRowClick={setSelected}
      />

      <AdminDetailDrawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.source_name || 'Import Source Details'}
        subtitle={`${selected?.organization_name || ''} • ${selected?.source_type || ''}`}
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Purpose</span>
                <p className="text-white font-semibold">{selected.sheet_purpose || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Tab Name</span>
                <p className="text-slate-200">{selected.tab_name || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Sync / Mapping</span>
                <div className="flex gap-1 mt-1">
                  <StatusBadge value={selected.sync_status} />
                  <StatusBadge value={selected.mapping_status} />
                </div>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Last Synced</span>
                <p className="text-slate-200">{formatDateTime(selected.last_synced_at)}</p>
              </div>
            </div>

            {selected.sheet_url && (
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase text-slate-400 block">Sanitized Source URL / Ref</span>
                  <p className="font-mono text-[11px] text-cyan-300 truncate">{selected.sheet_url}</p>
                </div>
                {selected.sheet_url.startsWith('http') && (
                  <a
                    href={selected.sheet_url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg liquid-glass-interactive text-cyan-300 shrink-0"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase text-slate-400">Detected Columns</span>
              <div className="flex flex-wrap gap-1.5">
                {selected.detected_columns.length === 0 ? (
                  <span className="text-slate-500">None recorded</span>
                ) : (
                  selected.detected_columns.map((c, idx) => (
                    <span key={`${c}-${idx}`} className="px-2 py-0.5 rounded bg-white/5 border border-white/10 font-mono text-[11px] text-slate-200">
                      {c}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase text-slate-400">Claude Column Mappings</span>
              <pre className="p-3 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-cyan-200 overflow-x-auto">
                {JSON.stringify(selected.column_mappings || {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
