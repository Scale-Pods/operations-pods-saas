import React, { useState, useEffect } from 'react';
import { Plus, Edit3, Power, AlertCircle, Save, X, CheckCircle2, RefreshCw } from 'lucide-react';
import { CcIndustryPack, CcServiceType } from '../../types/customerCare';
import {
  createServiceType,
  fetchIndustryPacks,
  fetchMyP2Organisations,
  setOrganisationIndustryPack,
  toggleServiceTypeActive,
  updateServiceType,
} from '../../lib/customerCareApi';
import { P2ChannelSettingsSection } from './P2ChannelSettingsSection';
import { P2ChannelIntegrationsSection } from './P2ChannelIntegrationsSection';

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
  const [settingsTab, setSettingsTab] = useState<'service_types' | 'channels' | 'channel_integrations'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('meta_oauth') ? 'channel_integrations' : 'service_types';
  });
  const [editing, setEditing] = useState<CcServiceType | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [packs, setPacks] = useState<CcIndustryPack[]>([]);
  const [selectedPackId, setSelectedPackId] = useState<string>('');
  const [packLoading, setPackLoading] = useState<boolean>(false);
  const [packSaving, setPackSaving] = useState<boolean>(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [packSuccess, setPackSuccess] = useState<string | null>(null);
  const [showReviewerDemo, setShowReviewerDemo] = useState<boolean>(false);

  useEffect(() => {
    if (!organisationId) return;
    let cancelled = false;
    setPackLoading(true);
    setPackError(null);
    Promise.all([
      fetchIndustryPacks(organisationId),
      fetchMyP2Organisations(),
    ])
      .then(([packList, orgs]) => {
        if (cancelled) return;
        setPacks(packList || []);
        const currentOrg = (orgs || []).find((o) => o.id === organisationId);
        setSelectedPackId(currentOrg?.industry_pack_id || '');
      })
      .catch((err) => {
        if (!cancelled) {
          setPackError(err instanceof Error ? err.message : 'Failed to load industry packs.');
        }
      })
      .finally(() => {
        if (!cancelled) setPackLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [organisationId]);

  const handleSavePack = async () => {
    setPackSaving(true);
    setPackError(null);
    setPackSuccess(null);
    try {
      await setOrganisationIndustryPack(organisationId, selectedPackId || null);
      setPackSuccess('Industry Intelligence Pack updated.');
    } catch (err) {
      setPackError(err instanceof Error ? err.message : 'Failed to save industry pack.');
    } finally {
      setPackSaving(false);
    }
  };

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
              : 'p2-settings-tab-inactive bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Service Types
        </button>
        <button
          onClick={() => setSettingsTab('channels')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            settingsTab === 'channels'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'p2-settings-tab-inactive bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Channel Settings
        </button>
        <button
          onClick={() => setSettingsTab('channel_integrations')}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
            settingsTab === 'channel_integrations'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'p2-settings-tab-inactive bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          Channel Integrations
        </button>
        <button
          onClick={() => setShowReviewerDemo(true)}
          className="px-4 py-2 rounded-xl text-sm font-medium bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 border border-white/15 transition-colors"
        >
          Reviewer Demo
        </button>
      </div>

      {settingsTab === 'channels' ? (
        <P2ChannelSettingsSection organisationId={organisationId} />
      ) : settingsTab === 'channel_integrations' ? (
        <P2ChannelIntegrationsSection organisationId={organisationId} />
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

      {/* Industry Intelligence Pack */}
      <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-white">Industry Intelligence Pack</h3>
          <p className="text-xs text-slate-400 mt-1">
            Maintained by ScalePods. Used only when your Knowledge Base has no answer. Answers from it are always reviewed by your team before being sent.
          </p>
        </div>

        {packError && (
          <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{packError}</span>
          </div>
        )}

        {packSuccess && (
          <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{packSuccess}</span>
          </div>
        )}

        {packLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-2">
            <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Loading industry packs...</span>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <select
              value={selectedPackId}
              onChange={(e) => {
                setSelectedPackId(e.target.value);
                setPackSuccess(null);
              }}
              aria-label="Industry Intelligence Pack"
              className="flex-1 px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            >
              <option value="">None</option>
              {packs.map((pack) => (
                <option key={pack.id} value={pack.id}>
                  {pack.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSavePack}
              disabled={packSaving}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{packSaving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Reviewer Demo Popup */}
      {showReviewerDemo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="liquid-glass-card rounded-2xl border border-white/15 max-w-2xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-semibold text-white">Reviewer Demo</h2>
              <button
                onClick={() => setShowReviewerDemo(false)}
                className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors"
              >
                Close
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm text-slate-200 leading-relaxed">{`ScalePods Customer Support is a web app that lets businesses receive and answer
customer messages sent to their Facebook Page.

URL: https://operations-pod-saas.vercel.app/
Test login: harika@scalepods.co / Harika@123
Meta integration: We use Facebook Login to connect a Page.

Steps to test:
1. Click "Settings" in the left sidebar and open "Channel Integrations".
2. When asked to log in, use the test login above.
3. Click "Connect Facebook". Log in with Facebook and grant the permissions.
4. pages_show_list: your Pages appear in a dropdown. Select your Page.
5. pages_manage_metadata: click "Save Page". This subscribes our app to the
   Page's message webhooks.
6. pages_messaging: from a personal Facebook account, send a message to the
   Page you connected.
7. In the left sidebar, open "Tickets". The message appears as a ticket.
8. Open the ticket, type a reply and click "Send". The reply arrives in Messenger.`}</pre>
          </div>
        </div>
      )}
    </div>
  );
};
