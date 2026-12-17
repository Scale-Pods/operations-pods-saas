import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
} from 'lucide-react';
import {
  CcOrgMember,
  CcServiceType,
  CcTicket,
  CcTicketFilters,
} from '../../types/customerCare';
import { fetchTickets } from '../../lib/customerCareApi';
import { formatAssignedAgentLabel, getAssignedAgentDisplay, getTicketDecision } from './memberDisplay';

interface P2TicketsViewProps {
  organizationId: string;
  serviceTypes: CcServiceType[];
  members: CcOrgMember[];
  refreshKey: number;
  onSelectTicket: (ticket: CcTicket) => void;
  onOpenCreateTicket: () => void;
}

const PRIORITY_DUE_HOURS: Record<string, number> = {
  low: 48,
  medium: 24,
  high: 5,
  urgent: 2,
};

function getTicketDueInfo(t: CcTicket): { label: string; overdue: boolean } {
  if (t.status === 'resolved' || t.status === 'closed') {
    return { label: '-', overdue: false };
  }
  const createdMs = new Date(t.created_at).getTime();
  if (Number.isNaN(createdMs)) return { label: '-', overdue: false };
  const hours = PRIORITY_DUE_HOURS[t.priority] ?? 24;
  const dueMs = createdMs + hours * 3600000;
  const dueDate = new Date(dueMs);
  const label = dueDate.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const overdue = Date.now() > dueMs && t.status !== 'cancelled';
  return { label, overdue };
}

export const P2TicketsView: React.FC<P2TicketsViewProps> = ({
  organizationId,
  serviceTypes,
  members,
  refreshKey,
  onSelectTicket,
  onOpenCreateTicket,
}) => {
  const [filters, setFilters] = useState<CcTicketFilters>({
    search: '',
    status: 'all',
    priority: 'all',
    serviceTypeId: 'all',
    assignedTo: 'all',
    sortBy: 'created_at',
    sortDir: 'desc',
    page: 1,
    pageSize: 15,
  });

  const [tickets, setTickets] = useState<CcTicket[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTickets(organizationId, filters);
      setTickets(res.tickets);
      setTotalCount(res.totalCount);
    } catch (err: any) {
      setError(err?.message || 'Failed to load tickets.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, filters, refreshKey]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const toggleSort = (col: CcTicketFilters['sortBy']) => {
    setFilters((prev) => ({
      ...prev,
      sortBy: col,
      sortDir: prev.sortBy === col && prev.sortDir === 'desc' ? 'asc' : 'desc',
      page: 1,
    }));
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));

  const getMemberName = (assignedTo: string | null) =>
    getAssignedAgentDisplay(members, assignedTo);

  if (!organizationId) {
    return (
      <div className="liquid-glass-card rounded-2xl p-8 border border-white/15 text-center text-slate-300">
        Select or create an organization to manage tickets.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Support Tickets</h1>
          <p className="text-sm text-slate-400 mt-1">
            {totalCount} total ticket{totalCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadTickets}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={onOpenCreateTicket}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            Create Ticket
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, search: e.target.value, page: 1 }))
            }
            placeholder="Search #, subject, customer..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
          />
        </div>

        <select
          value={filters.status}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, status: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="open">Open</option>
          <option value="submitted">Submitted</option>
          <option value="unassigned">Unassigned</option>
          <option value="assigned">Assigned</option>
          <option value="in_progress">In Progress</option>
          <option value="waiting_for_customer">Waiting for Customer</option>
          <option value="escalated">Escalated</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
          <option value="reopened">Reopened</option>
        </select>

        <select
          value={filters.priority}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, priority: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <select
          value={filters.serviceTypeId}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, serviceTypeId: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Service Types</option>
          {serviceTypes.map((st) => (
            <option key={st.id} value={st.id}>
              {st.service_name}
            </option>
          ))}
        </select>

        <select
          value={filters.assignedTo}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, assignedTo: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Assignees</option>
          <option value="unassigned">Unassigned</option>
          {members.map((m) => (
            <option key={m.id} value={m.user_id || ''}>
              {formatAssignedAgentLabel(m)}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
            <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
            <span>Loading tickets...</span>
          </div>
        ) : error ? (
          <div className="p-6 flex items-center justify-between gap-4 text-rose-200 bg-rose-500/10">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              onClick={loadTickets}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
            >
              Retry
            </button>
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No tickets match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                  <th
                    onClick={() => toggleSort('ticket_number')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Ticket # <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Service Type</th>
                  <th
                    onClick={() => toggleSort('priority')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Priority <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th
                    onClick={() => toggleSort('status')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Status <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th className="py-3 px-4">Decision</th>
                  <th className="py-3 px-4">Assigned To</th>
                  <th
                    onClick={() => toggleSort('created_at')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Created Date <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th className="py-3 px-4">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {tickets.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => onSelectTicket(t)}
                    className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs text-cyan-300 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{t.ticket_number}</span>
                        {t.source_channel && (
                          <span className="px-1.5 py-0.5 rounded bg-white/10 text-slate-300 text-[10px] uppercase">
                            {t.source_channel}
                          </span>
                        )}
                        {t.is_escalated && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-semibold">
                            Escalated
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-white font-medium max-w-[240px] truncate">
                      {t.subject}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {t.customer?.customer_name || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                      {t.service_type?.service_name || 'General'}
                    </td>
                    <td className="py-3 px-4 capitalize text-xs whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full border ${
                          t.priority === 'urgent'
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                            : t.priority === 'high'
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                            : 'bg-slate-500/20 text-slate-300 border-slate-500/30'
                        }`}
                      >
                        {t.priority}
                      </span>
                    </td>
                    <td className="py-3 px-4 capitalize text-xs text-slate-300 whitespace-nowrap">
                      {t.status.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs">
                      {(() => {
                        const d = getTicketDecision(t);
                        return (
                          <span className="inline-flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded-full border ${d.tone}`}>{d.label}</span>
                            {d.note && <span className="text-[10px] text-slate-500">{d.note}</span>}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap text-xs">
                      {getMemberName(t.assigned_to)}
                    </td>
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap text-xs">
                      {new Date(t.created_at).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap text-xs">
                      {(() => {
                        const due = getTicketDueInfo(t);
                        if (due.label === '-') return <span className="text-slate-500">-</span>;
                        return (
                          <div className="flex items-center gap-1.5">
                            <span>{due.label}</span>
                            {due.overdue && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-semibold">
                                Overdue
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <span>
            Page {filters.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={filters.page <= 1}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              disabled={filters.page >= totalPages}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
