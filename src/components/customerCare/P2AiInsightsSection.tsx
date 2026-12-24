import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sparkles,
  RefreshCw,
  AlertCircle,
  Bot,
  UserCheck,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ShieldCheck,
  Eye,
  HelpCircle,
  BookOpen,
  ArrowRight,
} from 'lucide-react';
import { P2InfoPopover } from './P2InfoPopover';
import {
  CcAiScorecard,
  CcAutonomySummary,
  CcKbCoverage,
} from '../../types/customerCare';
import {
  fetchAiScorecard,
  fetchAutonomySummary,
  fetchKbCoverage,
} from '../../lib/customerCareApi';

interface P2AiInsightsSectionProps {
  organisationId: string;
  onNavigateToKnowledgeBase: () => void;
  onNavigateToTickets: () => void;
}

type CardState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
};

const PERIOD_OPTIONS = [7, 30, 90] as const;

const REASON_LABELS: Record<string, string> = {
  low_confidence: 'Low confidence',
  low_similarity: 'Weak KB match',
  risky_response_content: 'Sensitive wording',
  invalid_or_missing_citations: 'Missing citations',
  incomplete_answer: 'Incomplete answer',
  conflicting_kb_information: 'Conflicting KB info',
  escalation_flags_present: 'Escalation flag',
  channel_not_enabled: 'Channel not enabled',
  missing_recipient: 'No recipient',
  industry_pack_requires_review: 'Industry pack answer',
  claude_not_found: 'No KB match',
};

function formatReasonLabel(key: string): string {
  if (REASON_LABELS[key]) return REASON_LABELS[key];
  const spaced = key.replace(/_/g, ' ').trim();
  if (!spaced) return 'Other';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || Number.isNaN(minutes)) return '-';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 1440) return `${(minutes / 60).toFixed(1)} h`;
  return `${(minutes / 1440).toFixed(1)} d`;
}

function formatRate(rate: number | null): string {
  if (rate === null || Number.isNaN(rate)) return '-';
  return `${rate.toFixed(1)}%`;
}

