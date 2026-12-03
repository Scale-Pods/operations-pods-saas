import React, { useEffect, useState } from 'react';
import { adminApi } from '../lib/adminApi';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  IntegrationPendingBanner
} from '../components/AdminUI';

export const AdminQuotationsPage: React.FC = () => {
  const [schemaVerified, setSchemaVerified] = useState(false);
  const [tableExists, setTableExists] = useState(false);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [errorDetail, setErrorDetail] = useState<string | undefined>(undefined);
  const [columns, setColumns] = useState<string[]>([]);
  const [quotations, setQuotations] = useState<Record<string, any>[]>([]);
  const [orgs, setOrgs] = useState<{ id: string; organization_name: string }[]>([]);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, any> | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getQuotations();
    if (!res.ok) {
      setError(res.error);
    } else {
      setSchemaVerified(res.schemaVerified);
      setTableExists(res.tableExists);
      setNote(res.note);
      setErrorDetail(res.errorDetail);
      setColumns(res.columns);
      setQuotations(res.quotations);
      setOrgs(res.organizations);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = quotations.filter((q) => {
    const matchesOrg = orgFilter === 'all' || q.organisation_id === orgFilter;
    const term = search.toLowerCase();
    const matchesSearch = !term || JSON.stringify(q).toLowerCase().includes(term);
    return matchesOrg && matchesSearch;
  });

  const dynamicCols: ColumnDef<Record<string, any>>[] = [
    {
      key: '_orgName',
      header: 'Organization',
      render: (row) => <span className="text-cyan-300 font-semibold">{row._orgName || '—'}</span>
    },
    ...columns.slice(0, 6).map((colName) => ({
      key: colName,
      header: colName.replace(/_/g, ' '),
      render: (row: Record<string, any>) => {
        const val = row[colName];
        if (val === null || val === undefined) return <span className="text-slate-500">—</span>;
        if (typeof val === 'object') return <code className="text-[10px] text-slate-300">{JSON.stringify(val).slice(0, 60)}</code>;
        return <span className="text-slate-200">{String(val)}</span>;
      }
    }))
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Quotations"
        subtitle="Inspects crr_quotations dynamically using verified database columns only"
        badge={schemaVerified ? `${quotations.length} QUOTATIONS` : 'SCHEMA PENDING'}
      />

      {!schemaVerified && (
        <IntegrationPendingBanner
          title="crr_quotations Schema Verification & Backend Persistence Pending"
          message={
            errorDetail
              ? `Supabase query returned: ${errorDetail}. No column definitions for crr_quotations exist in the repository, and the business-user app currently stores quotations only in browser localStorage.`
              : note ||
                'crr_quotations column definitions were not provided in the repository schema, and the business-user RateInputModal / QuotationManager currently save quotations only in localStorage.'
          }
        />
      )}

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search quotation records..."
        orgFilter={orgFilter}
        onOrgFilterChange={setOrgFilter}
        organizations={orgs}
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={dynamicCols}
        rows={filtered}
        rowKey={(r, i) => String(r.id || i)}
        isLoading={loading}
        error={error}
        emptyTitle={tableExists ? 'No quotations stored in crr_quotations' : 'crr_quotations table unavailable'}
        emptySubtitle="Once crr_quotations schema is verified and business-user quotation persistence is wired to Supabase, records will appear here automatically."
        onRowClick={setSelected}
      />

      <AdminDetailDrawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Quotation Raw Record"
        subtitle={selected?._orgName || ''}
      >
        {selected && (
          <pre className="p-4 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-cyan-200 overflow-x-auto">
            {JSON.stringify(selected, null, 2)}
          </pre>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
