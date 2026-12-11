import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  AlertCircle,
  MessageSquare,
  Activity,
  Send,
  User,
  Calendar,
  Clock,
  ShieldAlert,
  RefreshCw,
} from 'lucide-react';
import {
  CcOrgMember,
  CcTicket,
  CcTicketEvent,
  CcTicketMessage,
  TicketPriority,
  TicketStatus,
} from '../../types/customerCare';
import {
  addInternalNote,
  assignTicket,
  fetchTicketEvents,
  fetchTicketMessages,
  updateTicketPriority,
  updateTicketStatus,
} from '../../lib/customerCareApi';

interface P2TicketDetailModalProps {
  organizationId: string;
  ticket: CcTicket;
  members: CcOrgMember[];
  onClose: () => void;
  onTicketUpdated: (updated: CcTicket) => void;
}

export const P2TicketDetailModal: React.FC<P2TicketDetailModalProps> = ({
  organizationId,
  ticket,
  members,
  onClose,
  onTicketUpdated,
}) => {
  const [currentTicket, setCurrentTicket] = useState<CcTicket>(ticket);
  const [messages, setMessages] = useState<CcTicketMessage[]>([]);
  const [events, setEvents] = useState<CcTicketEvent[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);
  const [noteText, setNoteText] = useState<string>('');
  const [savingAction, setSavingAction] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const [msgs, evs] = await Promise.all([
        fetchTicketMessages(organizationId, currentTicket.id),
        fetchTicketEvents(organizationId, currentTicket.id),
      ]);
      setMessages(msgs);
      setEvents(evs);
    } catch (err: any) {
      setError(err?.message || 'Failed to load ticket history.');
    } finally {
      setLoadingHistory(false);
    }
  }, [organizationId, currentTicket.id]);

  useEffect(() => {
    setCurrentTicket(ticket);
  }, [ticket]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleStatusChange = async (newStatus: TicketStatus) => {
    if (newStatus === currentTicket.status) return;
    setSavingAction(true);
    setError(null);
    try {
      const updated = await updateTicketStatus(
        organizationId,
        currentTicket.id,
        currentTicket.status,
        newStatus
      );
      setCurrentTicket(updated);
      onTicketUpdated(updated);
      await loadHistory();
    } catch (err: any) {
      setError(err?.message || 'Failed to update status.');
    } finally {
      setSavingAction(false);
    }
  };

  const handlePriorityChange = async (newPriority: TicketPriority) => {
    if (newPriority === currentTicket.priority) return;
    setSavingAction(true);
    setError(null);
    try {
      const updated = await updateTicketPriority(
        organizationId,
        currentTicket.id,
        currentTicket.priority,
        newPriority
      );
      setCurrentTicket(updated);
      onTicketUpdated(updated);
      await loadHistory();
    } catch (err: any) {
      setError(err?.message || 'Failed to update priority.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleAssignChange = async (newAssignee: string) => {
    const normalized = newAssignee || null;
    if (normalized === currentTicket.assigned_to) return;
    setSavingAction(true);
    setError(null);
    try {
      const updated = await assignTicket(
        organizationId,
        currentTicket.id,
        currentTicket.assigned_to,
        normalized
      );
      setCurrentTicket(updated);
      onTicketUpdated(updated);
      await loadHistory();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign ticket.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setSavingAction(true);
    setError(null);
    try {
      const channel =
        currentTicket.source_channel === 'whatsapp' ? 'whatsapp' : 'email';
      await addInternalNote(organizationId, currentTicket.id, noteText.trim(), channel);
      setNoteText('');
      await loadHistory();
    } catch (err: any) {
      setError(err?.message || 'Failed to add internal note.');
    } finally {
      setSavingAction(false);
    }
  };

  const assignedMember = members.find(
    (m) => (m.user_id || m.id) === currentTicket.assigned_to
  );

  return (
    <div className="fixed inset-x-0 bottom-0 top-[130px] z-[60] flex items-stretch justify-end overflow-hidden bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-3xl h-full min-h-0 liquid-glass border-l border-white/15 shadow-glass-lg flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-6 py-4 border-b border-white/10 flex items-start justify-between gap-4 bg-white/[0.02]">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                {currentTicket.ticket_number}
              </span>
              <span className="text-xs text-slate-400 uppercase">
                {currentTicket.source_channel || 'manual'}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white mt-1 break-words">{currentTicket.subject}</h2>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6 space-y-6">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/10">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Status</label>
              <select
                value={currentTicket.status}
                disabled={savingAction}
                onChange={(e) => handleStatusChange(e.target.value as TicketStatus)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="pending">Pending</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Priority</label>
              <select
                value={currentTicket.priority}
                disabled={savingAction}
                onChange={(e) => handlePriorityChange(e.target.value as TicketPriority)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Assigned Agent</label>
              <select
                value={currentTicket.assigned_to || ''}
                disabled={savingAction}
                onChange={(e) => handleAssignChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.user_id || m.id}>
                    {m.full_name || m.email || m.id}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Metadata & Customer */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-400">
                <User className="w-3.5 h-3.5 text-cyan-400" />
                Customer Information
              </div>
              <p className="text-white font-medium">
                {currentTicket.customer?.customer_name || 'Unknown Customer'}
              </p>
              {currentTicket.customer?.company_name && (
                <p className="text-slate-300 text-xs">{currentTicket.customer.company_name}</p>
              )}
              <p className="text-slate-400 text-xs">
                {currentTicket.customer?.email || 'No email'} ·{' '}
                {currentTicket.customer?.phone || 'No phone'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs text-slate-300">
              <div className="flex items-center gap-2 font-semibold uppercase text-slate-400">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                Ticket Details
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Service Type:</span>
                <span>{currentTicket.service_type?.service_name || 'General'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Urgency:</span>
                <span className="capitalize">{currentTicket.urgency || 'normal'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Assigned To:</span>
                <span>
                  {assignedMember
                    ? assignedMember.full_name || assignedMember.email
                    : 'Unassigned'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Created:
                </span>
                <span>{new Date(currentTicket.created_at).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Due Date:</span>
                <span>
                  {currentTicket.due_at
                    ? new Date(currentTicket.due_at).toLocaleDateString()
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Escalation Info */}
          {(currentTicket.is_escalated || currentTicket.escalation_reason) && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Escalated Ticket</p>
                <p className="text-xs text-amber-300/80 mt-0.5">
                  {currentTicket.escalation_reason || 'Escalated'}
                </p>
              </div>
            </div>
          )}

          {/* Description */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
            <h3 className="text-xs font-semibold uppercase text-slate-400">Description</h3>
            <p className="text-sm text-slate-200 whitespace-pre-wrap">
              {currentTicket.description || 'No description provided.'}
            </p>
          </div>

          {/* Add Internal Note */}
          <form onSubmit={handleAddNote} className="space-y-2">
            <label className="block text-xs font-semibold uppercase text-slate-400">
              Add Internal Note
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Write an internal note for your team..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={savingAction || !noteText.trim()}
                className="px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-sm font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                Save Note
              </button>
            </div>
          </form>

          {/* Conversation History & Activity */}
          {loadingHistory ? (
            <div className="py-6 flex items-center justify-center gap-2 text-slate-400 text-sm">
              <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
              Loading history...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Messages */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-400">
                  <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                  Conversation History ({messages.length})
                </div>
                {messages.length === 0 ? (
                  <p className="text-xs text-slate-500">No messages yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {messages.map((m) => {
                      const isInternal = m.message_type === 'internal_note';
                      return (
                        <div
                          key={m.id}
                          className={`p-3 rounded-xl border text-xs space-y-1 ${
                            isInternal
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                              : 'bg-white/[0.04] border-white/10 text-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between text-slate-400">
                            <span className="font-semibold text-slate-200 capitalize">
                              {m.sender_type}
                              {isInternal ? ' (Internal Note)' : ''}
                            </span>
                            <span>{new Date(m.created_at).toLocaleString()}</span>
                          </div>
                          <p className="whitespace-pre-wrap">{m.message_body}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Events */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-400">
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  Activity History ({events.length})
                </div>
                {events.length === 0 ? (
                  <p className="text-xs text-slate-500">No activity recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {events.map((ev) => {
                      const dotColor =
                        ev.event_type === 'ticket_created'
                          ? 'bg-emerald-400'
                          : ev.event_type === 'escalated'
                          ? 'bg-rose-400'
                          : ev.event_type === 'status_changed'
                          ? 'bg-cyan-400'
                          : ev.event_type === 'priority_changed'
                          ? 'bg-amber-400'
                          : 'bg-purple-400';
                      return (
                        <div
                          key={ev.id}
                          className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between text-slate-300 font-medium">
                            <span className="inline-flex items-center gap-2 capitalize">
                              <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                              {ev.event_type.replace(/_/g, ' ')}
                            </span>
                            <span className="text-slate-500">
                              {new Date(ev.created_at).toLocaleString()}
                            </span>
                          </div>
                          {(ev.old_value || ev.new_value) && (
                            <div className="text-slate-400 pl-4">
                              {ev.old_value ? `${ev.old_value} → ` : ''}
                              {ev.new_value || ''}
                            </div>
                          )}
                          {ev.description && (
                            <div className="text-slate-400 pl-4">{ev.description}</div>
                          )}
                          {ev.performed_by_type && (
                            <div className="text-slate-500 pl-4 capitalize">
                              By: {ev.performed_by_type}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
