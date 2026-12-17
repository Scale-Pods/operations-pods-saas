import React, { useEffect, useState, useCallback } from 'react';
import {
  UserPlus,
  Edit3,
  Power,
  Trash2,
  AlertCircle,
  RefreshCw,
  X,
  Save,
  Check,
} from 'lucide-react';
import {
  CcCustomRole,
  CcTeamMember,
  MemberAvailability,
  P2Role,
} from '../../types/customerCare';
import {
  acceptTeamInvitation,
  createCustomRole,
  fetchCustomRoles,
  fetchTeamMembers,
  inviteTeamMember,
  removeTeamMember,
  revokeTeamInvitation,
  toggleTeamMemberStatus,
  updateTeamMember,
} from '../../lib/customerCareApi';
import { formatMemberRole } from './memberDisplay';

interface P2TeamManagementViewProps {
  organisationId: string;
}

const ROLES: Array<{ value: P2Role; label: string }> = [
  // { value: 'owner', label: 'Organization Owner' },
  // { value: 'admin', label: 'Admin' },
  // { value: 'manager', label: 'Manager' },
  // { value: 'support_agent', label: 'Support Agent' },
  // { value: 'frontend_developer', label: 'Frontend Developer' },
  // { value: 'backend_developer', label: 'Backend Developer' },
  // { value: 'payment_developer', label: 'Payment Issue Developer' },
  // { value: 'mobile_developer', label: 'Mobile Developer' },
  // { value: 'database_developer', label: 'Database Developer' },
  // { value: 'security_engineer', label: 'Security Engineer' },
];

