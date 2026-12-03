import React, { useEffect, useState } from 'react';
import { ShieldCheck, Users } from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { AdminOrgMembership, AdminUserRecord } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  ColumnDef,
  StatusBadge,
  IntegrationPendingBanner,
  formatDateTime
} from '../components/AdminUI';

export const AdminUsersPage: React.FC = () => {
  const [viewMode, setViewMode] = useState<'memberships' | 'auth_users'>('memberships');
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [memberships, setMemberships] = useState<AdminOrgMembership[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getUsers();
    if (!res.ok) {
      setError(res.error);
    } else {
      setUsers(res.users);
      setMemberships(res.memberships);
      setWarnings(res.warnings);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const uniqueOrgs = Array.from(
    new Map(memberships.map((m) => [m.organisation_id, { id: m.organisation_id, organization_name: m.organization_name }])).values()
  );

  const filteredMemberships = memberships.filter((m) => {
    const matchesOrg = orgFilter === 'all' || m.organisation_id === orgFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      (m.user_email || '').toLowerCase().includes(q) ||
      m.user_id.toLowerCase().includes(q) ||
      m.organization_name.toLowerCase().includes(q) ||
      m.role.toLowerCase().includes(q);
    return matchesOrg && matchesSearch;
  });

  const filteredUsers = users.filter((u) => {
    const q = search.toLowerCase();
    return (
      u.email.toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q) ||
      u.memberships.some((m) => m.organization_name.toLowerCase().includes(q))
    );
  });

  const membershipCols: ColumnDef<AdminOrgMembership>[] = [
    {
      key: 'user',
      header: 'User (Auth ID / Email)',
      render: (m) => (
        <div>
          <p className="font-bold text-white">{m.user_email || 'Auth email unavailable'}</p>
          <p className="text-[10px] font-mono text-slate-400">{m.user_id}</p>
        </div>
      )
    },
    {
      key: 'org',
      header: 'Organization',
      render: (m) => (
        <div>
          <p className="font-semibold text-cyan-300">{m.organization_name}</p>
          <p className="text-[10px] text-slate-400">{m.industry_vertical || '—'}</p>
        </div>
      )
    },
    {
      key: 'role',
      header: 'Org Membership Role',
      render: (m) => <StatusBadge value={m.role} tone="purple" />
    },
    {
      key: 'created',
      header: 'Joined At',
      render: (m) => <span className="text-[11px] text-slate-400">{formatDateTime(m.created_at)}</span>
    }
  ];

  const userCols: ColumnDef<AdminUserRecord>[] = [
    {
      key: 'email',
      header: 'Supabase Auth User',
      render: (u) => (
        <div>
          <p className="font-bold text-white">{u.email || 'No email'}</p>
          <p className="text-[10px] font-mono text-slate-400">{u.id}</p>
        </div>
      )
    },
    {
      key: 'platform_role',
      header: 'Platform Access',
      render: (u) =>
        u.platform_admin ? (
          <StatusBadge value={u.platform_role || 'platform_admin'} tone="emerald" />
        ) : (
          <span className="text-[11px] text-slate-500">Standard User (Not Admin)</span>
        )
    },
    {
      key: 'orgs',
      header: 'Organization Memberships',
      render: (u) =>
        u.memberships.length === 0 ? (
          <span className="text-[11px] text-slate-500">None</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {u.memberships.map((m) => (
              <span key={`${u.id}-${m.organisation_id}`} className="text-[10px] px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-200">
                {m.organization_name} ({m.role})
              </span>
            ))}
          </div>
        )
    },
    {
      key: 'last_signin',
      header: 'Last Sign In',
      render: (u) => <span className="text-[11px] text-slate-400">{formatDateTime(u.last_sign_in_at)}</span>
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Users & Access"
        subtitle="Inspect crr_organization_members alongside server-side Supabase Auth users and platform-admin privileges"
        badge={`${users.length} AUTH USERS • ${memberships.length} MEMBERSHIPS`}
        actions={
          <div className="flex rounded-xl liquid-glass-pill p-1 border border-white/10 text-xs">
            <button
              onClick={() => setViewMode('memberships')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                viewMode === 'memberships' ? 'bg-cyan-500/20 text-cyan-300 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Org Memberships</span>
            </button>
            <button
              onClick={() => setViewMode('auth_users')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                viewMode === 'auth_users' ? 'bg-purple-500/20 text-purple-300 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Auth Users & Admins</span>
            </button>
          </div>
        }
      />

      {warnings.length > 0 && (
        <IntegrationPendingBanner title="Access Lookup Notices" message={warnings.join(' • ')} />
      )}

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by user email, UUID, organization, or role..."
        orgFilter={viewMode === 'memberships' ? orgFilter : undefined}
        onOrgFilterChange={viewMode === 'memberships' ? setOrgFilter : undefined}
        organizations={viewMode === 'memberships' ? uniqueOrgs : undefined}
        onRefresh={load}
        isLoading={loading}
      />

      {viewMode === 'memberships' ? (
        <AdminDataTable
          columns={membershipCols}
          rows={filteredMemberships}
          rowKey={(m) => `${m.organisation_id}:${m.user_id}`}
          isLoading={loading}
          error={error}
          emptyTitle="No organization memberships found"
          emptySubtitle="crr_organization_members currently has no matching records."
        />
      ) : (
        <AdminDataTable
          columns={userCols}
          rows={filteredUsers}
          rowKey={(u) => u.id}
          isLoading={loading}
          error={error}
          emptyTitle="No Supabase Auth users found"
        />
      )}
    </div>
  );
};