export const P2AiInsightsSection: React.FC<P2AiInsightsSectionProps> = ({
  organisationId,
  onNavigateToKnowledgeBase,
  onNavigateToTickets,
}) => {
  const [days, setDays] = useState<number>(30);
  const [activePopoverId, setActivePopoverId] = useState<string | null>(null);
  const [scorecard, setScorecard] = useState<CardState<CcAiScorecard>>({
    data: null,
    loading: true,
    error: null,
  });
  const [autonomy, setAutonomy] = useState<CardState<CcAutonomySummary>>({
    data: null,
    loading: true,
    error: null,
  });
  const [coverage, setCoverage] = useState<CardState<CcKbCoverage>>({
    data: null,
    loading: true,
    error: null,
  });

  const requestIdRef = useRef(0);

  const loadAll = useCallback(async () => {
    if (!organisationId) return;
    const reqId = ++requestIdRef.current;

    setScorecard((prev) => ({ ...prev, loading: true, error: null }));
    setAutonomy((prev) => ({ ...prev, loading: true, error: null }));
    setCoverage((prev) => ({ ...prev, loading: true, error: null }));

    const [scoreRes, autoRes, covRes] = await Promise.allSettled([
      fetchAiScorecard(organisationId, days),
      fetchAutonomySummary(organisationId, days),
      fetchKbCoverage(organisationId, days),
    ]);

    if (requestIdRef.current !== reqId) return;

    if (scoreRes.status === 'fulfilled') {
      setScorecard({ data: scoreRes.value, loading: false, error: null });
    } else {
      setScorecard({
        data: null,
        loading: false,
        error: scoreRes.reason instanceof Error ? scoreRes.reason.message : 'Failed to load AI scorecard',
      });
    }

    if (autoRes.status === 'fulfilled') {
      setAutonomy({ data: autoRes.value, loading: false, error: null });
    } else {
      setAutonomy({
        data: null,
        loading: false,
        error: autoRes.reason instanceof Error ? autoRes.reason.message : 'Failed to load autonomy summary',
      });
    }

    if (covRes.status === 'fulfilled') {
      setCoverage({ data: covRes.value, loading: false, error: null });
    } else {
      setCoverage({
        data: null,
        loading: false,
        error: covRes.reason instanceof Error ? covRes.reason.message : 'Failed to load KB coverage',
      });
    }
  }, [organisationId, days]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const anyLoading = scorecard.loading || autonomy.loading || coverage.loading;

  const renderLoading = (label: string) => (
    <div className="flex items-center justify-center py-8 gap-2 text-xs text-slate-400" role="status" aria-label={label}>
      <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
      <span>{label}</span>
    </div>
  );

  const renderError = (message: string, onRetry: () => void) => (
    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 p-4 flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5 text-xs">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
        <span>{message}</span>
      </div>
      <button
        type="button"
        onClick={onRetry}
        aria-label="Retry loading"
        className="shrink-0 px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 transition-colors"
      >
        Retry
      </button>
    </div>
  );

  const sc = scorecard.data;
  const au = autonomy.data;
  const cv = coverage.data;

  const resolutionSegments = sc
    ? [
        {
          key: 'ai',
          label: 'AI-resolved',
          count: sc.aiResolved,
          color: 'bg-emerald-400',
          dot: 'bg-emerald-400',
          description:
            'The AI answered the ticket using the knowledge base. No team member replied or edited the answer. The customer did not reply within 72 hours. These tickets count towards the Autonomous rate.',
        },
        {
          key: 'pending',
          label: 'Awaiting 72h',
          count: sc.aiPending,
          color: 'bg-cyan-400',
          dot: 'bg-cyan-400',
          description:
            'The AI has answered these tickets without human help. The system is waiting 72 hours to see whether the customer replies. They are not counted as AI-resolved yet. If there is no reply and no human involvement, they become AI-resolved.',
        },
        {
          key: 'human',
          label: 'Human-resolved',
          count: sc.humanResolved,
          color: 'bg-blue-400',
          dot: 'bg-blue-400',
          description:
            'A team member helped to solve these tickets. This includes replying to the customer or editing the answer. They do not count as AI-resolved. A high number may show where the knowledge base can be improved.',
        },
        {
          key: 'escalated',
          label: 'Escalated',
          count: sc.escalated,
          color: 'bg-rose-400',
          dot: 'bg-rose-400',
          description:
            'These tickets were passed to a human for special attention. This can happen when the issue is urgent, sensitive or beyond what the AI can answer. A team member should review them. Escalated tickets never count as AI-resolved.',
        },
        {
          key: 'open',
          label: 'Open',
          count: sc.open,
          color: 'bg-slate-400',
          dot: 'bg-slate-400',
          description:
            'These tickets are not yet resolved. They may be newly submitted, assigned to a team member or being worked on. They still need a reply or an action. Check them regularly to avoid delays.',
        },
      ]
    : [];

  const totalAutonomyCount = au ? au.high.count + au.medium.count + au.low.count : 0;

  const coverageScore = cv?.score ?? null;
  const ringRadius = 30;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    coverageScore !== null
      ? ringCircumference - (Math.max(0, Math.min(100, coverageScore)) / 100) * ringCircumference
      : ringCircumference;

  return (
    <section aria-label="AI Support Performance" className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">AI Support Performance</h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Autonomous resolution, confidence-tiered routing, and knowledge base coverage
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/15 bg-white/5 p-0.5" role="group" aria-label="Time period">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setDays(opt)}
                aria-pressed={days === opt}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  days === opt
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt}d
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadAll}
            disabled={anyLoading}
            aria-label="Refresh AI insights"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${anyLoading ? 'animate-spin text-cyan-400' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Scorecard Row */}
      {scorecard.loading ? (
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15">
          {renderLoading('Loading AI scorecard...')}
        </div>
      ) : scorecard.error ? (
        renderError(scorecard.error, loadAll)
      ) : !sc || sc.total === 0 ? (
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 text-xs text-slate-400">
          No tickets in this period yet.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-400">AI-resolved</span>
              <div className="flex items-center gap-1.5">
                <Bot className="w-4 h-4 text-emerald-400" />
                <P2InfoPopover
                  id="ai-resolved"
                  activeId={activePopoverId}
                  onToggle={setActivePopoverId}
                  label="AI-resolved"
                  description="Tickets solved by AI with no human help and no customer reply for 72 hours."
                />
              </div>
            </div>
            <div className="text-2xl font-bold text-white">{sc.aiResolved.toLocaleString()}</div>
          </div>

          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-400">Human-resolved</span>
              <div className="flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-cyan-400" />
                <P2InfoPopover
                  id="human-resolved"
                  activeId={activePopoverId}
                  onToggle={setActivePopoverId}
                  label="Human-resolved"
                  description="Tickets solved with help from a team member."
                />
              </div>
            </div>
            <div className="text-2xl font-bold text-white">{sc.humanResolved.toLocaleString()}</div>
          </div>

          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-400">Escalated</span>
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <P2InfoPopover
                  id="escalated"
                  activeId={activePopoverId}
                  onToggle={setActivePopoverId}
                  label="Escalated"
                  description="Tickets raised to a human for special attention."
                />
              </div>
            </div>
            <div className="text-2xl font-bold text-white">{sc.escalated.toLocaleString()}</div>
          </div>

          <div className="liquid-glass-card rounded-2xl p-4 border border-emerald-500/30 bg-emerald-500/5">
            <div className="flex items-center justify-between gap-1 mb-1.5">
              <span className="text-xs font-medium text-emerald-300">Autonomous rate</span>
              <div className="flex items-center gap-1.5">
                {sc.aiPending > 0 && (
                  <span
                    title="Some AI replies are still inside the 72-hour confirmation window"
                    className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  >
                    Provisional
                  </span>
                )}
                <P2InfoPopover
                  id="autonomous-rate"
                  activeId={activePopoverId}
                  onToggle={setActivePopoverId}
                  label="Autonomous rate"
                  description='Percentage of tickets in the selected period resolved fully by AI. "Provisional" means the figure can still change.'
                />
              </div>
            </div>
            <div className="text-2xl font-bold text-emerald-400">
              {formatRate(sc.autonomousResolutionRate)}
            </div>
          </div>

          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-400">Avg first response</span>
              <div className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-400" />
                <P2InfoPopover
                  id="avg-first-response"
                  activeId={activePopoverId}
                  onToggle={setActivePopoverId}
                  label="Avg first response"
                  description="Average time taken to send the first reply to a customer."
                />
              </div>
            </div>
            <div className="text-2xl font-bold text-white">
              {formatDurationMinutes(sc.avgFirstResponseMinutes)}
            </div>
          </div>

          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-400">Avg resolution</span>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-purple-400" />
                <P2InfoPopover
                  id="avg-resolution"
                  activeId={activePopoverId}
                  onToggle={setActivePopoverId}
                  label="Avg resolution"
                  description="Average time taken to resolve a ticket"
                />
              </div>
            </div>
            <div className="text-2xl font-bold text-white">
              {formatDurationMinutes(sc.avgResolutionMinutes)}
            </div>
            {/* {(sc.avgResolutionMinutesAi !== null || sc.avgResolutionMinutesHuman !== null) && (
              <p className="text-[11px] text-slate-400 mt-1 truncate">
                AI {formatDurationMinutes(sc.avgResolutionMinutesAi)} · Human {formatDurationMinutes(sc.avgResolutionMinutesHuman)}
              </p>
            )} */}
          </div>
        </div>
      )}

      {/* Who resolved your tickets */}
      {/* <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-white">Who resolved your tickets</h3>
          <button
            type="button"
            onClick={onNavigateToTickets}
            className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
          >
            <span>View tickets</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {scorecard.loading ? (
          renderLoading('Loading resolution breakdown...')
        ) : scorecard.error ? (
          renderError(scorecard.error, loadAll)
        ) : !sc || sc.total === 0 ? (
          <p className="text-xs text-slate-400">No tickets in this period yet.</p>
        ) : (
          <>
            <div
              className="w-full h-3 rounded-full overflow-hidden bg-white/5 flex"
              role="img"
              aria-label="Ticket resolution breakdown bar"
            >
              {resolutionSegments.map((seg) => {
                const pct = sc.total > 0 ? (seg.count / sc.total) * 100 : 0;
                if (pct <= 0) return null;
                return (
                  <div
                    key={seg.key}
                    style={{ width: `${pct}%` }}
                    className={`${seg.color} h-full transition-all`}
                    title={`${seg.label}: ${seg.count} (${pct.toFixed(1)}%)`}
                  />
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
              {resolutionSegments.map((seg) => (
                <div key={seg.key} className="flex items-center gap-2 text-xs text-slate-300">
                  <span className={`w-2.5 h-2.5 rounded-full ${seg.dot}`} aria-hidden="true" />
                  <span>{seg.label}</span>
                  <span className="font-semibold text-white tabular-nums">{seg.count.toLocaleString()}</span>
                  <P2InfoPopover
                    id={`legend-${seg.key}`}
                    activeId={activePopoverId}
                    onToggle={setActivePopoverId}
                    label={seg.label}
                    description={seg.description}
                  />
                </div>
              ))}
            </div>

            <p className="text-[11px] text-slate-400">
              AI-resolved counts only after 72 hours with no customer reply and no human involvement.
            </p>
          </>
        )}
      </div> */}

      {/* Confidence-tiered autonomy + Knowledge base coverage */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Confidence-tiered autonomy */}
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
          <h3 className="text-base font-semibold text-white">Confidence-tiered autonomy</h3>

          {autonomy.loading ? (
            renderLoading('Loading autonomy summary...')
          ) : autonomy.error ? (
            renderError(autonomy.error, loadAll)
          ) : !au || totalAutonomyCount === 0 ? (
            <p className="text-xs text-slate-400">
              No AI-handled tickets yet. They will appear when new customer emails arrive.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* High */}
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-emerald-300">High confidence</span>
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="text-2xl font-bold text-white">{au.high.count.toLocaleString()}</div>
                  <p className="text-xs font-medium text-slate-200">AI replies automatically</p>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Confidence &gt;= {Math.round(au.thresholds.minConfidence * 100)}% and similarity &gt;= {au.thresholds.minSimilarity}, plus all safety checks
                  </p>
                </div>

                {/* Medium */}
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 space-y-2 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-amber-300">Medium confidence</span>
                      <Eye className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="text-2xl font-bold text-white">{au.medium.count.toLocaleString()}</div>
                    <p className="text-xs font-medium text-slate-200">Needs human approval</p>
                    <div className="flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-slate-400">
                      <span>Pending: <strong className="text-slate-200">{au.medium.pendingReview}</strong></span>
                      <span>Approved: <strong className="text-emerald-300">{au.medium.approved}</strong></span>
                      <span>Rejected: <strong className="text-rose-300">{au.medium.rejected}</strong></span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToKnowledgeBase}
                    className="w-full mt-2 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 transition-colors"
                  >
                    Review drafts
                  </button>
                </div>

                {/* Low */}
                <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5 space-y-2 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-rose-300">Low confidence</span>
                      <HelpCircle className="w-4 h-4 text-rose-400" />
                    </div>
                    <div className="text-2xl font-bold text-white">{au.low.count.toLocaleString()}</div>
                    <p className="text-xs font-medium text-slate-200">Handed to a human agent</p>
                    <p className="text-[11px] text-slate-400">The KB had no usable answer</p>
                    {Object.keys(au.low.byReason).length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {Object.entries(au.low.byReason)
                          .sort((a, b) => b[1] - a[1])
                          .slice(0, 3)
                          .map(([reason, count]) => (
                            <span
                              key={reason}
                              className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-300"
                            >
                              {formatReasonLabel(reason)} ({count})
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToKnowledgeBase}
                    className="w-full mt-2 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 transition-colors"
                  >
                    View gaps
                  </button>
                </div>
              </div>

            </>
          )}
        </div>

        {/* Knowledge base coverage */}
        <div className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-cyan-400" />
              <h3 className="text-base font-semibold text-white">Knowledge base coverage</h3>
            </div>
            <button
              type="button"
              onClick={onNavigateToKnowledgeBase}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
            >
              <span>View all in Knowledge Base</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {coverage.loading ? (
            renderLoading('Loading knowledge base coverage...')
          ) : coverage.error ? (
            renderError(coverage.error, loadAll)
          ) : !cv || cv.total === 0 ? (
            <p className="text-xs text-slate-400">
              No question data yet. Add an industry in your organisation profile or wait for customer tickets.
            </p>
          ) : (
            <>
              <div className="flex items-center gap-4">
                <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
                  <svg className="w-20 h-20 -rotate-90" viewBox="0 0 72 72" aria-hidden="true">
                    <circle
                      cx="36"
                      cy="36"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      className="text-white/10"
                    />
                    <circle
                      cx="36"
                      cy="36"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      className="text-cyan-400 transition-all"
                    />
                  </svg>
                  <span className="absolute text-sm font-bold text-white">
                    {coverageScore !== null ? `${Math.round(coverageScore)}%` : '-'}
                  </span>
                </div>

                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {cv.covered} of {cv.total} questions covered
                  </p>
                  <p className="text-xs text-cyan-300">
                    {cv.mode === 'industry'
                      ? `Industry questions: ${cv.industry || 'General'}`
                      : 'Based on your real customer questions'}
                  </p>
                  {cv.note && <p className="text-[11px] text-slate-400">{cv.note}</p>}
                </div>
              </div>

              {cv.missing.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-medium text-slate-400">Missing questions</p>
                  <div className="space-y-1.5">
                    {[...cv.missing]
                      .sort((a, b) => {
                        const getTs = (item: typeof a): number | null => {
                          const rec = item as typeof a & {
                            createdAt?: string | number | Date | null;
                            created_at?: string | number | Date | null;
                          };
                          const raw = rec.createdAt ?? rec.created_at;
                          if (raw == null) return null;
                          const ts = new Date(raw).getTime();
                          return Number.isNaN(ts) ? null : ts;
                        };
                        const ta = getTs(a);
                        const tb = getTs(b);
                        if (ta === null && tb === null) return 0;
                        if (ta === null) return 1;
                        if (tb === null) return -1;
                        return tb - ta;
                      })
                      .slice(0, 2)
                      .map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 flex items-start justify-between gap-3"
                      >
                        <p className="text-xs text-slate-200 leading-snug">{item.question}</p>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.category && (
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-slate-300">
                              {item.category}
                            </span>
                          )}
                          {cv.mode === 'industry' && item.bestSimilarity !== null && (
                            <span className="text-[10px] text-slate-400 whitespace-nowrap">
                              closest match {Math.round(item.bestSimilarity * 100)}%
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
};
