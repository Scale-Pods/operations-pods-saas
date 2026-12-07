import React, { useState } from 'react';
import { 
  Sparkles, 
  Search, 
  Filter, 
  ArrowUpRight, 
  Clock, 
  MessageSquare, 
  PhoneCall, 
  FileText, 
  CheckCircle2, 
  AlertCircle,
  TrendingUp,
  UserCheck
} from 'lucide-react';
import { ReorderCycleItem, OutreachStage } from '../types';

interface ReorderPipelineViewProps {
  items: ReorderCycleItem[];
  onOpenRateModal: (item: ReorderCycleItem) => void;
  onSimulateOutreach: (id: string) => void;
  onAdvanceStage: (id: string, nextStage: OutreachStage) => void;
  onRunPrediction: (customerId?: string) => Promise<void>;
  isPredicting: boolean;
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
  onOpenRateModal,
  onSimulateOutreach,
  onAdvanceStage,
  onRunPrediction,
  isPredicting
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [salesRepFilter, setSalesRepFilter] = useState('all');

  const filteredItems = items.filter(item => {
    const matchesSearch = 
      item.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.productPreference.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.contactPerson.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesRep = salesRepFilter === 'all' || item.salesRep === salesRepFilter;
    return matchesSearch && matchesRep;
  });

  const uniqueReps = Array.from(new Set(items.map(i => i.salesRep)));
  const overdueItems = filteredItems.filter(i => i.daysUntilReorder < 0);

