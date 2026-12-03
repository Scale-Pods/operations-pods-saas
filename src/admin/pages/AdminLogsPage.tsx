import React, { useEffect, useState } from 'react';
import { adminApi } from '../lib/adminApi';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  ColumnDef,
  StatusBadge,
  IntegrationPendingBanner,
  formatDateTime
} from '../components/AdminUI';

export const AdminLogsPage: React.FC = () => {
  const [tableExists, setTableExists] = useState(false);
  const [missingNote, setMissingNote] = useState<string | undefined>(undefined);
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getLogs();
    if (!res.ok) {
      setError(res.error);
    } else {
      setTableExists(res.tableExists);
      setMissingNote(res.missingCapabilityNote);
      setLogs(res.logs);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = logs.filter((l) => {
    const matchesResult = resultFilter === 'all' || l.result === resultFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      (l.actor_email || '').toLowerCase().includes(q) ||
      (l.action || '').toLowerCase().includes(q) ||
      (l._orgName || '').toLowerCase().includes(q);
    return matchesResult && matchesSearch;
  });

  const cols: ColumnDef<any>[] = [
    {
      key: 'actor',
      header: 'Actor',
      render: (l) => (
        <div>
          <p className="font-bold text-white">{l.actor_email || 'System'}</p>
          <p className="text-[10px] font-mono text-slate-400">{l.actor_user_id || '—'}</p>
        </div>
      )
    },
    {
      key: 'action',
      header: 'Action',
      render: (l) => (
        <div>
          <p className="font-semibold text-cyan-300">{l.action}</p>
          <p className="text-[10px] text-slate-400">
            {l.target_type || ''} {l.target_id ? `• ${l.target_id}` : ''}
          </p>
        </div>
      )
    },
    {
      key: 'org',
      header: 'Organization',
      render: (l) => <span className="text-slate-200">{l._orgName || 'Platform'}</span>
    },
    {
      key: 'result',
      header: 'Result',
      render: (l) => <StatusBadge value={l.result} />
    },
    {
      key: 'time',
      header: 'Timestamp',
      render: (l) => <span className="text-[11px] text-slate-400">{formatDateTime(l.created_at)}</span>
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Activity Logs"
        subtitle="Audit trail of platform administrator actions and authentication events"
        badge={tableExists ? `${logs.length} EVENTS` : 'TABLE NOT PROVISIONED'}
      />

      {!tableExists && missingNote && (
        <IntegrationPendingBanner
          title="Persistent Activity Log Table Required"
          message={missingNote}
        />
      )}

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by actor email, action, or organization..."
        extraFilters={[
          {
            label: 'Result',
            value: resultFilter,
            onChange: setResultFilter,
            options: [
              { label: 'All Results', value: 'all' },
              { label: 'Success', value: 'success' },
              { label: 'Failure', value: 'failure' },
              { label: 'Denied', value: 'denied' }
            ]
          }
        ]}
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={cols}
        rows={filtered}
        rowKey={(l, i) => String(l.id || i)}
        isLoading={loading}
        error={error}
        emptyTitle={tableExists ? 'No activity logs recorded yet' : 'platform_activity_logs table not provisioned'}
        emptySubtitle={
          tableExists
            ? 'Admin sign-ins and organization setting updates will be recorded here.'
            : 'No synthetic logs are generated. Apply supabase_platform_admin_setup.sql after DBA approval to enable persistent audit logs.'
        }
      />
    </div>
  );
};
