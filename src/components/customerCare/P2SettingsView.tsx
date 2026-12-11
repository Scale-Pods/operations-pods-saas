import React, { useState } from 'react';
import { Plus, Edit3, Power, AlertCircle, Save, X } from 'lucide-react';
import { CcServiceType } from '../../types/customerCare';
import {
  createServiceType,
  toggleServiceTypeActive,
  updateServiceType,
} from '../../lib/customerCareApi';
import { P2ChannelSettingsSection } from './P2ChannelSettingsSection';

interface P2SettingsViewProps {
  organisationId: string;
  serviceTypes: CcServiceType[];
  onServiceTypesChanged: () => void;
}

export const P2SettingsView: React.FC<P2SettingsViewProps> = ({
  organisationId,
  serviceTypes,
  onServiceTypesChanged,
}) => {
  const [settingsTab, setSettingsTab] = useState<'service_types' | 'channels'>('service_types');
  const [editing, setEditing] = useState<CcServiceType | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setIsCreating(true);
    setServiceName('');
    setDescription('');
    setIsActive(true);
    setError(null);
  };

  const openEdit = (st: CcServiceType) => {
    setIsCreating(false);
    setEditing(st);
    setServiceName(st.service_name);
    setDescription(st.description || '');
    setIsActive(st.is_active !== false);
    setError(null);
  };

  const closeForm = () => {
    setIsCreating(false);
    setEditing(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceName.trim()) {
      setError('Service name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await updateServiceType(organisationId, editing.id, {
          organisationId,
          service_name: serviceName,
          description,
          is_active: isActive,
        });
      } else {
        await createServiceType({
          organisationId,
          service_name: serviceName,
          description,
          is_active: isActive,
        });
      }
      onServiceTypesChanged();
      closeForm();
    } catch (err: any) {
      setError(err?.message || 'Failed to save service type.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (st: CcServiceType) => {
    setError(null);
    try {
      await toggleServiceTypeActive(organisationId, st.id, !(st.is_active !== false));
      onServiceTypesChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update service type status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Service Desk Settings
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage service types and communication channel accounts
          </p>
        </div>
        {settingsTab === 'service_types' && (
          <button
            onClick={openCreate}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            Add Service Type
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => setSettingsTab('service_types')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            settingsTab === 'service_types'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Service Types
        </button>
        <button
          onClick={() => setSettingsTab('channels')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            settingsTab === 'channels'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Channel Settings
        </button>
      </div>

      {settingsTab === 'channels' ? (
        <P2ChannelSettingsSection organisationId={organisationId} />
      ) : (
      <>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {(isCreating || editing) && (
        <form
          onSubmit={handleSave}
          className="liquid-glass-card rounded-2xl p-5 border border-cyan-400/30 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">
              {editing ? 'Edit Service Type' : 'New Service Type'}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              className="p-1 rounded-lg text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Service Name *
              </label>
              <input
                type="text"
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                required
                placeholder="e.g. Billing Inquiry, Technical Support"
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional description"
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
                onClick={closeForm}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {serviceTypes.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No service types configured yet.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                <th className="py-3 px-4">Service Name</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {serviceTypes.map((st) => {
                const active = st.is_active !== false;
                return (
                  <tr key={st.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4 text-white font-medium">
                      {st.service_name}
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs">
                      {st.description || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-full border ${
                          active
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-500/20 text-slate-400 border-slate-500/30'
                        }`}
                      >
                        {active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        onClick={() => openEdit(st)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white inline-flex items-center"
                        title="Edit"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleToggle(st)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white inline-flex items-center"
                        title={active ? 'Deactivate' : 'Activate'}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      </>
      )}
    </div>
  );
};