  return (
    <div className="space-y-4">
      {/* Search & Filter Bar */}
      <div className="p-3 rounded-2xl liquid-glass border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search accounts, products, contacts..."
            className="w-full pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Filter className="w-3.5 h-3.5" />
            <span>Sales Rep:</span>
          </div>
          <select
            value={salesRepFilter}
            onChange={(e) => setSalesRepFilter(e.target.value)}
            className="liquid-glass-input px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
          >
            <option value="all">All Sales Reps</option>
            {uniqueReps.map(rep => (
              <option key={rep} value={rep}>{rep}</option>
            ))}
          </select>

          <button
            onClick={() => onRunPrediction()}
            disabled={isPredicting}
            className="px-4 py-2 rounded-xl text-xs font-bold glass-btn-primary flex items-center gap-1.5"
            title="Run Claude AI Prediction across all ingested customer orders"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isPredicting ? 'animate-spin' : ''}`} />
            <span>{isPredicting ? 'Predicting Orders...' : 'Start Prediction'}</span>
          </button>
        </div>
      </div>

      {/* Overdue Alerts */}
      {overdueItems.length > 0 && (
        <div className="p-3.5 rounded-2xl border border-rose-500/35 bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-rose-500/15 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-300">
            <AlertCircle className="w-4 h-4 text-rose-400" />
            <span>Overdue Alerts</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/30">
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
                <button
                  onClick={() => onSimulateOutreach(item.id)}
                  className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 transition-all flex items-center justify-center gap-1"
                >
                  <PhoneCall className="w-3 h-3" />
                  <span>Trigger Day 0 Sequence</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Kanban Stage Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {STAGES.map(stage => {
          const stageItems = filteredItems.filter(i => i.stage === stage.key && i.daysUntilReorder >= 0);

          return (
            <div 
              key={stage.key}
              className="flex flex-col rounded-2xl liquid-glass border border-white/10 p-3 min-h-[480px] bg-white/[0.02]"
            >
              {/* Column Header */}
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10">
                <span className="text-xs font-bold text-white tracking-tight">{stage.title}</span>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${stage.bgBadge} ${stage.countColor}`}>
                  {stageItems.length}
                </span>
              </div>

              {/* Column Cards */}
              <div className="space-y-3 flex-1 overflow-y-auto">
                {stageItems.length === 0 ? (
                  <div className="h-32 flex flex-col items-center justify-center text-center p-3 text-slate-500 text-xs border border-dashed border-white/5 rounded-xl">
                    <span>No cycles in this stage</span>
                  </div>
                ) : (
                  stageItems.map(item => (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl liquid-glass-card border border-white/10 space-y-2.5 transition-all group"
                    >
                      {/* Customer Name & Probability */}
                      <div className="flex items-start justify-between gap-1">
                        <div>
                          <h4 className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors">
                            {item.customerName}
                          </h4>
                          <span className="text-[11px] text-slate-400 block">{item.contactPerson}</span>
                        </div>
                        <span 
                          title="Replenishment Probability"
                          className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        >
                          {item.reorderProbability}%
                        </span>
                      </div>

                      {/* Product Preference, Predicted Quantity & Last Order */}
                      <div className="p-2 rounded-lg bg-black/20 text-[11px] text-slate-300 border border-white/5 space-y-1">
                        <div className="text-cyan-200/90 font-medium line-clamp-1">
                          {item.productPreference}
                        </div>
                        {item.predictedOrderQuantity !== undefined && (
                          <div className="flex items-center justify-between text-[10px] pt-0.5">
                            <span className="text-emerald-300 font-bold">
                              Predicted Qty: {item.predictedOrderQuantity} {item.quantityUnit || 'units'}
                            </span>
                            {item.trend && (
                              <span className="px-1.5 py-0.2 rounded bg-white/10 text-slate-300 capitalize">
                                {item.trend}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>Last: {item.lastOrderQuantity}</span>
                          <span>${item.lastOrderValue.toLocaleString()}</span>
                        </div>
                      </div>

                      {item.aiReasoning && (
                        <p className="text-[10px] text-slate-400 leading-snug line-clamp-2 italic">
                          &ldquo;{item.aiReasoning}&rdquo;
                        </p>
                      )}

                      {/* Cadence Timing */}
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-cyan-400" />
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
                            onClick={() => onSimulateOutreach(item.id)}
                            className="w-full py-1.5 rounded-lg text-[11px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 transition-all flex items-center justify-center gap-1"
                          >
                            <PhoneCall className="w-3 h-3" />
                            <span>Trigger Day 0 Sequence</span>
                          </button>
                        )}

                        {item.stage === 'day0_outreach' && (
                          <div className="space-y-1">
                            <span className="text-[10px] text-slate-400 flex items-center gap-1">
                              <MessageSquare className="w-3 h-3 text-cyan-400" />
                              Touchpoint running
                            </span>
                            <button
                              onClick={() => onAdvanceStage(item.id, 'interest_captured')}
                              className="w-full py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition-all flex items-center justify-center gap-1"
                            >
                              <span>Simulate Interest Response</span>
                            </button>
                          </div>
                        )}

                        {item.stage === 'interest_captured' && (
                          <button
                            onClick={() => onOpenRateModal(item)}
                            className="w-full py-1.5 rounded-lg text-[11px] font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-all shadow-glass flex items-center justify-center gap-1 animate-pulse"
                          >
                            <FileText className="w-3 h-3 text-slate-950" />
                            <span>Input Rate & Issue Quote</span>
                          </button>
                        )}

                        {item.stage === 'quote_sent' && (
                          <div className="space-y-1.5">
                            <div className="text-[10px] text-purple-300 flex justify-between">
                              <span>Quote Active (${item.quoteAmount?.toLocaleString()})</span>
                              <span>{item.quoteValidityDays || 5}d left</span>
                            </div>
                            <button
                              onClick={() => onAdvanceStage(item.id, 'order_confirmed')}
                              className="w-full py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 transition-all flex items-center justify-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Mark Confirmed PO</span>
                            </button>
                          </div>
                        )}

                        {item.stage === 'order_confirmed' && (
                          <div className="text-[10px] text-emerald-400 font-medium flex items-center justify-center gap-1 py-1 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Logged to P5 Stock Ledger</span>
                          </div>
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
    </div>
  );
};
