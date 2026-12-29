import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  CalendarClock,
  FileText,
  X,
  Save,
  Ban,
} from 'lucide-react';
import {
  CcContractFilters,
  CcCustomer,
  CcReminderFilters,
  CcRenewalReminder,
  CcServiceContract,
  ReminderType,
} from '../../types/customerCare';
import {
  cancelReminder,
  createContract,
  fetchChannelAccounts,
  fetchContractsPaginated,
  fetchExpiringContracts,
  fetchRemindersPaginated,
  fetchRenewalDue,
  getReminderSettings,
  scheduleReminder,
  updateContract,
  updateContractFollowup,
  upsertReminderSettings,
  type CcRenewalDueFilters,
  type CcRenewalDueItem,
} from '../../lib/customerCareApi';

interface P2RenewalsViewProps {
  organisationId: string;
  customers: CcCustomer[];
}

function formatCalendarDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const datePart = dateStr.split('T')[0];
  const parts = datePart.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getDaysLeft(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  const datePart = dateStr.split('T')[0];
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return 0;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(y, m - 1, d);
  return Math.max(0, Math.round((targetUtc - todayUtc) / 86400000));
}

export const P2RenewalsView: React.FC<P2RenewalsViewProps> = ({
  organisationId,
  customers,
}) => {
  const [subTab, setSubTab] = useState<'due' | 'contracts' | 'schedule' | 'reminders'>('due');
  const [hasActiveEmailChannel, setHasActiveEmailChannel] = useState<boolean | null>(null);

  // Due List state
  const [dueFilters, setDueFilters] = useState<CcRenewalDueFilters>({
    bucket: 'all',
    followup_status: 'all',
  });
  const [dueItems, setDueItems] = useState<CcRenewalDueItem[]>([]);
  const [dueLoading, setDueLoading] = useState(true);
  const [dueError, setDueError] = useState<string | null>(null);
  const [followupSavingId, setFollowupSavingId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [renewModalItem, setRenewModalItem] = useState<CcRenewalDueItem | null>(null);
  const [renewNewExpiry, setRenewNewExpiry] = useState('');
  const [renewSaving, setRenewSaving] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);

  // Reminder Schedule state
  const [scheduleEnabled, setScheduleEnabled] = useState(true);
  const [scheduleDays, setScheduleDays] = useState<number[]>([30, 14, 7]);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleSuccess, setScheduleSuccess] = useState<string | null>(null);

  // Contracts state
  const [contractFilters, setContractFilters] = useState<CcContractFilters>({
    search: '',
    status: 'all',
    expiryBefore: '',
    sortBy: 'expiry_date',
    sortDir: 'asc',
    page: 1,
    pageSize: 12,
  });
  const [contracts, setContracts] = useState<CcServiceContract[]>([]);
  const [contractsTotal, setContractsTotal] = useState(0);
  const [contractsLoading, setContractsLoading] = useState(true);
  const [contractsError, setContractsError] = useState<string | null>(null);
  const [expiringContracts, setExpiringContracts] = useState<CcServiceContract[]>([]);
  const [expiringLoading, setExpiringLoading] = useState(true);

  // Contract modal state
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<CcServiceContract | null>(null);
  const [cCustomerId, setCCustomerId] = useState('');
  const [cRef, setCRef] = useState('');
  const [cType, setCType] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cStart, setCStart] = useState('');
  const [cExpiry, setCExpiry] = useState('');
  const [cStatus, setCStatus] = useState('active');
  const [cNotes, setCNotes] = useState('');
  const [cSaving, setCSaving] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  // Reminders state
  const [reminderFilters, setReminderFilters] = useState<CcReminderFilters>({
    search: '',
    status: 'all',
    page: 1,
    pageSize: 12,
  });
  const [reminders, setReminders] = useState<CcRenewalReminder[]>([]);
  const [remindersTotal, setRemindersTotal] = useState(0);
  const [remindersLoading, setRemindersLoading] = useState(true);
  const [remindersError, setRemindersError] = useState<string | null>(null);

  // Schedule reminder modal state
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [rCustomerId, setRCustomerId] = useState('');
  const [rContractId, setRContractId] = useState('');
  const [rType, setRType] = useState<ReminderType>('manual');
  const [rScheduledAt, setRScheduledAt] = useState('');
  const [rMessage, setRMessage] = useState('');
  const [rSaving, setRSaving] = useState(false);
  const [rError, setRError] = useState<string | null>(null);

  const loadContracts = useCallback(async () => {
    if (!organisationId) return;
    setContractsLoading(true);
    setContractsError(null);
    try {
      const res = await fetchContractsPaginated(organisationId, contractFilters);
      setContracts(res.contracts);
      setContractsTotal(res.totalCount);
    } catch (err: any) {
      setContractsError(err?.message || 'Failed to load service contracts.');
    } finally {
      setContractsLoading(false);
    }
  }, [organisationId, contractFilters]);

  const loadReminders = useCallback(async () => {
    if (!organisationId) return;
    setRemindersLoading(true);
    setRemindersError(null);
    try {
      const res = await fetchRemindersPaginated(organisationId, reminderFilters);
      setReminders(res.reminders);
      setRemindersTotal(res.totalCount);
    } catch (err: any) {
      setRemindersError(err?.message || 'Failed to load renewal reminders.');
    } finally {
      setRemindersLoading(false);
    }
  }, [organisationId, reminderFilters]);

  const loadExpiring = useCallback(async () => {
    if (!organisationId) return;
    setExpiringLoading(true);
    try {
      const data = await fetchExpiringContracts(organisationId);
      setExpiringContracts(data);
    } catch {
      setExpiringContracts([]);
    } finally {
      setExpiringLoading(false);
    }
  }, [organisationId]);

  const loadDueList = useCallback(async () => {
    if (!organisationId) return;
    setDueLoading(true);
    setDueError(null);
    try {
      const data = await fetchRenewalDue(organisationId, dueFilters);
      setDueItems(data);
      const drafts: Record<string, string> = {};
      for (const item of data) {
        drafts[item.id] = item.followup_note || '';
      }
      setNoteDrafts(drafts);
    } catch (err: any) {
      setDueError(err?.message || 'Failed to load renewal due list.');
    } finally {
      setDueLoading(false);
    }
  }, [organisationId, dueFilters]);

  const loadReminderSettings = useCallback(async () => {
    if (!organisationId) return;
    setScheduleLoading(true);
    setScheduleError(null);
    try {
      const settings = await getReminderSettings(organisationId);
      if (settings) {
        setScheduleEnabled(Boolean(settings.enabled));
        setScheduleDays(
          Array.isArray(settings.days_before) && settings.days_before.length > 0
            ? settings.days_before
            : [30, 14, 7]
        );
      } else {
        setScheduleEnabled(true);
        setScheduleDays([30, 14, 7]);
      }
    } catch (err: any) {
      setScheduleError(err?.message || 'Failed to load reminder schedule.');
    } finally {
      setScheduleLoading(false);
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
    loadDueList();
  }, [loadDueList]);

  useEffect(() => {
    loadReminderSettings();
    loadChannelStatus();
  }, [loadReminderSettings, loadChannelStatus]);

  useEffect(() => {
    loadContracts();
  }, [loadContracts]);

  useEffect(() => {
    loadExpiring();
  }, [loadExpiring]);

  useEffect(() => {
    loadReminders();
  }, [loadReminders]);

  const openCreateContract = () => {
    setEditingContract(null);
    setCCustomerId(customers[0]?.id || '');
    setCRef('');
    setCType('');
    setCDesc('');
    setCStart('');
    setCExpiry('');
    setCStatus('active');
    setCNotes('');
    setCError(null);
    setIsContractModalOpen(true);
  };

  const openEditContract = (c: CcServiceContract) => {
    setEditingContract(c);
    setCCustomerId(c.customer_id);
    setCRef(c.contract_reference || '');
    setCType(c.contract_type || '');
    setCDesc(c.service_description || '');
    setCStart(c.start_date ? c.start_date.split('T')[0] : '');
    setCExpiry(c.expiry_date ? c.expiry_date.split('T')[0] : '');
    setCStatus(c.status || 'active');
    setCNotes(c.notes || '');
    setCError(null);
    setIsContractModalOpen(true);
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setCError(null);
    if (!cCustomerId) {
      setCError('Please select a customer.');
      return;
    }
    if (cStart && cExpiry && cExpiry < cStart) {
      setCError('Expiry date cannot be earlier than start date.');
      return;
    }
    setCSaving(true);
    try {
      const payload = {
        organisationId,
        customer_id: cCustomerId,
        contract_reference: cRef || null,
        contract_type: cType || null,
        service_description: cDesc || null,
        start_date: cStart || null,
        expiry_date: cExpiry || null,
        status: cStatus,
        notes: cNotes || null,
      };
      if (editingContract) {
        await updateContract(organisationId, editingContract.id, payload);
      } else {
        await createContract(payload);
      }
      setIsContractModalOpen(false);
      loadContracts();
      loadExpiring();
    } catch (err: any) {
      setCError(err?.message || 'Failed to save contract.');
    } finally {
      setCSaving(false);
    }
  };

  const openScheduleReminder = (contract?: CcServiceContract) => {
    setRCustomerId(contract?.customer_id || customers[0]?.id || '');
    setRContractId(contract?.id || '');
    setRType('manual');
    setRScheduledAt('');
    setRMessage('');
    setRError(null);
    setIsReminderModalOpen(true);
  };

  const handleScheduleReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setRError(null);
    if (!rCustomerId || !rContractId) {
      setRError('Customer and service contract are required.');
      return;
    }
    if (!rScheduledAt) {
      setRError('Scheduled date is required.');
      return;
    }
    setRSaving(true);
    try {
      await scheduleReminder({
        organisationId,
        contract_id: rContractId,
        customer_id: rCustomerId,
        reminder_type: 'manual',
        scheduled_at: rScheduledAt,
        channel: 'email',
        message_content: rMessage || null,
      });
      setIsReminderModalOpen(false);
      setSubTab('reminders');
      loadReminders();
    } catch (err: any) {
      setRError(err?.message || 'Failed to schedule reminder.');
    } finally {
      setRSaving(false);
    }
  };

  const handleCancelReminder = async (id: string) => {
    setRemindersError(null);
    try {
      await cancelReminder(organisationId, id);
      loadReminders();
    } catch (err: any) {
      setRemindersError(err?.message || 'Failed to cancel reminder.');
    }
  };

  const customerContracts = contracts.filter((c) => c.customer_id === rCustomerId);
  const contractsPages = Math.max(1, Math.ceil(contractsTotal / contractFilters.pageSize));
  const remindersPages = Math.max(1, Math.ceil(remindersTotal / reminderFilters.pageSize));

  const handleFollowupStatusChange = async (
    item: CcRenewalDueItem,
    nextStatus: 'pending' | 'contacted' | 'renewed' | 'lost'
  ) => {
    if (nextStatus === 'renewed') {
      setRenewModalItem(item);
      setRenewNewExpiry('');
      setRenewError(null);
      return;
    }
    setFollowupSavingId(item.id);
    setDueError(null);
    try {
      await updateContractFollowup(organisationId, item.id, {
        followup_status: nextStatus,
        followup_note: noteDrafts[item.id] ?? item.followup_note ?? null,
      });
      await loadDueList();
    } catch (err: any) {
      setDueError(err?.message || 'Failed to update follow-up status.');
    } finally {
      setFollowupSavingId(null);
    }
  };

  const handleFollowupNoteSave = async (item: CcRenewalDueItem) => {
    setFollowupSavingId(item.id);
    setDueError(null);
    try {
      const currentStatus = (item.followup_status || 'pending') as
        | 'pending'
        | 'contacted'
        | 'renewed'
        | 'lost';
      await updateContractFollowup(organisationId, item.id, {
        followup_status: currentStatus,
        followup_note: noteDrafts[item.id] ?? '',
      });
      await loadDueList();
    } catch (err: any) {
      setDueError(err?.message || 'Failed to save follow-up note.');
    } finally {
      setFollowupSavingId(null);
    }
  };

  const handleRenewConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewModalItem) return;
    setRenewError(null);
    if (!renewNewExpiry) {
      setRenewError('New expiry date is required.');
      return;
    }
    const currentExpiry = renewModalItem.expiry_date
      ? renewModalItem.expiry_date.split('T')[0]
      : '';
    if (currentExpiry && renewNewExpiry <= currentExpiry) {
      setRenewError('New expiry date must be later than the current expiry date.');
      return;
    }
    setRenewSaving(true);
    try {
      await updateContract(organisationId, renewModalItem.id, {
        organisationId,
        customer_id: renewModalItem.customer_id,
        expiry_date: renewNewExpiry,
      } as any);
      await updateContractFollowup(organisationId, renewModalItem.id, {
        followup_status: 'renewed',
        followup_note: noteDrafts[renewModalItem.id] ?? renewModalItem.followup_note ?? null,
      });
      setRenewModalItem(null);
      await Promise.all([loadDueList(), loadContracts(), loadExpiring()]);
    } catch (err: any) {
      setRenewError(err?.message || 'Failed to renew contract.');
    } finally {
      setRenewSaving(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setScheduleError(null);
    setScheduleSuccess(null);
    if (scheduleDays.length < 1 || scheduleDays.length > 6) {
      setScheduleError('Provide between 1 and 6 reminder days.');
      return;
    }
    for (const d of scheduleDays) {
      if (!Number.isInteger(d) || d < 1 || d > 365) {
        setScheduleError('Each reminder day must be a whole number from 1 to 365.');
        return;
      }
    }
    if (new Set(scheduleDays).size !== scheduleDays.length) {
      setScheduleError('Reminder days must be unique.');
      return;
    }
    setScheduleSaving(true);
    try {
      await upsertReminderSettings(organisationId, {
        enabled: scheduleEnabled,
        days_before: [...scheduleDays].sort((a, b) => b - a),
      });
      setScheduleSuccess('Reminder schedule saved.');
    } catch (err: any) {
      setScheduleError(err?.message || 'Failed to save reminder schedule.');
    } finally {
      setScheduleSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Renewals & Service Contracts
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage customer service contracts and scheduled renewal reminders
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={openCreateContract}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            New Contract
          </button>
          <button
            onClick={() => openScheduleReminder()}
            className="px-4 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <CalendarClock className="w-4 h-4 text-cyan-400" />
            Schedule Reminder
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

      {/* Expiring in 30 days summary */}
      <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">
              Expiring in 30 days
            </h2>
            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {expiringLoading ? '...' : expiringContracts.length}
            </span>
          </div>
        </div>
        {!expiringLoading && expiringContracts.length === 0 ? (
          <p className="text-xs text-slate-400">No contracts expiring in the next 30 days.</p>
        ) : !expiringLoading && expiringContracts.length > 0 ? (
          <div className="overflow-x-auto max-h-48 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase text-slate-400">
                  <th className="py-2 px-3">Customer</th>
                  <th className="py-2 px-3">Contract Ref</th>
                  <th className="py-2 px-3">Expiry Date</th>
                  <th className="py-2 px-3 text-right">Days Left</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {expiringContracts.map((c) => {
                  const daysLeft = getDaysLeft(c.expiry_date);
                  const handleFollowupStatusChange = async (
    item: CcRenewalDueItem,
    nextStatus: 'pending' | 'contacted' | 'renewed' | 'lost'
  ) => {
    if (nextStatus === 'renewed') {
      setRenewModalItem(item);
      setRenewNewExpiry('');
      setRenewError(null);
      return;
    }
    setFollowupSavingId(item.id);
    setDueError(null);
    try {
      await updateContractFollowup(organisationId, item.id, {
        followup_status: nextStatus,
        followup_note: noteDrafts[item.id] ?? item.followup_note ?? null,
      });
      await loadDueList();
    } catch (err: any) {
      setDueError(err?.message || 'Failed to update follow-up status.');
    } finally {
      setFollowupSavingId(null);
    }
  };

  const handleFollowupNoteSave = async (item: CcRenewalDueItem) => {
    setFollowupSavingId(item.id);
    setDueError(null);
    try {
      const currentStatus = (item.followup_status || 'pending') as
        | 'pending'
        | 'contacted'
        | 'renewed'
        | 'lost';
      await updateContractFollowup(organisationId, item.id, {
        followup_status: currentStatus,
        followup_note: noteDrafts[item.id] ?? '',
      });
      await loadDueList();
    } catch (err: any) {
      setDueError(err?.message || 'Failed to save follow-up note.');
    } finally {
      setFollowupSavingId(null);
    }
  };

  const handleRenewConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewModalItem) return;
    setRenewError(null);
    if (!renewNewExpiry) {
      setRenewError('New expiry date is required.');
      return;
    }
    const currentExpiry = renewModalItem.expiry_date
      ? renewModalItem.expiry_date.split('T')[0]
      : '';
    if (currentExpiry && renewNewExpiry <= currentExpiry) {
      setRenewError('New expiry date must be later than the current expiry date.');
      return;
    }
    setRenewSaving(true);
    try {
      await updateContract(organisationId, renewModalItem.id, {
        organisationId,
        customer_id: renewModalItem.customer_id,
        expiry_date: renewNewExpiry,
      } as any);
      await updateContractFollowup(organisationId, renewModalItem.id, {
        followup_status: 'renewed',
        followup_note: noteDrafts[renewModalItem.id] ?? renewModalItem.followup_note ?? null,
      });
      setRenewModalItem(null);
      await Promise.all([loadDueList(), loadContracts(), loadExpiring()]);
    } catch (err: any) {
      setRenewError(err?.message || 'Failed to renew contract.');
    } finally {
      setRenewSaving(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setScheduleError(null);
    setScheduleSuccess(null);
    if (scheduleDays.length < 1 || scheduleDays.length > 6) {
      setScheduleError('Provide between 1 and 6 reminder days.');
      return;
    }
    for (const d of scheduleDays) {
      if (!Number.isInteger(d) || d < 1 || d > 365) {
        setScheduleError('Each reminder day must be a whole number from 1 to 365.');
        return;
      }
    }
    if (new Set(scheduleDays).size !== scheduleDays.length) {
      setScheduleError('Reminder days must be unique.');
      return;
    }
    setScheduleSaving(true);
    try {
      await upsertReminderSettings(organisationId, {
        enabled: scheduleEnabled,
        days_before: [...scheduleDays].sort((a, b) => b - a),
      });
      setScheduleSuccess('Reminder schedule saved.');
    } catch (err: any) {
      setScheduleError(err?.message || 'Failed to save reminder schedule.');
    } finally {
      setScheduleSaving(false);
    }
  };

  return (
                    <tr key={c.id} className="hover:bg-white/[0.03]">
                      <td className="py-2 px-3 text-white font-medium">
                        {c.customer?.customer_name || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono text-cyan-300">
                        {c.contract_reference || '—'}
                      </td>
                      <td className="py-2 px-3 text-slate-300">
                        {formatCalendarDate(c.expiry_date)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[11px] ${
                            daysLeft <= 7
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {daysLeft}d
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setSubTab('due')}
          className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'due'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          <CalendarClock className="w-4 h-4" />
          Due List ({dueItems.length})
        </button>
        <button
          onClick={() => setSubTab('contracts')}
          className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'contracts'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          <FileText className="w-4 h-4" />
          Service Contracts ({contractsTotal})
        </button>
        <button
          onClick={() => setSubTab('schedule')}
          className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'schedule'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          <CalendarClock className="w-4 h-4" />
          Reminder Schedule
        </button>
        <button
          onClick={() => setSubTab('reminders')}
          className={`px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition-colors ${
            subTab === 'reminders'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white'
          }`}
        >
          <CalendarClock className="w-4 h-4" />
          History ({remindersTotal})
        </button>
      </div>

      {subTab === 'due' ? (
        <>
          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 flex flex-wrap items-center gap-3">
            <select
              value={dueFilters.bucket || 'all'}
              onChange={(e) =>
                setDueFilters((f) => ({
                  ...f,
                  bucket: e.target.value as CcRenewalDueFilters['bucket'],
                }))
              }
              className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            >
              <option value="all">All Due Windows</option>
              <option value="overdue">Overdue (&lt; 0 days)</option>
              <option value="0_7">0–7 days</option>
              <option value="8_30">8–30 days</option>
              <option value="31_90">31–90 days</option>
            </select>
            <select
              value={dueFilters.followup_status || 'all'}
              onChange={(e) =>
                setDueFilters((f) => ({ ...f, followup_status: e.target.value }))
              }
              className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            >
              <option value="all">All Follow-up Statuses</option>
              <option value="pending">Pending</option>
              <option value="contacted">Contacted</option>
              <option value="renewed">Renewed</option>
              <option value="lost">Lost</option>
            </select>
            <button
              onClick={loadDueList}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {dueError && (
            <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {dueError}
            </div>
          )}

          <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
            {dueLoading ? (
              <div className="p-12 text-center text-slate-400">Loading due list...</div>
            ) : dueItems.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                No contracts match the selected due filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Phone</th>
                      <th className="py-3 px-4">Contract</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Expiry</th>
                      <th className="py-3 px-4">Days Left</th>
                      <th className="py-3 px-4">Last Reminder</th>
                      <th className="py-3 px-4">Follow-up</th>
                      <th className="py-3 px-4">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {dueItems.map((item) => (
                      <tr key={item.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-4 text-white font-medium">
                          {item.customer_name || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {item.email || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {item.phone || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-cyan-300">
                          {item.contract_reference || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {item.contract_type || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {formatCalendarDate(item.expiry_date)}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded-full border ${
                              item.days_left < 0
                                ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                : item.days_left <= 7
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
                            }`}
                          >
                            {item.days_left}d
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400">
                          {item.last_reminder_at
                            ? formatCalendarDate(item.last_reminder_at)
                            : 'None'}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <select
                            value={item.followup_status || 'pending'}
                            disabled={followupSavingId === item.id}
                            onChange={(e) =>
                              handleFollowupStatusChange(
                                item,
                                e.target.value as 'pending' | 'contacted' | 'renewed' | 'lost'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-white/15 text-white text-xs"
                          >
                            <option value="pending">Pending</option>
                            <option value="contacted">Contacted</option>
                            <option value="renewed">Renewed</option>
                            <option value="lost">Lost</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={noteDrafts[item.id] ?? ''}
                              onChange={(e) =>
                                setNoteDrafts((d) => ({ ...d, [item.id]: e.target.value }))
                              }
                              placeholder="Add note..."
                              className="w-36 px-2 py-1 rounded-lg bg-white/5 border border-white/15 text-white text-xs"
                            />
                            <button
                              type="button"
                              disabled={followupSavingId === item.id}
                              onClick={() => handleFollowupNoteSave(item)}
                              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-cyan-300 disabled:opacity-50"
                            >
                              Save
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : subTab === 'schedule' ? (
        <div className="liquid-glass-card rounded-2xl p-6 border border-white/15 max-w-xl space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-white">Automatic Reminder Schedule</h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure 1 to 6 unique reminder intervals (1 to 365 days before expiry).
            </p>
          </div>
          {scheduleLoading ? (
            <div className="py-8 text-center text-slate-400 text-sm">Loading schedule...</div>
          ) : (
            <form onSubmit={handleSaveSchedule} className="space-y-4">
              {scheduleError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">
                  {scheduleError}
                </div>
              )}
              {scheduleSuccess && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs">
                  {scheduleSuccess}
                </div>
              )}
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scheduleEnabled}
                  onChange={(e) => setScheduleEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-white/20 bg-white/5 text-cyan-500"
                />
                <span className="text-sm text-white font-medium">
                  Enable automatic renewal reminder emails
                </span>
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">
                    Days before expiry ({scheduleDays.length} of 6)
                  </label>
                  <button
                    type="button"
                    disabled={scheduleDays.length >= 6}
                    onClick={() => setScheduleDays((d) => [...d, 1])}
                    className="text-xs text-cyan-400 hover:text-cyan-300 disabled:opacity-40"
                  >
                    + Add day
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {scheduleDays.map((day, idx) => (
                    <div key={idx} className="flex items-center gap-1 bg-white/5 border border-white/15 rounded-xl px-2.5 py-1.5">
                      <input
                        type="number"
                        min={1}
                        max={365}
                        step={1}
                        value={day}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          setScheduleDays((prev) =>
                            prev.map((item, i) => (i === idx ? (Number.isNaN(val) ? 1 : val) : item))
                          );
                        }}
                        className="w-16 bg-transparent text-white text-sm focus:outline-none"
                      />
                      <span className="text-xs text-slate-400">days</span>
                      {scheduleDays.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setScheduleDays((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-slate-400 hover:text-rose-400 ml-1"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={scheduleSaving}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {scheduleSaving ? 'Saving...' : 'Save Schedule'}
              </button>
            </form>
          )}
        </div>
      ) : subTab === 'contracts' ? (
        <>
          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={contractFilters.search}
                onChange={(e) =>
                  setContractFilters((p) => ({ ...p, search: e.target.value, page: 1 }))
                }
                placeholder="Search customer or contract ref..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              />
            </div>

            <select
              value={contractFilters.status}
              onChange={(e) =>
                setContractFilters((p) => ({ ...p, status: e.target.value, page: 1 }))
              }
              className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
              <option value="pending_renewal">Pending Renewal</option>
            </select>

            <input
              type="date"
              value={contractFilters.expiryBefore}
              onChange={(e) =>
                setContractFilters((p) => ({ ...p, expiryBefore: e.target.value, page: 1 }))
              }
              title="Expiring on or before"
              className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            />
          </div>

          <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
            {contractsLoading ? (
              <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
                <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
                <span>Loading contracts...</span>
              </div>
            ) : contractsError ? (
              <div className="p-6 text-rose-200 bg-rose-500/10 flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-400" />
                <span>{contractsError}</span>
              </div>
            ) : contracts.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-sm">
                No service contracts found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Reference</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Start Date</th>
                      <th className="py-3 px-4">Expiry Date</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {contracts.map((c) => (
                      <tr key={c.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-4 font-mono text-xs text-cyan-300">
                          {c.contract_reference || '—'}
                        </td>
                        <td className="py-3 px-4 text-white font-medium">
                          {c.customer?.customer_name || '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-300 text-xs">
                          {c.contract_type || '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-400 text-xs">
                          {formatCalendarDate(c.start_date)}
                        </td>
                        <td className="py-3 px-4 text-slate-300 text-xs">
                          {formatCalendarDate(c.expiry_date)}
                        </td>
                        <td className="py-3 px-4 text-xs capitalize text-slate-300">
                          {(c.status || 'active').replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          <button
                            onClick={() => openEditContract(c)}
                            className="text-xs text-cyan-400 hover:text-cyan-300"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => openScheduleReminder(c)}
                            className="text-xs text-slate-300 hover:text-white"
                          >
                            Remind
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
              <span>
                Page {contractFilters.page} of {contractsPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={contractFilters.page <= 1}
                  onClick={() => setContractFilters((p) => ({ ...p, page: p.page - 1 }))}
                  className="p-1.5 rounded-lg bg-white/5 disabled:opacity-40 text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={contractFilters.page >= contractsPages}
                  onClick={() => setContractFilters((p) => ({ ...p, page: p.page + 1 }))}
                  className="p-1.5 rounded-lg bg-white/5 disabled:opacity-40 text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reminderFilters.search}
                onChange={(e) =>
                  setReminderFilters((p) => ({ ...p, search: e.target.value, page: 1 }))
                }
                placeholder="Search by customer name..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              />
            </div>

            <select
              value={reminderFilters.status}
              onChange={(e) =>
                setReminderFilters((p) => ({ ...p, status: e.target.value, page: 1 }))
              }
              className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            >
              <option value="all">All Statuses</option>
              <option value="scheduled">Scheduled</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
            {remindersLoading ? (
              <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
                <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
                <span>Loading reminders...</span>
              </div>
            ) : remindersError ? (
              <div className="p-6 text-rose-200 bg-rose-500/10 flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-400" />
                <span>{remindersError}</span>
              </div>
            ) : reminders.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-sm">
                No renewal reminders found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Contract</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Scheduled Date</th>
                      <th className="py-3 px-4">Channel</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Attempts</th>
                      <th className="py-3 px-4">Sent Date</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {reminders.map((r) => (
                      <tr key={r.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-4 text-white font-medium">
                          {r.customer?.customer_name || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-cyan-300">
                          {r.contract?.contract_reference || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {r.reminder_type.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {formatCalendarDate(r.scheduled_at)}
                        </td>
                        <td className="py-3 px-4 text-xs capitalize text-slate-300">
                          {r.channel}
                        </td>
                        <td className="py-3 px-4 text-xs capitalize">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full border ${
                                r.status === 'sent'
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                  : r.status === 'failed'
                                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                  : r.status === 'cancelled'
                                  ? 'bg-slate-500/20 text-slate-400 border-slate-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {r.status}
                            </span>
                            {r.response_received_at && (
                              <span className="px-2 py-0.5 rounded-full border bg-emerald-500/20 text-emerald-300 border-emerald-500/30 normal-case">
                                Replied
                              </span>
                            )}
                          </div>
                          {r.status === 'failed' && r.error_message && (
                            <div className="mt-1 text-[11px] text-rose-300/90 normal-case max-w-xs break-words">
                              {r.error_message}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300">
                          {(r as any).attempts ?? 0}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400">
                          {r.sent_at ? new Date(r.sent_at).toLocaleString() : 'Not sent'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {r.status === 'scheduled' && (
                            <button
                              onClick={() => handleCancelReminder(r.id)}
                              className="text-xs text-rose-400 hover:text-rose-300 inline-flex items-center gap-1"
                            >
                              <Ban className="w-3.5 h-3.5" /> Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
              <span>
                Page {reminderFilters.page} of {remindersPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={reminderFilters.page <= 1}
                  onClick={() => setReminderFilters((p) => ({ ...p, page: p.page - 1 }))}
                  className="p-1.5 rounded-lg bg-white/5 disabled:opacity-40 text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={reminderFilters.page >= remindersPages}
                  onClick={() => setReminderFilters((p) => ({ ...p, page: p.page + 1 }))}
                  className="p-1.5 rounded-lg bg-white/5 disabled:opacity-40 text-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Contract Modal */}
      {isContractModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-xl liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                {editingContract ? 'Edit Service Contract' : 'New Service Contract'}
              </h2>
              <button
                onClick={() => setIsContractModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveContract} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {cError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
                  {cError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Customer *</label>
                <select
                  value={cCustomerId}
                  onChange={(e) => setCCustomerId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.customer_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Contract Reference
                  </label>
                  <input
                    type="text"
                    value={cRef}
                    onChange={(e) => setCRef(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Contract Type
                  </label>
                  <input
                    type="text"
                    value={cType}
                    onChange={(e) => setCType(e.target.value)}
                    placeholder="e.g. Annual Maintenance"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Start Date</label>
                  <input
                    type="date"
                    value={cStart}
                    onChange={(e) => setCStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Expiry Date</label>
                  <input
                    type="date"
                    value={cExpiry}
                    onChange={(e) => setCExpiry(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Status</label>
                  <select
                    value={cStatus}
                    onChange={(e) => setCStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="pending_renewal">Pending Renewal</option>
                    <option value="expired">Expired</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Service Description
                </label>
                <textarea
                  value={cDesc}
                  onChange={(e) => setCDesc(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>
              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsContractModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cSaving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  {cSaving ? 'Saving...' : 'Save Contract'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Schedule Reminder Modal */}
      {isReminderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Schedule Renewal Reminder</h2>
              <button
                onClick={() => setIsReminderModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleScheduleReminder} className="p-6 space-y-4">
              {rError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
                  {rError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Customer *</label>
                <select
                  value={rCustomerId}
                  onChange={(e) => {
                    setRCustomerId(e.target.value);
                    setRContractId('');
                  }}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.customer_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Service Contract *
                </label>
                <select
                  value={rContractId}
                  onChange={(e) => setRContractId(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                >
                  <option value="">Select contract...</option>
                  {customerContracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.contract_reference || c.id} ({formatCalendarDate(c.expiry_date)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Scheduled Date *
                  </label>
                  <input
                    type="date"
                    value={rScheduledAt}
                    onChange={(e) => setRScheduledAt(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Message Content
                </label>
                <textarea
                  value={rMessage}
                  onChange={(e) => setRMessage(e.target.value)}
                  rows={2}
                  placeholder="Optional reminder message..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>
              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsReminderModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rSaving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold"
                >
                  {rSaving ? 'Scheduling...' : 'Schedule Reminder'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Renew Contract Expiry Modal */}
      {renewModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="liquid-glass-card rounded-2xl border border-white/15 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <h2 className="text-lg font-semibold text-white">Renew Contract</h2>
              <button
                onClick={() => setRenewModalItem(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRenewConfirm} className="p-6 space-y-4">
              {renewError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">
                  {renewError}
                </div>
              )}
              <p className="text-xs text-slate-300">
                Current expiry: <span className="font-semibold text-white">{formatCalendarDate(renewModalItem.expiry_date)}</span>
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  New Expiry Date *
                </label>
                <input
                  type="date"
                  value={renewNewExpiry}
                  onChange={(e) => setRenewNewExpiry(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRenewModalItem(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={renewSaving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {renewSaving ? 'Saving...' : 'Confirm Renewal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
