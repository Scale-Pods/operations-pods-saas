import React, { useEffect, useState } from 'react';
import { Building2, Save, CheckCircle2, AlertCircle } from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { AdminOrganization } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  StatusBadge,
  formatDateTime
} from '../components/AdminUI';

export const AdminOrganizationsPage: React.FC = () => {
  const [orgs, setOrgs] = useState<AdminOrganization[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminOrganization | null>(null);

  // Edit state in drawer
  const [editIndustry, setEditIndustry] = useState('');
  const [editCurrency, setEditCurrency] = useState('');
  const [editTimezone, setEditTimezone] = useState('');
  const [editWindowDays, setEditWindowDays] = useState<number>(7);
  const [editContact, setEditContact] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getOrganizations();
    if (!res.ok) setError(res.error);
    else setOrgs(res.organizations);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const openDetails = (org: AdminOrganization) => {
    setSelected(org);
    setEditIndustry(org.industry_vertical || '');
    setEditCurrency(org.currency || 'USD');
    setEditTimezone(org.timezone || '');
    setEditWindowDays(org.prediction_window_days ?? 7);
    setEditContact(org.salesperson_notification_contact || '');
    setSaveNotice(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setSaveNotice(null);
    const res = await adminApi.updateOrganization(selected.id, {
      industry_vertical: editIndustry,
      currency: editCurrency,
      timezone: editTimezone,
      prediction_window_days: editWindowDays,
      salesperson_notification_contact: editContact
    });
    if (res.ok) {
      setSaveNotice({ ok: true, text: 'Organization settings updated.' });
      await load();
      setSelected((prev) => (prev ? { ...prev, ...res.organization } : null));
    } else {
      setSaveNotice({ ok: false, text: res.error });
    }
    setSaving(false);
  };

  const filtered = orgs.filter((o) => {
    const q = search.toLowerCase();
    return (
      o.organization_name.toLowerCase().includes(q) ||
      (o.legal_entity_name || '').toLowerCase().includes(q) ||
      (o.industry_vertical || '').toLowerCase().includes(q) ||
      (o._orgSlug || '').toLowerCase().includes(q)
    );
  });

  const columns: ColumnDef<AdminOrganization>[] = [
    {
      key: 'name',
      header: 'Organization',
      render: (org) => (
        <div>
          <p className="font-bold text-white">{org.organization_name}</p>
          <p className="text-[11px] text-slate-400">
            Slug: <code className="text-cyan-300">{org._orgSlug || '—'}</code>
          </p>
        </div>
      )
    },
    {
      key: 'industry',
      header: 'Industry & Currency',
      render: (org) => (
        <div>
          <p className="text-slate-200">{org.industry_vertical || '—'}</p>
          <p className="text-[11px] text-slate-400">
            {org.currency || 'USD'} • {org.timezone || 'No timezone'}
          </p>
        </div>
      )
    },
    {
      key: 'window',
      header: 'Prediction Window',
      render: (org) => (
        <span className="font-mono text-cyan-300">{org.prediction_window_days ?? 7} days</span>
      )
    },
    {
      key: 'counts',
      header: 'Operational Volume',
      render: (org) => (
        <div className="text-[11px] space-y-0.5">
          <p>
            <strong className="text-white">{org._counts?.customers ?? 0}</strong> customers •{' '}
            <strong className="text-cyan-300">{org._counts?.orders ?? 0}</strong> orders
          </p>
          <p className="text-slate-400">
            {org._counts?.predictions ?? 0} predictions • {org._counts?.members ?? 0} members
          </p>
        </div>
      )
    },
    {
      key: 'tables',
      header: 'Dynamic Tables',
      render: (org) => (
        <StatusBadge
          value={org._tables?.orders?.exists ? 'Provisioned' : 'Not Provisioned'}
          tone={org._tables?.orders?.exists ? 'emerald' : 'amber'}
        />
      )
    },
    {
      key: 'created',
      header: 'Created',
      render: (org) => <span className="text-[11px] text-slate-400">{formatDateTime(org.created_at)}</span>
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Organizations"
        subtitle="View all registered tenant organizations in crr_organizations and manage supported settings"
        badge={`${orgs.length} ORGANIZATIONS`}
      />

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by organization name, legal entity, slug, or industry..."
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={columns}
        rows={filtered}
        rowKey={(org) => org.id}
        isLoading={loading}
        error={error}
        emptyTitle="No organizations match your search"
        onRowClick={openDetails}
      />

      <AdminDetailDrawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.organization_name || 'Organization Details'}
        subtitle={`ID: ${selected?.id || ''}`}
      >
        {selected && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Legal Entity</span>
                <p className="font-semibold text-white">{selected.legal_entity_name || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Created By (UUID)</span>
                <p className="font-mono text-[11px] text-slate-300 truncate">{selected.created_by || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Created At</span>
                <p className="text-slate-200">{formatDateTime(selected.created_at)}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Updated At</span>
                <p className="text-slate-200">{formatDateTime(selected.updated_at)}</p>
              </div>
            </div>

            {/* Dynamic Table Verification */}
            <div className="space-y-2">
              <h3 className="font-bold text-white flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-cyan-400" />
                <span>Per-Organization Table Architecture</span>
              </h3>
              <div className="space-y-1.5">
                {(['orders', 'predictions', 'outreach'] as const).map((kind) => {
                  const t = selected._tables?.[kind];
                  return (
                    <div key={kind} className="p-2.5 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] uppercase text-slate-400 block">{kind}</span>
                        <code className="font-mono text-cyan-200">{t?.table || 'N/A'}</code>
                      </div>
                      <div className="text-right">
                        <StatusBadge value={t?.exists ? `${t.count} rows` : 'Missing'} tone={t?.exists ? 'emerald' : 'amber'} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Update Supported Settings */}
            <form onSubmit={handleSaveSettings} className="space-y-3 p-4 rounded-xl bg-white/[0.03] border border-white/10">
              <h3 className="font-bold text-white">Update Supported Settings</h3>
              {saveNotice && (
                <div
                  className={`p-2.5 rounded-lg border flex items-center gap-2 ${
                    saveNotice.ok
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {saveNotice.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                  <span>{saveNotice.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Industry Vertical</label>
                  <input
                    type="text"
                    value={editIndustry}
                    onChange={(e) => setEditIndustry(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl liquid-glass-input"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Currency</label>
                  <input
                    type="text"
                    value={editCurrency}
                    onChange={(e) => setEditCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl liquid-glass-input"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Timezone</label>
                  <input
                    type="text"
                    value={editTimezone}
                    onChange={(e) => setEditTimezone(e.target.value)}
                    placeholder="e.g. Asia/Kolkata"
                    className="w-full px-3 py-2 rounded-xl liquid-glass-input"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Prediction Window (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={editWindowDays}
                    onChange={(e) => setEditWindowDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl liquid-glass-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Salesperson Notification Contact</label>
                <input
                  type="text"
                  value={editContact}
                  onChange={(e) => setEditContact(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl liquid-glass-input"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl font-bold glass-btn-primary flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </form>

            {/* Raw Settings JSON */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase text-slate-400">Organization Settings (Sanitized)</span>
              <pre className="p-3 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-cyan-200 overflow-x-auto">
                {JSON.stringify(selected.settings || {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
