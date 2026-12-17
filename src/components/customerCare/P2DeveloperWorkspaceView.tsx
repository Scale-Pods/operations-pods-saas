import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Briefcase,
  Play,
  CheckCircle2,
  RefreshCw,
  AlertCircle,
  User,
  Lock,
} from 'lucide-react';
import { CcOrgMember, CcTicket, TicketStatus } from '../../types/customerCare';
import {
  fetchTickets,
  respondToAssignment,
  updateTicketStatus,
} from '../../lib/customerCareApi';
import { getTicketActions, getTicketDecision } from './memberDisplay';

interface P2DeveloperWorkspaceViewProps {
  organisationId: string;
  members: CcOrgMember[];
  onSelectTicket: (ticket: CcTicket) => void;
}

type WorkspaceBucket =
  | 'assigned'
  | 'new_assignments'
  | 'in_progress'
  | 'resolved'
  | 'closed';

const WORKFLOW_STEPS: { key: TicketStatus; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'assigned', label: 'Accepted' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'resolved', label: 'Resolved' },
];

function getWorkflowStepIndex(t: CcTicket): number {
  const status = t.status;
  if (status === 'resolved' || status === 'closed') return 3;
  if (status === 'in_progress' || status === 'escalated') return 2;
  if (t.assigned_to && t.assignment_status === 'accepted') return 1;
  return 0;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// function formatSlaLabel(ticket: CcTicket): { text: string; tone: string } {
//   if (!ticket.sla_resolution_due_at) {
//     return { text: 'No SLA', tone: 'text-slate-400 bg-white/5 border-white/10' };
//   }
//   const due = new Date(ticket.sla_resolution_due_at).getTime();
//   const diffMs = due - Date.now();
//   if (diffMs <= 0) {
//     return { text: 'SLA Overdue', tone: 'text-rose-300 bg-rose-500/15 border-rose-500/30' };
//   }
//   const hours = Math.floor(diffMs / 3600000);
//   const mins = Math.floor((diffMs % 3600000) / 60000);
//   const label = hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
//   return {
//     text: `SLA: ${label}`,
//     tone: hours < 2 ? 'text-amber-300 bg-amber-500/15 border-amber-500/30' : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
//   };
// }

export const P2DeveloperWorkspaceView: React.FC<P2DeveloperWorkspaceViewProps> = ({
  organisationId,
  members,
  onSelectTicket,
}) => {
  const activeAgents = useMemo(
    () => members.filter((m) => m.role !== 'viewer'),
    [members]
  );

  const [selectedAgentId, setSelectedAgentId] = useState<string>('all');
  const [bucket, setBucket] = useState<WorkspaceBucket>('assigned');
  const [tickets, setTickets] = useState<CcTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const resolveAgentName = useCallback(
    (assignedTo?: string | null): string => {
      if (!assignedTo) return 'Unassigned';
      const match = members.find(
        (m) => m.user_id === assignedTo || m.id === assignedTo
      );
      return match?.full_name || 'Unknown Agent';
    },
    [members]
  );

  const loadWorkspace = useCallback(async () => {
    if (!organisationId || !selectedAgentId) {
      setTickets([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTickets(organisationId, {
        search: '',
        status: 'all',
        priority: 'all',
        serviceTypeId: 'all',
        assignedTo: selectedAgentId,
        assignmentBucket: bucket,
        sortBy: 'created_at',
        sortDir: 'desc',
        page: 1,
        pageSize: 50,
      });
      setTickets(res.tickets);
    } catch (err: any) {
      setError(err?.message || 'Failed to load workspace tickets.');
    } finally {
      setLoading(false);
    }
  }, [organisationId, selectedAgentId, bucket]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleStartWork = async (ticket: CcTicket) => {
    setError(null);
    try {
      if (ticket.assignment_status !== 'accepted') {
        await respondToAssignment(organisationId, ticket.id, 'accept');
      } else {
        await updateTicketStatus(organisationId, ticket.id, ticket.status, 'in_progress');
      }
      loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to start work.');
    }
  };

  const handleStatus = async (ticket: CcTicket, next: TicketStatus) => {
    setError(null);
    try {
      await updateTicketStatus(organisationId, ticket.id, ticket.status, next);
      loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to update ticket status.');
    }
  };

  const TONES: Record<string, string> = {
    purple: 'bg-purple-500/20 hover:bg-purple-500/30 text-purple-300',
    emerald: 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300',
    rose: 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300',
    cyan: 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300',
    amber: 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300',
    slate: 'bg-slate-500/20 hover:bg-slate-500/30 text-slate-300',
  };
  const btn = (tone: string) =>
    `px-3 py-1.5 rounded-lg ${TONES[tone]} text-xs font-medium inline-flex items-center gap-1`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Developer & Agent Workspace
            </h1>
            <p className="text-sm text-slate-400">
              Manage assigned tickets, accept/reject assignments, and track SLA progress
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {activeAgents.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Agent:</span>
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-slate-200 text-xs focus:outline-none focus:border-cyan-400"
              >
                <option value="all" className="bg-slate-900 text-slate-200">
                  All Tickets
                </option>
                <option value="unassigned" className="bg-slate-900 text-slate-200">
                  Unassigned
                </option>
                {activeAgents.map((m) => (
                  <option
                    key={m.id}
                    value={m.user_id || m.id}
                    className="bg-slate-900 text-slate-200"
                  >
                    {m.full_name} ({(m.role || 'agent').replace(/_/g, ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            onClick={loadWorkspace}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 text-sm flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'assigned' as WorkspaceBucket, label: 'All' },
          { id: 'new_assignments' as WorkspaceBucket, label: 'New Assignments' },
          { id: 'in_progress' as WorkspaceBucket, label: 'In Progress' },
          { id: 'resolved' as WorkspaceBucket, label: 'Resolved' },
          { id: 'closed' as WorkspaceBucket, label: 'Closed' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setBucket(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium ${
              bucket === tab.id
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                : 'bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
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
            <span>Loading workspace...</span>
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No tickets in this workspace view.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {tickets.map((t) => {
              const act = getTicketActions(t);
              const decision = getTicketDecision(t);
              const stepIdx = getWorkflowStepIndex(t);

              return (
                <div
                  key={t.id}
                  className="p-4 hover:bg-white/[0.03] flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div
                      onClick={() => onSelectTicket(t)}
                      className="cursor-pointer space-y-1.5 flex-1 min-w-[240px]"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-cyan-300">
                          {t.ticket_number}
                        </span>
                        <span className="text-xs capitalize px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
                          {t.status.replace(/_/g, ' ')}
                        </span>
                        <span className="text-xs capitalize text-amber-300">
                          {t.priority}
                        </span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border ${decision.tone}`}>
                          {decision.label}
                        </span>
                        {t.is_escalated && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full border bg-rose-500/20 text-rose-300 border-rose-500/30">
                            Escalated
                          </span>
                        )}
                        {/* <span
                          className={`text-[11px] px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${sla.tone}`}
                        >
                          <Clock className="w-3 h-3" /> {sla.text}
                        </span> */}
                      </div>
                      <div className="text-sm font-medium text-white">{t.subject}</div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                        <span>
                          Customer: {t.customer?.customer_name || 'Unknown Customer'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-500" />
                          Assigned: {resolveAgentName(t.assigned_to)}
                        </span>
                        <span>Created: {formatDate(t.created_at)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {act.canStart && (
                        <button onClick={() => handleStartWork(t)} className={btn('cyan')}>
                          <Play className="w-3.5 h-3.5" /> Work Started
                        </button>
                      )}
                      {act.canResolve && (
                        <button onClick={() => handleStatus(t, 'resolved')} className={btn('emerald')}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Resolved
                        </button>
                      )}
                      {act.canClose && (
                        <button onClick={() => handleStatus(t, 'closed')} className={btn('slate')}>
                          <Lock className="w-3.5 h-3.5" /> Closed
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Visible resolution workflow progress */}
                  <div className="flex items-center gap-1.5 pt-1">
                    {WORKFLOW_STEPS.map((step, idx) => {
                      const active = idx === stepIdx;
                      const completed = idx < stepIdx;
                      return (
                        <React.Fragment key={step.key}>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-md border ${
                              active
                                ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200 font-medium'
                                : completed
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                : 'bg-white/5 border-white/10 text-slate-500'
                            }`}
                          >
                            {step.label}
                          </span>
                          {idx < WORKFLOW_STEPS.length - 1 && (
                            <span className="text-slate-600 text-xs">→</span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};