export const P2TeamManagementView: React.FC<P2TeamManagementViewProps> = ({
  organisationId,
}) => {
  const [members, setMembers] = useState<CcTeamMember[]>([]);
  const [customRoles, setCustomRoles] = useState<CcCustomRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<CcTeamMember | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [availability, setAvailability] = useState<MemberAvailability>('available');
  const [role, setRole] = useState<P2Role>('support_agent');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [roleSaving, setRoleSaving] = useState(false);
  const [roleModalError, setRoleModalError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    if (!organisationId) return;
    setLoading(true);
    setError(null);
    try {
      const [data, roles] = await Promise.all([
        fetchTeamMembers(organisationId),
        fetchCustomRoles(organisationId).catch(() => []),
      ]);
      setMembers(data);
      setCustomRoles(roles);
    } catch (err: any) {
      setError(err?.message || 'Failed to load team members.');
    } finally {
      setLoading(false);
    }
  }, [organisationId]);

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRoleName.trim();
    if (!trimmed) {
      setRoleModalError('Role name is required.');
      return;
    }
    setRoleSaving(true);
    setRoleModalError(null);
    try {
      const created = await createCustomRole(organisationId, trimmed);
      setCustomRoles((prev) => [...prev, created]);
      setRole(created.role_key);
      setIsRoleModalOpen(false);
    } catch (err: any) {
      setRoleModalError(err?.message || 'Failed to create role.');
    } finally {
      setRoleSaving(false);
    }
  };

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const openInvite = () => {
    setEditing(null);
    setFullName('');
    setEmail('');
    setAvailability('available');
    setRole('support_agent');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEdit = (m: CcTeamMember) => {
    setEditing(m);
    setFullName(m.full_name);
    setEmail(m.email);
    setAvailability(m.availability || 'available');
    setRole(m.role);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim() || !email.trim()) {
      setFormError('Name and email are required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        organisationId,
        full_name: fullName,
        email,
        availability,
        role,
      };
      if (editing) {
        await updateTeamMember(organisationId, editing.id, payload);
      } else {
        await inviteTeamMember(payload);
      }
      setIsModalOpen(false);
      loadMembers();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save team member.');
    } finally {
      setSaving(false);
    }
  };

  const handleAccept = async (m: CcTeamMember) => {
    setError(null);
    try {
      await acceptTeamInvitation(organisationId, m.id);
      loadMembers();
    } catch (err: any) {
      setError(err?.message || 'Failed to accept invitation.');
    }
  };

  const handleToggleStatus = async (m: CcTeamMember) => {
    setError(null);
    try {
      await toggleTeamMemberStatus(organisationId, m.id, !m.is_active);
      loadMembers();
    } catch (err: any) {
      setError(err?.message || 'Failed to update member status.');
    }
  };

  const handleRevoke = async (m: CcTeamMember) => {
    setError(null);
    try {
      await revokeTeamInvitation(organisationId, m.id);
      loadMembers();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke invitation.');
    }
  };

  const handleRemove = async (m: CcTeamMember) => {
    setError(null);
    try {
      await removeTeamMember(organisationId, m.id);
      loadMembers();
    } catch (err: any) {
      setError(err?.message || 'Failed to remove member.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Team Management</h1>
          <p className="text-sm text-slate-400 mt-1">
            {members.length} team member{members.length === 1 ? '' : 's'} · Roles, workload & availability
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadMembers}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 text-sm flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          <button
            onClick={openInvite}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <UserPlus className="w-4 h-4" /> Invite Member
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
            <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
            <span>Loading team members...</span>
          </div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No team members yet. Invite your first team member.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Availability</th>
                  <th className="py-3 px-4">Open Tickets</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4">
                      <div className="text-white font-medium">{m.full_name}</div>
                      <div className="text-xs text-slate-400">{m.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-cyan-300">
                      {customRoles.find((r) => r.role_key === m.role)?.role_label || formatMemberRole(m.role)}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-slate-300">
                      {(m.availability || 'available').replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">
                      {m.open_ticket_count ?? 0}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize">
                      <span
                        className={`px-2 py-0.5 rounded-full border ${
                          !m.is_active
                            ? 'bg-slate-500/20 text-slate-400 border-slate-500/30'
                            : m.invitation_status === 'pending'
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                            : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {!m.is_active ? 'inactive' : m.invitation_status || 'active'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5">
                      {m.invitation_status === 'pending' && (
                        <>
                          <button
                            onClick={() => handleAccept(m)}
                            className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 inline-flex"
                            title="Accept Invitation"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleRevoke(m)}
                            className="px-2 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-xs inline-flex"
                            title="Revoke Invitation"
                          >
                            Revoke
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => openEdit(m)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 inline-flex"
                        title="Edit"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      {m.role !== 'owner' && (
                        <>
                          <button
                            onClick={() => handleToggleStatus(m)}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 inline-flex"
                            title={m.is_active ? 'Deactivate' : 'Activate'}
                          >
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleRemove(m)}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 inline-flex"
                            title="Remove Member"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                {editing ? 'Edit Team Member' : 'Invite Team Member'}
              </h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
                  {formError}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Full Name *</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Email *</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={Boolean(editing)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Role</label>
                  <select
                    value={role}
                    onChange={(e) => {
                      if (e.target.value === '__add_new__') {
                        setNewRoleName('');
                        setRoleModalError(null);
                        setIsRoleModalOpen(true);
                        return;
                      }
                      setRole(e.target.value as P2Role);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    {ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                    {customRoles.map((r) => (
                      <option key={r.id} value={r.role_key}>
                        {r.role_label}
                      </option>
                    ))}
                    <option value="__add_new__">+ Add New Role</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Availability</label>
                  <select
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value as MemberAvailability)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    <option value="available">Available</option>
                    <option value="busy">Busy</option>
                    <option value="offline">Offline</option>
                    <option value="on_leave">On Leave</option>
                  </select>
                </div>
                
              </div>
              
              
              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Send Invitation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isRoleModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Add New Role</h3>
              <button
                type="button"
                onClick={() => setIsRoleModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRole} className="p-5 space-y-4">
              {roleModalError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">
                  {roleModalError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Role Name *
                </label>
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="e.g. Billing Specialist"
                  required
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRoleModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/10 text-slate-200 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={roleSaving}
                  className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold"
                >
                  {roleSaving ? 'Saving...' : 'Save Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};