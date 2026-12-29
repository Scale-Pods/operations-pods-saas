import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Megaphone,
  X,
  Save,
  Users,
  Edit3,
  Info,
  Ban,
  Trash2,
} from 'lucide-react';
import {
  CcCampaign,
  CcCampaignFilters,
  CcCampaignRecipient,
  CcCampaignStats,
  SegmentCriteria,
} from '../../types/customerCare';
import {
  cancelCampaign,
  countMatchingSegmentCustomers,
  createCampaign,
  createCustomerSegment,
  deleteCustomerSegment,
  fetchCampaignsPaginated,
  fetchChannelAccounts,
  getCampaignStats,
  listCampaignRecipients,
  listCustomerSegments,
  updateCampaign,
  updateCustomerSegment,
  type CcCustomerSegment,
} from '../../lib/customerCareApi';

interface P2CampaignsViewProps {
  organisationId: string;
}

export const P2CampaignsView: React.FC<P2CampaignsViewProps> = ({
  organisationId,
}) => {
  const [subTab, setSubTab] = useState<'campaigns' | 'segments'>('campaigns');
  const [hasActiveEmailChannel, setHasActiveEmailChannel] = useState<boolean | null>(null);

  // Segments state
  const [segments, setSegments] = useState<CcCustomerSegment[]>([]);
  const [segmentsLoading, setSegmentsLoading] = useState(true);
  const [segmentsError, setSegmentsError] = useState<string | null>(null);
  const [segFormOpen, setSegFormOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<CcCustomerSegment | null>(null);
  const [segFormName, setSegFormName] = useState('');
  const [segFormStatus, setSegFormStatus] = useState('all');
  const [segFormType, setSegFormType] = useState('all');
  const [segFormChannel, setSegFormChannel] = useState('all');
  const [segFormInactiveDays, setSegFormInactiveDays] = useState('');
  const [segFormCount, setSegFormCount] = useState<number | null>(null);
  const [segFormSaving, setSegFormSaving] = useState(false);
  const [segFormError, setSegFormError] = useState<string | null>(null);

  const [filters, setFilters] = useState<CcCampaignFilters>({
    search: '',
    campaignType: 'all',
    channel: 'all',
    status: 'all',
    sortBy: 'created_at',
    sortDir: 'desc',
    page: 1,
    pageSize: 12,
  });

  const [campaigns, setCampaigns] = useState<CcCampaign[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCampaign, setSelectedCampaign] = useState<CcCampaign | null>(null);
  const [campaignStats, setCampaignStats] = useState<CcCampaignStats>({
    sent: 0,
    failed: 0,
    replies: 0,
    renewals: 0,
  });
  const [campaignRecipients, setCampaignRecipients] = useState<CcCampaignRecipient[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<CcCampaign | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form state
  const [campaignName, setCampaignName] = useState('');
  const [campaignType, setCampaignType] = useState('seasonal');
  const [description, setDescription] = useState('');
  const [segmentName, setSegmentName] = useState('');
  const [segStatus, setSegStatus] = useState('all');
  const [segType, setSegType] = useState('all');
  const [segChannel, setSegChannel] = useState('all');
  const [segInactiveDays, setSegInactiveDays] = useState('');
  const [matchingCount, setMatchingCount] = useState<number | null>(null);
  const [repeatMode, setRepeatMode] = useState<'none' | 'yearly' | 'custom'>('yearly');
  const [repeatDays, setRepeatDays] = useState('30');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('');
  const [status, setStatus] = useState<'draft' | 'scheduled'>('draft');
  const [scheduledAt, setScheduledAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadCampaigns = useCallback(async () => {
    if (!organisationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCampaignsPaginated(organisationId, filters);
      setCampaigns(res.campaigns);
      setTotalCount(res.totalCount);
    } catch (err: any) {
      setError(err?.message || 'Failed to load campaigns.');
    } finally {
      setLoading(false);
    }
  }, [organisationId, filters]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const loadSegments = useCallback(async () => {
    if (!organisationId) return;
    setSegmentsLoading(true);
    setSegmentsError(null);
    try {
      const data = await listCustomerSegments(organisationId);
      setSegments(data);
    } catch (err: any) {
      setSegmentsError(err?.message || 'Failed to load segments.');
    } finally {
      setSegmentsLoading(false);
    }
  }, [organisationId]);

  const loadChannelStatus = useCallback(async () => {
    if (!organisationId) return;
    try {
      const accounts = await fetchChannelAccounts(organisationId);
      setHasActiveEmailChannel(
        accounts.some((acc) => acc.channel === 'email' && acc.is_active)
      );
    } catch {
      setHasActiveEmailChannel(null);
    }
  }, [organisationId]);

  useEffect(() => {
    loadSegments();
    loadChannelStatus();
  }, [loadSegments, loadChannelStatus]);

  useEffect(() => {
    if (!segFormOpen || !organisationId) return;
    let active = true;
    const criteria: SegmentCriteria = {};
    if (segFormStatus !== 'all') criteria.status = segFormStatus;
    if (segFormType !== 'all') criteria.customer_type = segFormType;
    if (segFormChannel !== 'all') criteria.preferred_channel = segFormChannel;
    const parsedDays = Number(segFormInactiveDays);
    if (segFormInactiveDays.trim() !== '' && Number.isFinite(parsedDays) && parsedDays > 0) {
      criteria.inactive_days = Math.floor(parsedDays);
    }
    countMatchingSegmentCustomers(organisationId, criteria)
      .then((count) => {
        if (active) setSegFormCount(count);
      })
      .catch(() => {
        if (active) setSegFormCount(null);
      });
    return () => {
      active = false;
    };
  }, [segFormOpen, organisationId, segFormStatus, segFormType, segFormChannel, segFormInactiveDays]);

  useEffect(() => {
    if (!selectedCampaign || !organisationId) return;
    let active = true;
    setDetailLoading(true);
    Promise.all([
      getCampaignStats(organisationId, selectedCampaign.id).catch(() => ({
        sent: 0,
        failed: 0,
        replies: 0,
        renewals: 0,
      })),
      listCampaignRecipients(organisationId, selectedCampaign.id).catch(() => []),
    ])
      .then(([stats, recipients]) => {
        if (!active) return;
        setCampaignStats(stats);
        setCampaignRecipients(recipients);
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCampaign, organisationId]);

  useEffect(() => {
    if (!isFormOpen || !organisationId) return;
    const criteria: SegmentCriteria = {
      status: segStatus !== 'all' ? segStatus : undefined,
      customer_type: segType !== 'all' ? segType : undefined,
      preferred_channel: segChannel !== 'all' ? segChannel : undefined,
    };
    countMatchingSegmentCustomers(organisationId, criteria)
      .then(setMatchingCount)
      .catch(() => setMatchingCount(null));
  }, [isFormOpen, organisationId, segStatus, segType, segChannel]);

  const openCreate = () => {
    setEditingCampaign(null);
    setCampaignName('');
    setCampaignType('seasonal');
    setDescription('');
    setSegmentName('');
    setSegStatus('all');
    setSegType('all');
    setSegChannel('all');
    setSegInactiveDays('');
    setRepeatMode('yearly');
    setRepeatDays('30');
    setSubject('');
    setMessageTemplate('');
    setStatus('draft');
    setScheduledAt('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEdit = (c: CcCampaign) => {
    setEditingCampaign(c);
    setCampaignName(c.campaign_name);
    setCampaignType(c.campaign_type || 'seasonal');
    setDescription(c.description || '');
    setSegmentName(c.segment_name || '');
    setSegStatus(c.segment_criteria?.status || 'all');
    setSegType(c.segment_criteria?.customer_type || 'all');
    setSegChannel(c.segment_criteria?.preferred_channel || 'all');
    setSegInactiveDays(
      c.segment_criteria?.inactive_days != null ? String(c.segment_criteria.inactive_days) : ''
    );
    const rep = (c as any).repeat_every_days;
    if (rep === 365) {
      setRepeatMode('yearly');
      setRepeatDays('365');
    } else if (typeof rep === 'number' && rep >= 7) {
      setRepeatMode('custom');
      setRepeatDays(String(rep));
    } else {
      setRepeatMode('none');
      setRepeatDays('30');
    }
    setSubject(c.subject || '');
    setMessageTemplate(c.message_template);
    setStatus(c.status === 'scheduled' ? 'scheduled' : 'draft');
    setScheduledAt(c.scheduled_at ? c.scheduled_at.split('T')[0] : '');
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!campaignName.trim()) {
      setFormError('Campaign name is required.');
      return;
    }
    if (!subject.trim()) {
      setFormError('Subject is required.');
      return;
    }
    if (!messageTemplate.trim()) {
      setFormError('Message template is required.');
      return;
    }
    if (status === 'scheduled' && !scheduledAt) {
      setFormError('Scheduled date is required when status is Scheduled.');
      return;
    }

    let repeatEveryDays: number | null = null;
    if (repeatMode === 'yearly') {
      repeatEveryDays = 365;
    } else if (repeatMode === 'custom') {
      const parsed = Number(repeatDays);
      if (!Number.isInteger(parsed) || parsed < 7) {
        setFormError('Repeat interval must be a whole number of 7 or more days.');
        return;
      }
      repeatEveryDays = parsed;
    }

    const segmentCriteria: SegmentCriteria = {};
    if (segStatus !== 'all') segmentCriteria.status = segStatus;
    if (segType !== 'all') segmentCriteria.customer_type = segType;
    if (segChannel !== 'all') segmentCriteria.preferred_channel = segChannel;
    const parsedInactiveDays = Number(segInactiveDays);
    if (segInactiveDays.trim() !== '' && Number.isFinite(parsedInactiveDays) && parsedInactiveDays > 0) {
      segmentCriteria.inactive_days = Math.floor(parsedInactiveDays);
    }

    if (
      status === 'scheduled' &&
      Object.keys(segmentCriteria).length === 0 &&
      !window.confirm(
        `No segment filter is selected. This will schedule the campaign for all ${matchingCount ?? 0} matching customers. Continue?`
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const payload = {
        organisationId,
        campaign_name: campaignName,
        campaign_type: campaignType || 'seasonal',
        description: description || null,
        segment_name: segmentName || null,
        segment_criteria: segmentCriteria,
        channel: 'email' as const,
        subject: subject.trim(),
        message_template: messageTemplate,
        status,
        scheduled_at: scheduledAt || null,
        repeat_every_days: repeatEveryDays,
      };
      if (editingCampaign) {
        const updated = await updateCampaign(organisationId, editingCampaign.id, payload);
        if (selectedCampaign?.id === updated.id) setSelectedCampaign(updated);
      } else {
        await createCampaign(payload);
      }
      setIsFormOpen(false);
      loadCampaigns();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save campaign.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelCampaign = async (id: string) => {
    setCancellingId(id);
    setError(null);
    try {
      const updated = await cancelCampaign(organisationId, id);
      if (selectedCampaign?.id === updated.id) setSelectedCampaign(updated);
      loadCampaigns();
    } catch (err: any) {
      setError(err?.message || 'Failed to cancel campaign.');
    } finally {
      setCancellingId(null);
    }
  };

  const openCreateSegment = () => {
    setEditingSegment(null);
    setSegFormName('');
    setSegFormStatus('all');
    setSegFormType('all');
    setSegFormChannel('all');
    setSegFormInactiveDays('');
    setSegFormError(null);
    setSegFormOpen(true);
  };

  const openEditSegment = (seg: CcCustomerSegment) => {
    setEditingSegment(seg);
    setSegFormName(seg.name);
    setSegFormStatus(seg.criteria?.status || 'all');
    setSegFormType(seg.criteria?.customer_type || 'all');
    setSegFormChannel(seg.criteria?.preferred_channel || 'all');
    setSegFormInactiveDays(
      seg.criteria?.inactive_days != null ? String(seg.criteria.inactive_days) : ''
    );
    setSegFormError(null);
    setSegFormOpen(true);
  };

  const handleSaveSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSegFormError(null);
    if (!segFormName.trim()) {
      setSegFormError('Segment name is required.');
      return;
    }
    const criteria: SegmentCriteria = {};
    if (segFormStatus !== 'all') criteria.status = segFormStatus;
    if (segFormType !== 'all') criteria.customer_type = segFormType;
    if (segFormChannel !== 'all') criteria.preferred_channel = segFormChannel;
    const parsedDays = Number(segFormInactiveDays);
    if (segFormInactiveDays.trim() !== '' && Number.isFinite(parsedDays) && parsedDays > 0) {
      criteria.inactive_days = Math.floor(parsedDays);
    }
    setSegFormSaving(true);
    try {
      if (editingSegment) {
        await updateCustomerSegment(organisationId, editingSegment.id, {
          name: segFormName.trim(),
          criteria,
        });
      } else {
        await createCustomerSegment(organisationId, {
          name: segFormName.trim(),
          criteria,
        });
      }
      setSegFormOpen(false);
      loadSegments();
    } catch (err: any) {
      setSegFormError(err?.message || 'Failed to save segment.');
    } finally {
      setSegFormSaving(false);
    }
  };

  const handleDeleteSegment = async (segId: string) => {
    setSegmentsError(null);
    try {
      await deleteCustomerSegment(organisationId, segId);
      loadSegments();
    } catch (err: any) {
      setSegmentsError(err?.message || 'Failed to delete segment.');
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));

  if (!organisationId) {
    return (
      <div className="liquid-glass-card rounded-2xl p-8 border border-white/15 text-center text-slate-300">
        Select or create an organization to manage campaigns.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Campaigns</h1>
          <p className="text-sm text-slate-400 mt-1">
            {totalCount} campaign{totalCount === 1 ? '' : 's'} · Execution requires backend delivery workflow
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadCampaigns}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={openCreate}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            New Campaign
          </button>
        </div>
      </div>

      {/* Email channel warning */}
      {hasActiveEmailChannel === false && (
        <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-sm flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Emails will not be sent until an email channel is added.</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex gap-2">
        <button
          onClick={() => setSubTab('campaigns')}
          className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'campaigns'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          <Megaphone className="w-4 h-4" />
          Campaigns ({totalCount})
        </button>
        <button
          onClick={() => setSubTab('segments')}
          className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'segments'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          Segments ({segments.length} of 25)
        </button>
      </div>

      {subTab === 'segments' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-400">
              {segments.length} of 25 used
            </p>
            <button
              onClick={openCreateSegment}
              disabled={segments.length >= 25}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              Add Segment
            </button>
          </div>
          {segmentsError && (
            <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {segmentsError}
            </div>
          )}
          <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
            {segmentsLoading ? (
              <div className="p-12 text-center text-slate-400">Loading segments...</div>
            ) : segments.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                No segments yet. Create one to reuse customer filters across campaigns.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Filters</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {segments.map((seg) => (
                    <tr key={seg.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 text-white font-medium">{seg.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        {Object.keys(seg.criteria || {}).length === 0
                          ? 'All customers'
                          : Object.entries(seg.criteria)
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(', ')}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          onClick={() => openEditSegment(seg)}
                          className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </button>
                        <button
                          onClick={() => handleDeleteSegment(seg.id)}
                          className="text-xs text-rose-400 hover:text-rose-300 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <>
      {/* Filters */}
      <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) =>
              setFilters((p) => ({ ...p, search: e.target.value, page: 1 }))
            }
            placeholder="Search campaign name..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>

        <select
          value={filters.campaignType}
          onChange={(e) =>
            setFilters((p) => ({ ...p, campaignType: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Types</option>
          <option value="seasonal">Seasonal</option>
          <option value="dormant_reengagement">Dormant Re-engagement</option>
          <option value="announcement">Announcement</option>
        </select>

        <select
          value={filters.channel}
          onChange={(e) =>
            setFilters((p) => ({ ...p, channel: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Channels</option>
          <option value="email">Email</option>
        </select>

        <select
          value={filters.status}
          onChange={(e) =>
            setFilters((p) => ({ ...p, status: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="scheduled">Scheduled</option>
          <option value="processing">Processing</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
            <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
            <span>Loading campaigns...</span>
          </div>
        ) : error ? (
          <div className="p-6 text-rose-200 bg-rose-500/10 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-rose-400" />
            <span>{error}</span>
          </div>
        ) : campaigns.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No campaigns found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                  <th className="py-3 px-4">Campaign Name</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Scheduled Date</th>
                  <th className="py-3 px-4">Created Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {campaigns.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedCampaign(c)}
                    className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 text-white font-medium">{c.campaign_name}</td>
                    <td className="py-3 px-4 text-slate-300 text-xs capitalize">
                      {(c.campaign_type || '—').replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 text-slate-300 text-xs capitalize">{c.channel}</td>
                    <td className="py-3 px-4 text-xs capitalize">
                      <span className="px-2 py-0.5 rounded-full bg-white/10 text-slate-200 border border-white/15">
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs">
                      {c.scheduled_at ? c.scheduled_at.split('T')[0] : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs">
                      {new Date(c.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <span>
            Page {filters.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={filters.page <= 1}
              onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
              className="p-1.5 rounded-lg bg-white/5 disabled:opacity-40 text-white"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              disabled={filters.page >= totalPages}
              onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
              className="p-1.5 rounded-lg bg-white/5 disabled:opacity-40 text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Campaign Detail Modal */}
        </>
      )}

      {selectedCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl h-full liquid-glass border-l border-white/15 shadow-glass-lg flex flex-col">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-cyan-400" />
                <span className="text-xs uppercase font-semibold text-slate-400">
                  {selectedCampaign.status} · {selectedCampaign.channel}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {(selectedCampaign.status === 'running' || selectedCampaign.status === 'scheduled') && (
                  <button
                    onClick={() => handleCancelCampaign(selectedCampaign.id)}
                    disabled={cancellingId === selectedCampaign.id}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-medium flex items-center gap-1 disabled:opacity-50"
                  >
                    <Ban className="w-3.5 h-3.5" /> Cancel Campaign
                  </button>
                )}
                <button
                  onClick={() => openEdit(selectedCampaign)}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" />{' '}
                  {selectedCampaign.status === 'running' || selectedCampaign.status === 'completed'
                    ? 'View'
                    : 'Edit'}
                </button>
                <button
                  onClick={() => setSelectedCampaign(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div>
                <h2 className="text-xl font-bold text-white">{selectedCampaign.campaign_name}</h2>
                {selectedCampaign.description && (
                  <p className="text-sm text-slate-400 mt-1">{selectedCampaign.description}</p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2">
                <Info className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Campaign execution requires a configured backend delivery workflow. No messages are sent from the browser.
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs">
                <div className="font-semibold uppercase text-slate-400">Segment & Criteria</div>
                <div className="text-white">{selectedCampaign.segment_name || 'Custom Segment'}</div>
                <pre className="text-cyan-200 font-mono overflow-x-auto">
                  {JSON.stringify(selectedCampaign.segment_criteria || {}, null, 2)}
                </pre>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
                <div className="text-xs font-semibold uppercase text-slate-400">Message Template</div>
                {selectedCampaign.subject && (
                  <div className="text-xs text-slate-300 font-medium">
                    Subject: {selectedCampaign.subject}
                  </div>
                )}
                <p className="text-sm text-slate-200 whitespace-pre-wrap">
                  {selectedCampaign.message_template}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4">
                <div className="text-xs font-semibold uppercase text-slate-400">
                  Performance & Recipients
                </div>
                {detailLoading ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-slate-400">
                    <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
                    <span>Loading campaign stats...</span>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      {[
                        {
                          label: 'Pending',
                          value:
                            (campaignStats as any).pending ??
                            campaignRecipients.filter((r) => r.status === 'pending').length,
                          tone: 'text-slate-300',
                        },
                        { label: 'Sent', value: campaignStats.sent, tone: 'text-cyan-300' },
                        { label: 'Failed', value: campaignStats.failed, tone: 'text-rose-300' },
                        { label: 'Replies', value: campaignStats.replies, tone: 'text-emerald-300' },
                        { label: 'Renewals', value: campaignStats.renewals, tone: 'text-amber-300' },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className="p-3 rounded-xl bg-white/[0.04] border border-white/10"
                        >
                          <div className="text-[11px] uppercase text-slate-400">{stat.label}</div>
                          <div className={`text-lg font-bold mt-0.5 ${stat.tone}`}>{stat.value}</div>
                        </div>
                      ))}
                    </div>

                    {campaignRecipients.length === 0 ? (
                      <p className="text-xs text-slate-400">No recipients recorded yet.</p>
                    ) : (
                      <div className="overflow-x-auto max-h-64 overflow-y-auto border border-white/10 rounded-xl">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-white/10 bg-white/[0.02] text-[11px] uppercase text-slate-400">
                              <th className="py-2 px-3">Customer Name</th>
                              <th className="py-2 px-3">Channel</th>
                              <th className="py-2 px-3">Status</th>
                              <th className="py-2 px-3">Sent At</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/10">
                            {campaignRecipients.map((r) => (
                              <tr key={r.id} className="hover:bg-white/[0.03]">
                                <td className="py-2 px-3 text-white font-medium">
                                  {r.customer?.customer_name || '—'}
                                </td>
                                <td className="py-2 px-3 text-slate-300 capitalize">
                                  {r.channel || '—'}
                                </td>
                                <td className="py-2 px-3 capitalize">
                                  <span
                                    className={`px-2 py-0.5 rounded-full border text-[11px] ${
                                      r.status === 'sent' || r.status === 'delivered' || r.status === 'replied'
                                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                        : r.status === 'failed'
                                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                        : 'bg-white/10 text-slate-300 border-white/15'
                                    }`}
                                  >
                                    {r.status || '—'}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-slate-400">
                                  {r.sent_at ? new Date(r.sent_at).toLocaleString() : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Campaign Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                {editingCampaign ? 'Edit Campaign' : 'New Campaign'}
              </h2>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {(editingCampaign?.status === 'running' || editingCampaign?.status === 'completed') && (
                <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs">
                  This campaign is {editingCampaign.status} and cannot be edited. To stop a repeating campaign, cancel its next scheduled copy.
                </div>
              )}
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
                  {formError}
                </div>
              )}
              <fieldset
                disabled={Boolean(
                  editingCampaign &&
                    (editingCampaign.status === 'running' || editingCampaign.status === 'completed')
                )}
                className="space-y-4"
              >

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Campaign Name *
                  </label>
                  <input
                    type="text"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Campaign Type
                  </label>
                  <select
                    value={campaignType}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCampaignType(next);
                      if (next === 'seasonal') {
                        setRepeatMode('yearly');
                        setRepeatDays('365');
                      } else if (next === 'dormant_reengagement') {
                        setRepeatMode('custom');
                        setRepeatDays('30');
                        if (!segInactiveDays) setSegInactiveDays('365');
                      } else {
                        setRepeatMode('none');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    <option value="seasonal">Seasonal</option>
                    <option value="dormant_reengagement">Dormant Re-engagement</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              {/* Segment Builder */}
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-slate-300 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-cyan-400" />
                    Customer Segment Builder
                  </span>
                  <span className="text-xs text-cyan-300 font-medium">
                    {matchingCount === null ? '...' : `${matchingCount} matching customers`}
                  </span>
                </div>
                {segments.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const seg = segments.find((s) => s.id === e.target.value);
                      if (!seg) return;
                      setSegmentName(seg.name);
                      setSegStatus(seg.criteria?.status || 'all');
                      setSegType(seg.criteria?.customer_type || 'all');
                      setSegChannel(seg.criteria?.preferred_channel || 'all');
                      setSegInactiveDays(
                        seg.criteria?.inactive_days != null ? String(seg.criteria.inactive_days) : ''
                      );
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                  >
                    <option value="">Use segment...</option>
                    {segments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="text"
                  value={segmentName}
                  onChange={(e) => setSegmentName(e.target.value)}
                  placeholder="Segment name (e.g. Active Email Customers)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
                <div className="grid grid-cols-3 gap-3">
                  <select
                    value={segStatus}
                    onChange={(e) => setSegStatus(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                  >
                    <option value="all">Any Status</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="prospect">Prospect</option>
                  </select>
                  <select
                    value={segType}
                    onChange={(e) => setSegType(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                  >
                    <option value="all">Any Type</option>
                    <option value="business">Business</option>
                    <option value="individual">Individual</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                  <select
                    value={segChannel}
                    onChange={(e) => setSegChannel(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                  >
                    <option value="all">Any Channel</option>
                    <option value="email">Email</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Inactive for (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={segInactiveDays}
                    onChange={(e) => setSegInactiveDays(e.target.value)}
                    placeholder="e.g. 30"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Channel</label>
                  <input
                    type="text"
                    value="Email"
                    disabled
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/50 border border-white/10 text-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Repeat</label>
                  <div className="flex gap-2">
                    <select
                      value={repeatMode}
                      onChange={(e) => setRepeatMode(e.target.value as 'none' | 'yearly' | 'custom')}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                    >
                      <option value="none">None</option>
                      <option value="yearly">Yearly (365d)</option>
                      <option value="custom">Every N days</option>
                    </select>
                    {repeatMode === 'custom' && (
                      <input
                        type="number"
                        min={7}
                        step={1}
                        value={repeatDays}
                        onChange={(e) => setRepeatDays(e.target.value)}
                        className="w-20 px-2 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                      />
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'draft' | 'scheduled')}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    <option value="draft">Save as Draft</option>
                    <option value="scheduled">Scheduled</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Scheduled Date
                  </label>
                  <input
                    type="date"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
              </div>

              {true && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Subject</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Message Template *
                </label>
                <textarea
                  value={messageTemplate}
                  onChange={(e) => setMessageTemplate(e.target.value)}
                  rows={4}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
                {/* <p className="mt-1.5 text-xs text-slate-400">
                  Use {'{{name}}'} for the customer&apos;s name.
                </p> */}
              </div>

              </fieldset>
              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-sm"
                >
                  Close
                </button>
                {!(editingCampaign?.status === 'running' || editingCampaign?.status === 'completed') && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? 'Saving...' : 'Save Campaign'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Segment Modal */}
      {segFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                {editingSegment ? 'Edit Segment' : 'New Segment'}
              </h2>
              <button
                onClick={() => setSegFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSegment} className="p-6 space-y-4">
              {segFormError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
                  {segFormError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Segment Name *
                </label>
                <input
                  type="text"
                  value={segFormName}
                  onChange={(e) => setSegFormName(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <select
                  value={segFormStatus}
                  onChange={(e) => setSegFormStatus(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                >
                  <option value="all">Any Status</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="prospect">Prospect</option>
                </select>
                <select
                  value={segFormType}
                  onChange={(e) => setSegFormType(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                >
                  <option value="all">Any Type</option>
                  <option value="business">Business</option>
                  <option value="individual">Individual</option>
                  <option value="enterprise">Enterprise</option>
                </select>
                <select
                  value={segFormChannel}
                  onChange={(e) => setSegFormChannel(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                >
                  <option value="all">Any Channel</option>
                  <option value="email">Email</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Inactive for (days)
                </label>
                <input
                  type="number"
                  min={1}
                  value={segFormInactiveDays}
                  onChange={(e) => setSegFormInactiveDays(e.target.value)}
                  placeholder="e.g. 365"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-xs"
                />
              </div>
              <div className="text-xs text-cyan-300 font-medium">
                {segFormCount === null ? '...' : `${segFormCount} matching customers`}
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSegFormOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={segFormSaving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {segFormSaving ? 'Saving...' : 'Save Segment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
