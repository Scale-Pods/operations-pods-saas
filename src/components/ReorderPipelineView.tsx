import React, { useState } from 'react';
import {
  Sparkles,
  Search,
  Filter,
  Clock,
  MessageSquare,
  PhoneCall,
  FileText,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Calendar,
  Package,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { ReorderCycleItem, OutreachStage, OutreachRecord } from '../types';

interface ReorderPipelineViewProps {
  items: ReorderCycleItem[];
  outreachByCustomer?: Record<string, OutreachRecord[]>;
  orgCurrency?: string;
  onOpenRateModal: (item: ReorderCycleItem) => void;
  onSimulateOutreach: (id: string) => Promise<{ success: boolean; error?: string } | void>;
  onAdvanceStage: (id: string, nextStage: OutreachStage) => Promise<{ success: boolean; error?: string } | void>;
  onRetryOutreach?: (outreachId: string, customerId: string) => Promise<{ success: boolean; error?: string } | void>;
  onRefreshPipeline?: () => Promise<void> | void;
  onRunPrediction: (customerId?: string) => Promise<void>;
  isPredicting: boolean;
}

function getCurrencyCode(raw?: string): string {
  if (!raw) return '';
  const match = raw.trim().match(/\b([A-Za-z]{3})\b/);
  return match ? match[1].toUpperCase() : raw.trim();
}

function getOutreachBadgeClass(status: string): string {
  switch (status) {
    case 'failed':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case 'replied':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'read':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
    case 'delivered':
      return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    case 'sent':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    default:
      return 'bg-white/10 text-slate-300 border-white/20';
  }
}

function formatTouchpointTime(ts?: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  return isNaN(d.getTime()) ? ts : d.toLocaleString();
}

function sortOutreachNewestFirst(rows: OutreachRecord[]): OutreachRecord[] {
  return [...rows].sort((a, b) => {
    const ta = new Date(a.responded_at || a.contacted_at || 0).getTime();
    const tb = new Date(b.responded_at || b.contacted_at || 0).getTime();
    if (tb !== ta) return tb - ta;
    return (b.touchpoint_number || 0) - (a.touchpoint_number || 0);
  });
}

const STAGES: { key: OutreachStage; title: string; countColor: string; bgBadge: string }[] = [
  { key: 'prediction_due', title: '1. Prediction Due (≤7d)', countColor: 'text-slate-300', bgBadge: 'bg-slate-500/15 border-slate-500/30' },
  { key: 'day0_outreach', title: '2. Day 0 Outreach Sent', countColor: 'text-cyan-300', bgBadge: 'bg-cyan-500/15 border-cyan-500/30' },
  { key: 'interest_captured', title: '3. Interest Captured (Portal)', countColor: 'text-amber-300', bgBadge: 'bg-amber-500/15 border-amber-500/30' },
  { key: 'quote_sent', title: '4. Quotation Delivered', countColor: 'text-purple-300', bgBadge: 'bg-purple-500/15 border-purple-500/30' },
  { key: 'order_confirmed', title: '5. Reorder Confirmed', countColor: 'text-emerald-300', bgBadge: 'bg-emerald-500/15 border-emerald-500/30' },
];

export const ReorderPipelineView: React.FC<ReorderPipelineViewProps> = ({
  items,
  outreachByCustomer = {},
  orgCurrency,
  onOpenRateModal,
  onSimulateOutreach,
  onAdvanceStage,
  onRetryOutreach,
  onRefreshPipeline,
  onRunPrediction,
  isPredicting
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [salesRepFilter, setSalesRepFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'predictions' | 'kanban'>('predictions');
  const [sortBy, setSortBy] = useState<'date_asc' | 'qty_desc' | 'confidence_desc'>('date_asc');
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 20;
  const [startingIds, setStartingIds] = useState<Record<string, boolean>>({});
  const [transitioningIds, setTransitioningIds] = useState<Record<string, boolean>>({});
  const [retryingIds, setRetryingIds] = useState<Record<string, boolean>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Record<string, boolean>>({});

  const handleStartDay0 = async (id: string) => {
    if (startingIds[id]) return;
    setStartingIds(prev => ({ ...prev, [id]: true }));
    setActionErrors(prev => ({ ...prev, [id]: '' }));
    try {
      const res = await onSimulateOutreach(id);
      if (res && !res.success) {
        setActionErrors(prev => ({ ...prev, [id]: res.error || 'Failed to start outreach.' }));
      }
    } catch (err: any) {
      setActionErrors(prev => ({ ...prev, [id]: err?.message || 'Failed to start outreach.' }));
    } finally {
      setStartingIds(prev => ({ ...prev, [id]: false }));
    }
  };

  const handleTransition = async (id: string, nextStage: OutreachStage) => {
    if (transitioningIds[id]) return;
    setTransitioningIds(prev => ({ ...prev, [id]: true }));
    setActionErrors(prev => ({ ...prev, [id]: '' }));
    try {
      const res = await onAdvanceStage(id, nextStage);
      if (res && !res.success) {
        setActionErrors(prev => ({ ...prev, [id]: res.error || 'Failed to update stage.' }));
      }
    } catch (err: any) {
      setActionErrors(prev => ({ ...prev, [id]: err?.message || 'Failed to update stage.' }));
    } finally {
      setTransitioningIds(prev => ({ ...prev, [id]: false }));
    }
  };

  const handleRetry = async (outreachId: string, customerId: string, cardId: string) => {
    if (!onRetryOutreach || retryingIds[outreachId]) return;
    setRetryingIds(prev => ({ ...prev, [outreachId]: true }));
    setActionErrors(prev => ({ ...prev, [cardId]: '' }));
    try {
      const res = await onRetryOutreach(outreachId, customerId);
      if (res && !res.success) {
        setActionErrors(prev => ({ ...prev, [cardId]: res.error || 'Retry failed.' }));
      }
    } catch (err: any) {
      setActionErrors(prev => ({ ...prev, [cardId]: err?.message || 'Retry failed.' }));
    } finally {
      setRetryingIds(prev => ({ ...prev, [outreachId]: false }));
    }
  };

  const filteredItems = items
    .filter(item => {
      const matchesSearch =
        item.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.productPreference.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.contactPerson.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesRep = salesRepFilter === 'all' || item.salesRep === salesRepFilter;
      return matchesSearch && matchesRep;
    })
    .sort((a, b) => {
      if (sortBy === 'qty_desc') {
        return (b.predictedOrderQuantity || 0) - (a.predictedOrderQuantity || 0);
      }
      if (sortBy === 'confidence_desc') {
        return (b.reorderProbability || 0) - (a.reorderProbability || 0);
      }
      const da = a.predictedReorderDate || '9999-12-31';
      const db = b.predictedReorderDate || '9999-12-31';
      return da.localeCompare(db);
    });

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = filteredItems.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
  const hasAnyAmount = items.some((i) => (i.lastOrderValue || 0) > 0);

  const uniqueReps = Array.from(new Set(items.map(i => i.salesRep)));
  const overdueItems = filteredItems.filter(i => i.daysUntilReorder < 0);

  return (
    <div className="space-y-4">
      {/* Search & Filter Bar */}
      <div className="p-4 rounded-2xl liquid-glass border border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Search reorder pipeline"
            placeholder="Search by customer, product, or contact..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
          {/* View Switcher: Paginated Predictions List vs Kanban */}
          <div className="flex items-center p-1 rounded-xl bg-black/30 border border-white/10">
            <button
              type="button"
              onClick={() => setViewMode('predictions')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                viewMode === 'predictions'
                  ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Predictions ({filteredItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                viewMode === 'kanban'
                  ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Pipeline Stages</span>
            </button>
          </div>

          {viewMode === 'predictions' && (
            <select
              aria-label="Sort predictions"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as any);
                setCurrentPage(1);
              }}
              className="liquid-glass-input min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
            >
              <option value="date_asc">Soonest Predicted Date</option>
              <option value="qty_desc">Highest Predicted Qty</option>
              <option value="confidence_desc">Highest Confidence</option>
            </select>
          )}

          <label htmlFor="pipeline-rep-filter" className="flex items-center gap-1.5 text-xs text-slate-300">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>Sales Rep:</span>
          </label>
          <select
            id="pipeline-rep-filter"
            value={salesRepFilter}
            onChange={(e) => {
              setSalesRepFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="liquid-glass-input min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
          >
            <option value="all">All Sales Reps</option>
            {uniqueReps.map(rep => (
              <option key={rep} value={rep}>{rep}</option>
            ))}
          </select>

          <button
            onClick={() => onRunPrediction()}
            disabled={isPredicting}
            className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold glass-btn-primary flex items-center gap-1.5"
            title="Run Claude AI Prediction across all ingested customer orders"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isPredicting ? 'animate-spin' : ''}`} />
            <span>{isPredicting ? 'Predicting Orders...' : 'Start Prediction'}</span>
          </button>
        </div>
      </div>

      {/* Loading Skeleton while predicting with empty pipeline */}
      {isPredicting && items.length === 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 animate-pulse" aria-busy="true">
          {STAGES.map(stage => (
            <div key={stage.key} className="rounded-2xl liquid-glass border border-white/10 p-4 min-h-[220px] space-y-3">
              <div className="h-4 w-2/3 rounded bg-white/10" />
              <div className="h-24 rounded-xl bg-white/5" />
              <div className="h-24 rounded-xl bg-white/5" />
            </div>
          ))}
        </div>
      )}

      {/* Friendly Empty State when no predictions yet */}
      {!isPredicting && items.length === 0 && (
        <div className="empty-state space-y-2">
          <p className="text-sm font-semibold text-white">No reorder predictions yet</p>
          <p className="helper-text max-w-md mx-auto">
            Sync your order history in Google Sheets Hub, then click &ldquo;Start Prediction&rdquo; above to forecast upcoming customer reorders.
          </p>
        </div>
      )}

      {/* Overdue Alerts */}
      {overdueItems.length > 0 && (
        <div className="p-4 rounded-2xl border border-rose-500/35 bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-rose-500/15 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-300">
            <AlertCircle className="w-4 h-4 text-rose-400" />
            <span>Overdue Alerts</span>
            <span className="badge bg-rose-500/20 text-rose-200 border-rose-500/30">
              {overdueItems.length}
            </span>
          </div>
          <div className="space-y-2">
            {overdueItems.map(item => (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-black/30 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="text-xs text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-bold text-white">{item.customerName}</span>
                    <span className="text-cyan-200/90">{item.productPreference}</span>
                    <span className="font-semibold text-rose-300">
                      Overdue by {Math.abs(item.daysUntilReorder)} days
                    </span>
                    <span className="text-slate-400">Rep: {item.salesRep}</span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <button
                    onClick={() => handleStartDay0(item.id)}
                    disabled={Boolean(startingIds[item.id])}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <PhoneCall className={`w-3.5 h-3.5 ${startingIds[item.id] ? 'animate-spin' : ''}`} />
                    <span>{startingIds[item.id] ? 'Starting...' : 'Trigger Day 0 Sequence'}</span>
                  </button>
                  {actionErrors[item.id] && (
                    <span className="text-xs text-rose-400">{actionErrors[item.id]}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Paginated Predictions Table View (Default) */}
      {items.length > 0 && viewMode === 'predictions' && (
        <div className="rounded-2xl liquid-glass-card border border-white/10 overflow-hidden shadow-glass">
          <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-white/[0.02]">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-white">Upcoming Order Predictions</h3>
              <span className="badge bg-cyan-500/15 text-cyan-300 border-cyan-500/30">
                {filteredItems.length} customers
              </span>
            </div>
            <span className="text-xs text-slate-400">
              Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filteredItems.length)} of {filteredItems.length}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-xs font-bold uppercase tracking-wider text-slate-400 bg-black/20">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Predicted Next Date</th>
                  <th className="py-3 px-4">Predicted Quantity</th>
                  <th className="py-3 px-4">Last Order</th>
                  {hasAnyAmount && <th className="py-3 px-4">Est. Value</th>}
                  <th className="py-3 px-4">Cadence &amp; Trend</th>
                  <th className="py-3 px-4">Confidence</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {paginatedItems.map(item => (
                  <tr key={item.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-white">{item.customerName}</div>
                      <div className="text-slate-400 line-clamp-1">{item.productPreference}</div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-bold text-cyan-300 tabular-nums">
                        {item.predictedReorderDate || 'Pending'}
                      </div>
                      <div className="text-slate-400 text-[11px]">
                        {item.daysUntilReorder <= 0
                          ? 'Due soon'
                          : `In ${item.daysUntilReorder} days`}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold tabular-nums">
                        <Package className="w-3.5 h-3.5" />
                        <span>
                          {item.predictedOrderQuantity !== undefined
                            ? `${item.predictedOrderQuantity} ${item.quantityUnit || 'units'}`
                            : item.lastOrderQuantity}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-slate-300">
                      <div className="tabular-nums font-medium">{item.lastOrderQuantity}</div>
                      <div className="text-slate-500 text-[11px]">{item.lastOrderDate || '-'}</div>
                    </td>
                    {hasAnyAmount && (
                      <td className="py-3.5 px-4 whitespace-nowrap tabular-nums text-slate-200 font-semibold">
                        {item.lastOrderValue > 0 ? (
                          (() => {
                            const curr = getCurrencyCode(item.currency || orgCurrency);
                            return `${curr ? `${curr} ` : ''}${item.lastOrderValue.toLocaleString()}`;
                          })()
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>
                    )}
                    <td className="py-3.5 px-4">
                      <div className="text-slate-300">{item.cadence || `Every ~${item.averageOrderIntervalDays || 30}d`}</div>
                      {item.trend && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-white/10 text-[11px] text-slate-300 capitalize">
                          {item.trend}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="badge bg-emerald-500/15 text-emerald-300 border-emerald-500/30 tabular-nums">
                        {item.reorderProbability}%
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {item.stage === 'prediction_due' ? (
                        <button
                          onClick={() => handleStartDay0(item.id)}
                          disabled={Boolean(startingIds[item.id])}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 transition-all inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <PhoneCall className={`w-3 h-3 ${startingIds[item.id] ? 'animate-spin' : ''}`} />
                          <span>{startingIds[item.id] ? 'Starting...' : 'Outreach'}</span>
                        </button>
                      ) : (
                        <span className="text-slate-400 capitalize">{item.stage.replace('_', ' ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-white/10 flex items-center justify-between gap-3 bg-black/20">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="btn-secondary px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <span className="text-xs text-slate-300 font-medium tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="btn-secondary px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Kanban Stage Columns */}
      {viewMode === 'kanban' && (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {STAGES.map(stage => {
          const stageItems = filteredItems.filter(i => i.stage === stage.key && i.daysUntilReorder >= 0);

          return (
            <div 
              key={stage.key}
              className="flex flex-col rounded-2xl liquid-glass border border-white/10 p-4 min-h-[480px] bg-white/[0.02]"
            >
              {/* Column Header */}
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10">
                <span className="text-xs font-bold text-white tracking-tight">{stage.title}</span>
                <span className={`badge ${stage.bgBadge} ${stage.countColor}`}>
                  {stageItems.length}
                </span>
              </div>

              {/* Column Cards */}
              <div className="space-y-3 flex-1 overflow-y-auto">
                {stageItems.length === 0 ? (
                  <div className="empty-state py-6 px-3 text-xs">
                    <span>No customers in this stage</span>
                  </div>
                ) : (
                  stageItems.map(item => (
                    <div
                      key={item.id}
                      className="p-4 rounded-xl liquid-glass-card border border-white/10 space-y-2.5 transition-all group"
                    >
                      {/* Customer Name & Probability */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors">
                            {item.customerName}
                          </h4>
                          <span className="text-xs text-slate-400 block">{item.contactPerson}</span>
                        </div>
                        <span 
                          title="Replenishment Probability"
                          className="shrink-0 badge bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        >
                          {item.reorderProbability}%
                        </span>
                      </div>

                      {/* Product Preference, Predicted Quantity & Last Order */}
                      <div className="p-2.5 rounded-lg bg-black/20 text-xs text-slate-300 border border-white/5 space-y-1">
                        <div className="text-cyan-200/90 font-medium line-clamp-1">
                          {item.productPreference}
                        </div>
                        {item.predictedOrderQuantity !== undefined && (
                          <div className="flex items-center justify-between text-xs pt-0.5">
                            <span className="text-emerald-300 font-bold">
                              Predicted Qty: {item.predictedOrderQuantity} {item.quantityUnit || 'units'}
                            </span>
                            {item.trend && (
                              <span className="px-1.5 py-0.5 rounded bg-white/10 text-slate-300 capitalize">
                                {item.trend}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="flex justify-between text-xs text-slate-400">
                          <span>Last: {item.lastOrderQuantity}</span>
                          {item.lastOrderValue > 0 && (
                            <span className="tabular-nums">
                              {(() => {
                                const curr = getCurrencyCode(item.currency || orgCurrency);
                                return `${curr ? `${curr} ` : ''}${item.lastOrderValue.toLocaleString()}`;
                              })()}
                            </span>
                          )}
                        </div>
                      </div>

                      {item.aiReasoning && (
                        <p className="text-xs text-slate-400 leading-snug line-clamp-2 italic">
                          &ldquo;{item.aiReasoning}&rdquo;
                        </p>
                      )}

                      {/* Latest Outreach Touchpoint & Per-Customer Timeline */}
                      {(() => {
                        const rows = sortOutreachNewestFirst(outreachByCustomer[item.customerId] || []);
                        const latest = rows[0];
                        if (!latest) return null;
                        const ts = formatTouchpointTime(latest.responded_at || latest.contacted_at);
                        const isExpanded = Boolean(expandedTimelineIds[item.id]);
                        return (
                          <div className="p-2.5 rounded-lg bg-black/25 border border-white/10 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-1.5 flex-wrap">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200 uppercase font-semibold">
                                  {latest.channel}
                                </span>
                                <span className={`badge uppercase ${getOutreachBadgeClass(latest.outreach_status)}`}>
                                  {latest.outreach_status}
                                </span>
                              </div>
                              {ts && <span className="text-slate-400">{ts}</span>}
                            </div>
                            <p className="text-slate-300 leading-snug line-clamp-2">
                              {latest.response_message || latest.message_content}
                            </p>
                            <div className="flex items-center justify-between gap-2">
                              {latest.outreach_status === 'failed' && onRetryOutreach ? (
                                <button
                                  onClick={() => handleRetry(latest.id, item.customerId, item.id)}
                                  disabled={Boolean(retryingIds[latest.id])}
                                  className="min-h-[32px] px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30 font-semibold disabled:opacity-50"
                                >
                                  {retryingIds[latest.id] ? 'Retrying...' : 'Retry'}
                                </button>
                              ) : <span />}
                              <button
                                type="button"
                                onClick={() => setExpandedTimelineIds(prev => ({ ...prev, [item.id]: !isExpanded }))}
                                className="min-h-[32px] text-cyan-300 hover:text-cyan-200 flex items-center gap-0.5 font-medium"
                              >
                                <span>Timeline ({rows.length})</span>
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            {isExpanded && (
                              <div className="pt-1.5 border-t border-white/10 space-y-1.5 max-h-40 overflow-y-auto">
                                {rows.map(r => {
                                  const rTs = formatTouchpointTime(r.responded_at || r.contacted_at);
                                  return (
                                    <div key={r.id} className="p-2 rounded bg-white/[0.03] border border-white/5 space-y-0.5">
                                      <div className="flex items-center justify-between gap-1 flex-wrap">
                                        <div className="flex items-center gap-1">
                                          <span className="text-slate-400">#{r.touchpoint_number}</span>
                                          <span className="uppercase text-slate-200 font-semibold">{r.channel}</span>
                                          <span className={`badge uppercase ${getOutreachBadgeClass(r.outreach_status)}`}>
                                            {r.outreach_status}
                                          </span>
                                        </div>
                                        {rTs && <span className="text-xs text-slate-400">{rTs}</span>}
                                      </div>
                                      <p className="text-slate-300 leading-snug">{r.message_content}</p>
                                      {r.response_message && (
                                        <p className="text-emerald-300 leading-snug">Reply: {r.response_message}</p>
                                      )}
                                      {r.outreach_status === 'failed' && onRetryOutreach && (
                                        <button
                                          onClick={() => handleRetry(r.id, item.customerId, item.id)}
                                          disabled={Boolean(retryingIds[r.id])}
                                          className="mt-1 px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30 font-semibold disabled:opacity-50"
                                        >
                                          {retryingIds[r.id] ? 'Retrying...' : 'Retry'}
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Cadence Timing */}
                      <div className="flex items-center justify-between text-xs text-slate-400 pt-0.5">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-cyan-400" />
                          <span>
                            {item.daysUntilReorder <= 0
                              ? `Due (${Math.abs(item.daysUntilReorder)}d ago)`
                              : `Due in ${item.daysUntilReorder} days`}
                          </span>
                        </div>
                        <span className="font-medium text-slate-300">{item.salesRep}</span>
                      </div>

                      {/* Action triggers depending on stage */}
                      <div className="pt-2 border-t border-white/5 flex flex-col gap-1.5">
                        
                        {item.stage === 'prediction_due' && (
                          <button
                            onClick={() => handleStartDay0(item.id)}
                            disabled={Boolean(startingIds[item.id])}
                            className="w-full min-h-[40px] py-2 rounded-lg text-xs font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                          >
                            <PhoneCall className={`w-3.5 h-3.5 ${startingIds[item.id] ? 'animate-spin' : ''}`} />
                            <span>{startingIds[item.id] ? 'Starting...' : 'Trigger Day 0 Sequence'}</span>
                          </button>
                        )}

                        {item.stage === 'day0_outreach' && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-slate-400 flex items-center gap-1">
                              <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                              Awaiting customer reply
                            </span>
                            {onRefreshPipeline && (
                              <button
                                type="button"
                                onClick={() => onRefreshPipeline()}
                                className="btn-secondary px-2.5 py-1.5 text-xs"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Refresh</span>
                              </button>
                            )}
                          </div>
                        )}

                        {item.stage === 'interest_captured' && (
                          <button
                            onClick={() => onOpenRateModal(item)}
                            className="w-full min-h-[40px] py-2 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-all shadow-glass flex items-center justify-center gap-1.5 animate-pulse"
                          >
                            <FileText className="w-3.5 h-3.5 text-slate-950" />
                            <span>Input Rate & Issue Quote</span>
                          </button>
                        )}

                        {item.stage === 'quote_sent' && (
                          <div className="space-y-1.5">
                            <div className="text-xs text-purple-300 flex justify-between">
                              <span className="tabular-nums">
                                Quote Active ({(() => {
                                  const curr = getCurrencyCode(item.currency || orgCurrency);
                                  const amt = item.quoteAmount !== undefined ? item.quoteAmount.toLocaleString() : '-';
                                  return curr ? `${curr} ${amt}` : amt;
                                })()})
                              </span>
                              <span>{item.quoteValidityDays || 5}d left</span>
                            </div>
                            <button
                              onClick={() => handleTransition(item.id, 'order_confirmed')}
                              disabled={Boolean(transitioningIds[item.id])}
                              className="w-full min-h-[40px] py-2 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{transitioningIds[item.id] ? 'Confirming...' : 'Mark Confirmed PO'}</span>
                            </button>
                          </div>
                        )}

                        {item.stage === 'order_confirmed' && (
                          <div className="text-xs text-emerald-400 font-medium flex items-center justify-center gap-1.5 py-2 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Logged to P5 Stock Ledger</span>
                          </div>
                        )}

                        {actionErrors[item.id] && (
                          <p className="text-xs text-rose-400 leading-snug">{actionErrors[item.id]}</p>
                        )}

                      </div>

                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
};
