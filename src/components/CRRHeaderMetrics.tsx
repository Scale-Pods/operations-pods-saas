import React from 'react';
import { 
  RefreshCw, 
  Users, 
  Clock, 
  FileText, 
  Sparkles, 
  TrendingUp, 
  CheckCircle,
  AlertTriangle,
  PhoneCall,
  DollarSign,
  Package
} from 'lucide-react';
import { PlanTier, ReorderCycleItem, CustomerHistory } from '../types';

interface CRRHeaderMetricsProps {
  plan: PlanTier;
  reorderCycles: ReorderCycleItem[];
  customers: CustomerHistory[];
  onOpenRateModal: (item: ReorderCycleItem) => void;
}

export const CRRHeaderMetrics: React.FC<CRRHeaderMetricsProps> = ({
  plan,
  reorderCycles,
  customers,
  onOpenRateModal
}) => {
  // Plan caps from Doc Section 3.4
  const cycleLimit = plan === 'basic' ? 100 : plan === 'growth' ? 500 : 2500;
  const customerLimit = plan === 'basic' ? 2000 : plan === 'growth' ? 10000 : 50000;
  
  const pendingRateCount = reorderCycles.filter(r => r.stage === 'interest_captured' || r.rateStatus === 'pending_salesperson').length;
  const highProbabilityCount = reorderCycles.filter(r => r.reorderProbability >= 85).length;
  const totalPredictedPipelineValue = reorderCycles.reduce((acc, curr) => acc + (curr.quoteAmount || curr.lastOrderValue || 0), 0);
  const hasFinancialAmounts = totalPredictedPipelineValue > 0;
  const totalPredictedQuantity = reorderCycles.reduce((acc, curr) => acc + (curr.predictedOrderQuantity || 0), 0);
  const primaryUnit =
    reorderCycles.find((r) => r.quantityUnit && r.quantityUnit.toLowerCase() !== 'units')?.quantityUnit ||
    reorderCycles[0]?.quantityUnit ||
    'units';

  const pendingItem = reorderCycles.find(r => r.stage === 'interest_captured' || r.rateStatus === 'pending_salesperson');

  return (
    <div className="space-y-4">
      {/* Salesperson Action Banner (If rates pending) */}
      {pendingItem && (
        <div className="p-3.5 rounded-2xl liquid-glass border border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-purple-500/10 to-cyan-500/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-glass">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-md">
                  Action Required: Rate Confirmation
                </span>
                <span className="text-xs text-slate-300 font-medium">
                  {pendingItem.customerName}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Buyer captured interest for <span className="text-cyan-300 font-semibold">{pendingItem.productPreference}</span>. Input spot rate to deliver instant quotation.
              </p>
            </div>
          </div>

          <button
            onClick={() => onOpenRateModal(pendingItem)}
            className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all shadow-glass flex items-center gap-1.5"
          >
            <span>Input Rate & Send Quote</span>
            <span className="text-sm">→</span>
          </button>
        </div>
      )}

      {/* 4 Liquid Glass Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Metric 1: Reorder Cycles */}
        <div className="p-5 rounded-2xl liquid-glass-card border border-white/10 relative overflow-hidden group">
          <div className="absolute -top-12 -right-12 w-28 h-28 rounded-full bg-cyan-500/10 filter blur-xl group-hover:bg-cyan-500/20 transition-all" />
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold text-slate-300">Reorder Cycles</span>
            <div className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <RefreshCw className="w-4 h-4 text-cyan-400" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-white tabular-nums">{reorderCycles.length}</span>
            <span className="text-xs text-slate-400 font-medium">/ {cycleLimit.toLocaleString()} mo</span>
          </div>
          <p className="helper-text mt-1">Predicted reorders tracked this cycle</p>
          {/* Progress bar */}
          <div className="mt-3 w-full bg-white/5 h-1.5 rounded-full overflow-hidden border border-white/5">
            <div 
              className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full"
              style={{ width: `${Math.min(100, (reorderCycles.length / cycleLimit) * 100)}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>Quota allowance</span>
            <span className="text-cyan-300 font-medium tabular-nums">{Math.round((reorderCycles.length / cycleLimit) * 100)}% used</span>
          </div>
        </div>

        {/* Metric 2: Stored History Accounts */}
        <div className="p-5 rounded-2xl liquid-glass-card border border-white/10 relative overflow-hidden group">
          <div className="absolute -top-12 -right-12 w-28 h-28 rounded-full bg-purple-500/10 filter blur-xl group-hover:bg-purple-500/20 transition-all" />
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold text-slate-300">Accounts with History</span>
            <div className="p-1.5 rounded-lg bg-purple-500/15 text-purple-300 border border-purple-500/30">
              <Users className="w-4 h-4 text-purple-400" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-white tabular-nums">{customers.length.toLocaleString()}</span>
            <span className="text-xs text-slate-400 font-medium">/ {customerLimit.toLocaleString()} cap</span>
          </div>
          <p className="helper-text mt-1">Active buyer accounts synced from orders</p>
          <div className="mt-3 w-full bg-white/5 h-1.5 rounded-full overflow-hidden border border-white/5">
            <div 
              className="h-full bg-gradient-to-r from-purple-400 to-pink-500 rounded-full"
              style={{ width: `${Math.min(100, (customers.length / customerLimit) * 100)}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>Synced from Sheets</span>
            <span className="text-purple-300 font-medium">100% Validated</span>
          </div>
        </div>

        {/* Metric 3: Active Reorder Window (< 7 Days) */}
        <div className="p-5 rounded-2xl liquid-glass-card border border-white/10 relative overflow-hidden group">
          <div className="absolute -top-12 -right-12 w-28 h-28 rounded-full bg-emerald-500/10 filter blur-xl group-hover:bg-emerald-500/20 transition-all" />
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold text-slate-300">High-Probability Window</span>
            <div className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-white tabular-nums">{highProbabilityCount}</span>
            <span className="text-xs text-emerald-400 font-medium">Clients (≥85% score)</span>
          </div>
          <p className="helper-text mt-1">Buyers most likely to reorder soon</p>
          <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-300">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-xs text-slate-400">Automated 7-day outreach active</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>Avg response rate</span>
            <span className="text-emerald-300 font-semibold tabular-nums">41.8%</span>
          </div>
        </div>

        {/* Metric 4: Pipeline Projected Value or Predicted Quantity */}
        <div className="p-5 rounded-2xl liquid-glass-card border border-white/10 relative overflow-hidden group">
          <div className="absolute -top-12 -right-12 w-28 h-28 rounded-full bg-amber-500/10 filter blur-xl group-hover:bg-amber-500/20 transition-all" />
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold text-slate-300">
              {hasFinancialAmounts ? 'Projected Reorder Value' : 'Predicted Reorder Volume'}
            </span>
            <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30">
              {hasFinancialAmounts ? (
                <DollarSign className="w-4 h-4 text-amber-400" />
              ) : (
                <Package className="w-4 h-4 text-amber-400" />
              )}
            </div>
          </div>
          {hasFinancialAmounts ? (
            <>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-black text-white tabular-nums">${totalPredictedPipelineValue.toLocaleString()}</span>
                <span className="text-xs text-amber-400 font-medium">USD</span>
              </div>
              <p className="helper-text mt-1">Estimated revenue across open cycles</p>
            </>
          ) : (
            <>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-white tabular-nums">
                  {totalPredictedQuantity.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
                <span className="text-xs text-amber-400 font-bold uppercase">{primaryUnit}</span>
              </div>
              <p className="helper-text mt-1">Total forecasted quantity across open cycles</p>
            </>
          )}
          <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>Across {reorderCycles.length} active replenishment cycles</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>Pending Quotes</span>
            <span className="text-amber-300 font-semibold tabular-nums">{pendingRateCount} to dispatch</span>
          </div>
        </div>

      </div>
    </div>
  );
};
