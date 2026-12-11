import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Edit3,
  Power,
  AlertCircle,
  Save,
  X,
  RefreshCw,
  Mail,
  MessageCircle,
} from 'lucide-react';
import { CcChannelAccount, TicketSourceChannel } from '../../types/customerCare';
import {
  createChannelAccount,
  fetchChannelAccounts,
  toggleChannelAccountActive,
  updateChannelAccount,
} from '../../lib/customerCareApi';

interface P2ChannelSettingsSectionProps {
  organisationId: string;
}

export const P2ChannelSettingsSection: React.FC<P2ChannelSettingsSectionProps> = ({
  organisationId,
}) => {
  const [accounts, setAccounts] = useState<CcChannelAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<CcChannelAccount | null>(null);
  const [channel, setChannel] = useState<TicketSourceChannel>('email');
  const [accountName, setAccountName] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [provider, setProvider] = useState('');
  const [providerAccountId, setProviderAccountId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    if (!organisationId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchChannelAccounts(organisationId);
      setAccounts(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load channel accounts.');
    } finally {
      setLoading(false);
    }
  }, [organisationId]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const openCreate = () => {
    setEditing(null);
    setChannel('email');
    setAccountName('');
    setEmailAddress('');
    setProvider('');
    setProviderAccountId('');
    setIsActive(true);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEdit = (acc: CcChannelAccount) => {
    setEditing(acc);
    setChannel(acc.channel);
    setAccountName(acc.account_name);
    setEmailAddress(acc.email_address || '');
    setProvider(acc.provider || '');
    setProviderAccountId(acc.provider_account_id || '');
    setIsActive(acc.is_active);
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!accountName.trim()) {
      setFormError('Account name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        organisationId,
        channel,
        account_name: accountName,
        email_address: channel === 'email' ? emailAddress || null : null,
        provider: provider || null,
        provider_account_id: providerAccountId || null,
        is_active: isActive,
      };
      if (editing) {
        await updateChannelAccount(organisationId, editing.id, payload);
      } else {
        await createChannelAccount(payload);
      }
      setIsFormOpen(false);
      loadAccounts();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save channel account.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (acc: CcChannelAccount) => {
    setError(null);
    try {
      await toggleChannelAccountActive(organisationId, acc.id, !acc.is_active);
      loadAccounts();
    } catch (err: any) {
      setError(err?.message || 'Failed to update channel status.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-400">
          Configure Email and WhatsApp channel accounts. Provider credentials and live sync require backend integration.
        </p>
        <button
          onClick={openCreate}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
        >
          <Plus className="w-4 h-4" />
          Add Channel Account
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {isFormOpen && (
        <form
          onSubmit={handleSave}
          className="liquid-glass-card rounded-2xl p-5 border border-cyan-400/30 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">
              {editing ? 'Edit Channel Account' : 'New Channel Account'}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Channel *</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as TicketSourceChannel)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Account Name *
              </label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                required
                placeholder="e.g. Support Inbox"
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {channel === 'email' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  value={emailAddress}
                  onChange={(e) => setEmailAddress(e.target.value)}
                  placeholder="support@company.com"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Provider</label>
              <input
                type="text"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder={channel === 'email' ? 'e.g. Gmail / SMTP' : 'e.g. Meta Cloud API'}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Provider Account ID
              </label>
              <input
                type="text"
                value={providerAccountId}
                onChange={(e) => setProviderAccountId(e.target.value)}
                placeholder="Optional ID"
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-white/20 bg-slate-900"
              />
              Active
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-white/10 text-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Account'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-slate-300">
            <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Loading channel accounts...</span>
          </div>
        ) : accounts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No channel accounts configured yet.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                <th className="py-3 px-4">Channel</th>
                <th className="py-3 px-4">Account Name</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4">Connection</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Synced</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {accounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-white/[0.03]">
                  <td className="py-3 px-4 capitalize text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      {acc.channel === 'email' ? (
                        <Mail className="w-3.5 h-3.5 text-cyan-400" />
                      ) : (
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      {acc.channel}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-white font-medium">
                    <div>{acc.account_name}</div>
                    {acc.email_address && (
                      <div className="text-xs text-slate-400">{acc.email_address}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-300">{acc.provider || '—'}</td>
                  <td className="py-3 px-4 text-xs">
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      {acc.last_synced_at ? 'Synced' : 'Not Connected'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded-full border ${
                        acc.is_active
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                          : 'bg-slate-500/20 text-slate-400 border-slate-500/30'
                      }`}
                    >
                      {acc.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-400">
                    {acc.last_synced_at
                      ? new Date(acc.last_synced_at).toLocaleString()
                      : 'Never'}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      onClick={() => openEdit(acc)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white inline-flex"
                      title="Edit"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleToggle(acc)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white inline-flex"
                      title={acc.is_active ? 'Deactivate' : 'Activate'}
                    >
                      <Power className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
