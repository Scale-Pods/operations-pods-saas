import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { LotDrawer } from './LotDrawer';
import { Card, Empty, inputClass, Lot, qty, Status, ViewProps, wording } from './lib';

const PAGE = 50;

export const Lots: React.FC<ViewProps> = (props) => {
  const { call, notify, money, settings, keyTypes } = props;
  const words = wording(settings);
  const usesExpiry = settings.expiry_mode !== 'off';
  const trackingLabel = settings.default_key_type === 'none' ? 'Number' : keyTypes[settings.default_key_type];
  const [filters, setFilters] = useState({ search: '', status: '', sort: '', expiry: '', inStockOnly: true, includeHeld: false });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ lots: Lot[]; total: number }>({ lots: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await call('lots', { ...filters, page, pageSize: PAGE });
    setLoading(false);
    if (res.success) setData(res);
    else notify(false, res.error);
  }, [call, notify, filters, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const set = (patch: Partial<typeof filters>) => {
    setPage(1);
    setFilters((f) => ({ ...f, ...patch }));
  };
  const pages = Math.max(1, Math.ceil(data.total / PAGE));

  return (
    <Card title="Stock & lots" hint="Search by lot, item, vendor or tracking number. Held lots are hidden unless you ask for them.">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-400" />
          <input aria-label="Search stock" value={filters.search} onChange={(e) => set({ search: e.target.value })} placeholder="Number / lot / item / vendor" className={`${inputClass} pl-8`} />
        </div>
        <select aria-label="Status" value={filters.status} onChange={(e) => set({ status: e.target.value })} className={`${inputClass} !w-auto`}>
          <option value="">All statuses</option>
          <option value="available">Available</option>
          <option value="reserved">Reserved</option>
          <option value="hold">On hold</option>
          <option value="sold">Sold</option>
        </select>
        <select aria-label="Sort" value={filters.sort} onChange={(e) => set({ sort: e.target.value })} className={`${inputClass} !w-auto`}>
          <option value="">Newest first</option>
          <option value="oldest">Oldest stock first</option>
          <option value="value">Highest value</option>
          {usesExpiry && <option value="expiry">Expiring first</option>}
        </select>
        {usesExpiry && (
          <select aria-label="Expiry" value={filters.expiry} onChange={(e) => set({ expiry: e.target.value })} className={`${inputClass} !w-auto`}>
            <option value="">Any expiry</option>
            <option value="soon">Expiring soon</option>
            <option value="expired">Expired</option>
          </select>
        )}
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          <input type="checkbox" checked={filters.includeHeld} onChange={(e) => set({ includeHeld: e.target.checked })} /> Show held
        </label>
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          <input type="checkbox" checked={!filters.inStockOnly} onChange={(e) => set({ inStockOnly: !e.target.checked })} /> Show empty lots
        </label>
      </div>

      {data.lots.length === 0 ? (
        <Empty title={loading ? 'Loading…' : 'No lots found'} text={loading ? '' : 'Change the search or filters. New lots appear after a receipt is approved.'} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left whitespace-nowrap">
            <thead className="text-slate-400 uppercase tracking-wide text-[11px]">
              <tr>
                {['Lot', 'Item', trackingLabel, 'Balance', ...(usesExpiry ? ['Expiry'] : []), 'Age', 'Landed /unit', 'Break-even /unit', 'Value', 'Status'].map((h) => (
                  <th key={h} className="py-2 px-2 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.lots.map((l) => (
                <tr key={l.id} onClick={() => setOpen(l.id)} className="border-t border-[var(--line)] cursor-pointer hover:bg-[var(--raised)]">
                  <td className="py-2 px-2 font-semibold text-cyan-300">
                    <button type="button" className="hover:underline">{l.lot_no}</button>
                    {l.parent_lot_id && <span className="ml-1 text-[10px] text-slate-400">{words.child}</span>}
                  </td>
                  <td className="py-2 px-2 text-slate-200">{l.item_name}<span className="block text-slate-400">{Object.values(l.attributes || {}).filter(Boolean).join(' · ')}</span></td>
                  <td className="py-2 px-2 text-slate-300">{l.tracking_no || '—'}<span className="block text-slate-400">{l.sub_no}</span></td>
                  <td className="py-2 px-2 tabular-nums text-white">{qty(l.balance_qty, l.unit)}</td>
                  {usesExpiry && <td className={`py-2 px-2 tabular-nums ${l.expired ? 'text-rose-300 font-semibold' : 'text-slate-300'}`}>{l.expiry_date || '—'}{l.expired && ' · expired'}</td>}
                  <td className="py-2 px-2 tabular-nums text-slate-300">{l.age_days} d</td>
                  <td className="py-2 px-2 tabular-nums text-slate-300">{money(Number(l.unit_cost))}</td>
                  <td className="py-2 px-2 tabular-nums text-slate-300">{money(Number(l.break_even_per_kg))}</td>
                  <td className="py-2 px-2 tabular-nums text-slate-300">{money(Number(l.stock_value))}</td>
                  <td className="py-2 px-2"><Status value={l.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>{data.total.toLocaleString('en-IN')} lots</span>
        <span className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="btn-secondary px-2.5 py-1 rounded-lg">Previous</button>
          Page {page} of {pages}
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="btn-secondary px-2.5 py-1 rounded-lg">Next</button>
        </span>
      </div>

      {open && <LotDrawer lotId={open} {...props} onOpenLot={setOpen} onClose={() => setOpen(null)} onChanged={() => { load(); props.refresh(); }} />}
    </Card>
  );
};
