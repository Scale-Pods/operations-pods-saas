import React, { useEffect, useState, useCallback } from 'react';
import {
  Ticket,
  AlertCircle,
  Clock,
  CheckCircle2,
  Flame,
  RefreshCw,
  Plus,
  Activity,
  ArrowRight,
} from 'lucide-react';
import { CcDashboardStats, CcTicket, CcTicketEvent } from '../../types/customerCare';
import {
  fetchCcDashboardStats,
  fetchRecentTicketEvents,
  fetchRecentTickets,
} from '../../lib/customerCareApi';
import { P2AiInsightsSection } from './P2AiInsightsSection';
import { P2InfoPopover } from './P2InfoPopover';

interface P2OverviewDashboardProps {
  organizationId: string;
  organisationName?: string;
  onSelectTicket: (ticket: CcTicket) => void;
  onNavigateToTickets: () => void;
  onOpenCreateTicket: () => void;
  onNavigateToKnowledgeBase?: () => void;
}

export const P2OverviewDashboard: React.FC<P2OverviewDashboardProps> = ({
  organizationId,
  organisationName,
  onSelectTicket,
  onNavigateToTickets,
  onOpenCreateTicket,
  onNavigateToKnowledgeBase,
}) => {
  const [activePopoverId, setActivePopoverId] = useState<string | null>(null);
  const [stats, setStats] = useState<CcDashboardStats | null>(null);
  const [recentTickets, setRecentTickets] = useState<CcTicket[]>([]);
  const [recentEvents, setRecentEvents] = useState<CcTicketEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [showReviewerDemo, setShowReviewerDemo] = useState<boolean>(false);

  const loadDashboard = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [statsRes, ticketsRes, eventsRes] = await Promise.all([
        fetchCcDashboardStats(organizationId),
        fetchRecentTickets(organizationId, 6),
        fetchRecentTicketEvents(organizationId, 6),
      ]);
      setStats(statsRes);
      setRecentTickets(ticketsRes);
      setRecentEvents(eventsRes);
    } catch (err: any) {
      setError(err?.message || 'Failed to load support dashboard.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!organizationId) {
    return (
      <div className="liquid-glass-card rounded-2xl p-8 border border-white/15 text-center text-slate-300">
        Select or create an organization to view Customer Care & Service Desk.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="liquid-glass-card rounded-2xl p-10 border border-white/15 flex items-center justify-center gap-3 text-slate-300">
        <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
        <span>Loading support dashboard...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="liquid-glass-card rounded-2xl p-6 border border-rose-500/30 bg-rose-500/10 text-rose-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          onClick={loadDashboard}
          className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  const metricCards = [
    {
      label: 'Total Tickets',
      value: stats?.total ?? 0,
      icon: Ticket,
      accent: 'text-cyan-400',
      border: 'border-cyan-500/30',
      description: 'All support tickets of this organisation.',
    },
    {
      label: 'Open Tickets',
      value: stats?.open ?? 0,
      icon: AlertCircle,
      accent: 'text-blue-400',
      border: 'border-blue-500/30',
      description: 'Tickets that are not yet resolved and still need attention.',
    },
    {
      label: 'In Progress',
      value: stats?.inProgress ?? 0,
      icon: RefreshCw,
      accent: 'text-amber-400',
      border: 'border-amber-500/30',
      description: 'Tickets currently being worked on.',
    },
    {
      label: 'Pending Tickets',
      value: stats?.pending ?? 0,
      icon: Clock,
      accent: 'text-purple-400',
      border: 'border-purple-500/30',
      description: 'Tickets waiting on a response or further action.',
    },
    {
      label: 'Resolved Tickets',
      value: stats?.resolved ?? 0,
      icon: CheckCircle2,
      accent: 'text-emerald-400',
      border: 'border-emerald-500/30',
      description: 'Tickets that have been resolved or closed.',
    },
    {
      label: 'Urgent / High Priority',
      value: stats?.urgentOrHigh ?? 0,
      icon: Flame,
      accent: 'text-rose-400',
      border: 'border-rose-500/30',
      description: 'Tickets marked High or Urgent that should be handled first.',
    },
  ];

  const totalForDist = stats?.total || 1;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            {organisationName || 'Customer Care & Service Desk'}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Support overview, ticket distributions, and recent service activity
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowReviewerDemo(true)}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium transition-colors"
          >
            Reviewer Demo
          </button>
          <button
            onClick={loadDashboard}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={onOpenCreateTicket}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow transition-all"
          >
            <Plus className="w-4 h-4" />
            Create Ticket
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`liquid-glass-card rounded-2xl p-4 border ${card.border}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-400">{card.label}</span>
                <div className="flex items-center gap-1.5">
                  <Icon className={`w-4 h-4 ${card.accent}`} />
                  <P2InfoPopover
                    id={`kpi-${card.label}`}
                    activeId={activePopoverId}
                    onToggle={setActivePopoverId}
                    label={card.label}
                    description={card.description}
                  />
                </div>
              </div>
              <div className="text-2xl font-bold text-white">{card.value}</div>
            </div>
          );
        })}
      </div>

      <P2AiInsightsSection
        organisationId={organizationId}
        onNavigateToKnowledgeBase={onNavigateToKnowledgeBase ?? (() => {})}
        onNavigateToTickets={onNavigateToTickets}
      />

      {/* Distributions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Status Distribution */}
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
          <h2 className="text-base font-semibold text-white">Ticket Status Distribution</h2>
          {Object.keys(stats?.statusDistribution || {}).length === 0 ? (
            <p className="text-sm text-slate-400">No ticket data available yet.</p>
          ) : (
            <div className="space-y-3">
              {Object.entries(stats?.statusDistribution || {}).map(([status, count]) => {
                const pct = Math.round((count / totalForDist) * 100);
                return (
                  <div key={status} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="capitalize text-slate-300 font-medium">
                        {status.replace('_', ' ')}
                      </span>
                      <span className="text-slate-400">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Priority Distribution */}
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
          <h2 className="text-base font-semibold text-white">Priority Distribution</h2>
          {Object.keys(stats?.priorityDistribution || {}).length === 0 ? (
            <p className="text-sm text-slate-400">No ticket data available yet.</p>
          ) : (
            <div className="space-y-3">
              {Object.entries(stats?.priorityDistribution || {}).map(([priority, count]) => {
                const pct = Math.round((count / totalForDist) * 100);
                const barColor =
                  priority === 'urgent'
                    ? 'from-rose-500 to-pink-500'
                    : priority === 'high'
                    ? 'from-amber-400 to-orange-500'
                    : priority === 'medium'
                    ? 'from-cyan-400 to-blue-500'
                    : 'from-slate-400 to-slate-500';
                return (
                  <div key={priority} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="capitalize text-slate-300 font-medium">{priority}</span>
                      <span className="text-slate-400">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r ${barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Tickets & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Tickets Table */}
        <div className="lg:col-span-2 liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Recent Tickets</h2>
            <button
              onClick={onNavigateToTickets}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentTickets.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">
              No tickets found. Create your first ticket to get started.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase text-slate-400">
                    <th className="py-2.5 pr-3">Ticket #</th>
                    <th className="py-2.5 pr-3">Subject</th>
                    <th className="py-2.5 pr-3">Customer</th>
                    <th className="py-2.5 pr-3">Priority</th>
                    <th className="py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {recentTickets.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => onSelectTicket(t)}
                      className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                    >
                      <td className="py-3 pr-3 font-mono text-xs text-cyan-300">
                        {t.ticket_number}
                      </td>
                      <td className="py-3 pr-3 text-white font-medium max-w-[220px] truncate">
                        {t.subject}
                      </td>
                      <td className="py-3 pr-3 text-slate-300">
                        {t.customer?.customer_name || '—'}
                      </td>
                      <td className="py-3 pr-3 capitalize text-xs text-slate-300">
                        {t.priority}
                      </td>
                      <td className="py-3 capitalize text-xs text-slate-300">
                        {t.status.replace('_', ' ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">Recent Activity</h2>
          </div>

          {recentEvents.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">No recent activity recorded.</p>
          ) : (
            <div className="space-y-3">
              {recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between text-slate-300 font-medium">
                    <span className="capitalize">{ev.event_type.replace(/_/g, ' ')}</span>
                    <span className="text-slate-500">
                      {new Date(ev.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  {(ev.old_value || ev.new_value) && (
                    <div className="text-slate-400 truncate">
                      {ev.old_value ? `${ev.old_value} → ` : ''}
                      {ev.new_value || ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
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
8. Open the ticket, type a reply and click "Send". The reply arrives in
   Messenger.`}</pre>
          </div>
        </div>
      )}
    </div>
  );
};
