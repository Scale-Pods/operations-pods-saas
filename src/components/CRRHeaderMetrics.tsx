import React from 'react';
import { CalendarClock, AlertTriangle, Users, Wallet, Package } from 'lucide-react';
import { PlanTier, ReorderCycleItem, CustomerHistory } from '../types';
import { formatMoney, formatQty } from '../lib/format';

interface CRRHeaderMetricsProps {
  plan: PlanTier;
  reorderCycles: ReorderCycleItem[];
  customers: CustomerHistory[];
  currency?: string;
  onOpenRateModal: (item: ReorderCycleItem) => void;
}

const Card: React.FC<{ label: string; value: string; detail: string; icon: React.ElementType; tone: string }> = ({
  label,
  value,
  detail,
  icon: Icon,
  tone
}) => (
  <div className="liquid-glass-card rounded-xl p-4">
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm text-slate-400">{label}</span>
      <span className={`p-1.5 rounded-lg ${tone}`}>
        <Icon className="w-4 h-4" />
      </span>
    </div>
    <p className="mt-2 text-2xl font-semibold text-white tabular-nums break-words">{value}</p>
    <p className="helper-text mt-1">{detail}</p>
  </div>
);

export const CRRHeaderMetrics: React.FC<CRRHeaderMetricsProps> = ({
  plan,
  reorderCycles,
  customers,
  currency,
  onOpenRateModal
}) => {
  const customerLimit = plan === 'free' || plan === 'basic' ? 2000 : plan === 'growth' ? 10000 : 50000;

  const dueSoon = reorderCycles.filter(
    (r) => r.alertType !== 'dormant_winback' && r.daysUntilReorder >= 0 && r.daysUntilReorder <= 7
  );
  const overdue = reorderCycles.filter((r) => r.alertType === 'overdue').length;
  const dormant = reorderCycles.filter((r) => r.alertType === 'dormant_winback').length;

  // Dormant customers are not expected to order, so they are left out of the 30-day forecast
  const next30 = reorderCycles.filter((r) => r.alertType !== 'dormant_winback' && r.daysUntilReorder <= 30);
  const withValue = next30.filter((r) => (r.predictedValue || 0) > 0);
  const hasMoney = reorderCycles.some((r) => r.hasMoney);
  const totalValue = withValue.reduce((s, r) => s + (r.predictedValue || 0), 0);

  // Different units cannot be added together: total the most common one
  const byUnit = new Map<string, { count: number; qty: number }>();
  for (const r of next30) {
    if (!r.predictedOrderQuantity) continue;
    const unit = r.quantityUnit || 'units';
    const cur = byUnit.get(unit) || { count: 0, qty: 0 };
    byUnit.set(unit, { count: cur.count + 1, qty: cur.qty + r.predictedOrderQuantity });
  }
  const [mainUnit, mainTotal] = [...byUnit.entries()].sort((a, b) => b[1].count - a[1].count)[0] || ['units', { count: 0, qty: 0 }];

  const pendingItem = reorderCycles.find((r) => r.stage === 'interest_captured' || r.rateStatus === 'pending_salesperson');

  return (
    <div className="space-y-4">
      {pendingItem && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <p className="text-sm text-slate-200">
              <span className="font-semibold text-white">{pendingItem.customerName}</span> is interested in{' '}
              {pendingItem.productPreference} and is waiting for a rate.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenRateModal(pendingItem)}
            className="shrink-0 px-3.5 py-2 rounded-lg text-sm font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950"
          >
            Send quote
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card
          label="Due in 7 days"
          value={dueSoon.length.toLocaleString()}
          detail={`of ${reorderCycles.length.toLocaleString()} predicted customers`}
          icon={CalendarClock}
          tone="bg-indigo-500/15 text-cyan-300"
        />
        <Card
          label="Needs attention"
          value={(overdue + dormant).toLocaleString()}
          detail={`${overdue} overdue · ${dormant} gone quiet`}
          icon={AlertTriangle}
          tone="bg-amber-500/15 text-amber-300"
        />
        {hasMoney ? (
          <Card
            label="Expected value, next 30 days"
            value={formatMoney(totalValue, currency)}
            detail={`From ${withValue.length} customers with price history`}
            icon={Wallet}
            tone="bg-emerald-500/15 text-emerald-300"
          />
        ) : (
          <Card
            label="Expected volume, next 30 days"
            value={`${formatQty(mainTotal.qty)} ${mainUnit}`}
            detail={byUnit.size > 1 ? `${mainTotal.count} customers ordering in ${mainUnit}` : `From ${mainTotal.count} customers`}
            icon={Package}
            tone="bg-emerald-500/15 text-emerald-300"
          />
        )}
        <Card
          label="Customers"
          value={customers.length.toLocaleString()}
          detail={`${customerLimit.toLocaleString()} included in your plan`}
          icon={Users}
          tone="bg-purple-500/15 text-purple-300"
        />
      </div>
    </div>
  );
};
