import React from 'react';
import { Boxes, CalendarClock, Clock, IndianRupee, PackageCheck, Inbox } from 'lucide-react';
import { Card, Empty, qty, Overview } from './lib';

interface Props {
  overview: Overview;
  money: (n: number) => string;
  onGo: (tab: 'lots' | 'opening' | 'receive' | 'approvals' | 'settings') => void;
}

export const Dashboard: React.FC<Props> = ({ overview, money, onGo }) => {
  const s = overview.summary || {};
  const ageing: Array<{ label: string; lots: number; value: number }> = s.ageing || [];
  const maxValue = Math.max(1, ...ageing.map((a) => Number(a.value)));
  // Quantities in different units cannot be added together
  const units: Array<{ unit: string; qty: number; available: number; held: number; reserved: number; waste: number }> = s.units || [];
  const totals = (key: 'qty' | 'available' | 'held' | 'reserved') => units.filter((u) => Number(u[key]) > 0).map((u) => qty(u[key], u.unit)).join(' · ') || '0';
  const usesExpiry = overview.settings?.expiry_mode !== 'off';

  const tiles = [
    { label: 'Stock on hand', value: totals('qty'), note: `${s.lots_in_stock || 0} lots · ${s.skus || 0} items`, Icon: Boxes, tab: 'lots' as const },
    { label: 'Stock value (landed)', value: money(Number(s.stock_value || 0)), note: 'Purchase value plus charges', Icon: IndianRupee },
    { label: 'Carrying cost so far', value: money(Number(s.carrying_cost || 0)), note: `At ${overview.settings?.carrying_rate_pct}% a year`, Icon: Clock },
    { label: 'Available to sell', value: totals('available'), note: `Held: ${totals('held')} · Reserved: ${totals('reserved')}`, Icon: PackageCheck },
    { label: 'Waiting for approval', value: String(s.pending_entries || 0), note: 'Stock changes only after approval', Icon: Inbox, tab: 'approvals' as const },
    ...(usesExpiry
      ? [{ label: 'Expiring soon', value: `${s.expiring_lots || 0} ${s.expiring_lots === 1 ? 'lot' : 'lots'}`, note: `Within ${overview.settings?.expiry_alert_days} days · ${s.expired_lots || 0} already expired`, Icon: CalendarClock, tab: 'lots' as const }]
      : [])
  ];

  return (
    <div className="space-y-5">
      {!overview.settings?.configured && (
        <Card title="Tell us what you stock" hint="Pick your type of business so units, tracking numbers, expiry and certificates fit the way you work."
          action={<button type="button" onClick={() => onGo('settings')} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">Set up</button>}>
          <p className="helper-text">You are on the general setup: batch numbers, pieces and optional expiry.</p>
        </Card>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {tiles.map(({ label, value, note, Icon, tab }) => (
          <button
            key={label}
            type="button"
            disabled={!tab}
            onClick={() => tab && onGo(tab)}
            className="liquid-glass-card rounded-2xl p-4 text-left flex items-start justify-between gap-3 disabled:cursor-default"
          >
            <span>
              <span className="block text-xs text-slate-400">{label}</span>
              <span className="block text-xl font-black text-white tabular-nums">{value}</span>
              <span className="block helper-text">{note}</span>
            </span>
            <Icon className="w-5 h-5 text-cyan-400 shrink-0" />
          </button>
        ))}
      </div>

      <Card title="Stock ageing" hint="How long material has been sitting, by value.">
        {Number(s.lots_in_stock) > 0 ? (
          <ul className="space-y-2">
            {ageing.map((a) => (
              <li key={a.label} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-xs">
                <span className="text-slate-300">{a.label}</span>
                <span className="h-2 rounded-full bg-[var(--raised)] overflow-hidden">
                  <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(Number(a.value) / maxValue) * 100}%` }} />
                </span>
                <span className="text-right tabular-nums text-slate-300">
                  {money(Number(a.value))} · {a.lots} lots
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3">
            <Empty title="No stock yet" text="Lots come from purchases approved in P3. Receive one, then approve it in the inbox." />
            <div className="text-center">
              <button type="button" onClick={() => onGo('receive')} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">Receive a purchase</button>
              {!overview.settings?.opening_closed_at && (
                <button type="button" onClick={() => onGo('opening')} className="btn-secondary ml-2 px-4 py-2 rounded-lg text-xs font-semibold">Load stock you already have</button>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card title="Plan usage" hint="Enterprise stores 10,000 items and 100,000 lots.">
        {[['Items', s.skus || 0, 10000], ['Lots', s.lots_stored || 0, 100000]].map(([label, used, limit]) => (
          <div key={label as string} className="grid grid-cols-[60px_1fr_auto] items-center gap-3 text-xs">
            <span className="text-slate-300">{label}</span>
            <span className="h-2 rounded-full bg-[var(--raised)] overflow-hidden">
              <span className="block h-full bg-emerald-500" style={{ width: `${Math.min(100, (Number(used) / Number(limit)) * 100)}%` }} />
            </span>
            <span className="tabular-nums text-slate-300">{Number(used).toLocaleString('en-IN')} of {Number(limit).toLocaleString('en-IN')}</span>
          </div>
        ))}
      </Card>
    </div>
  );
};
