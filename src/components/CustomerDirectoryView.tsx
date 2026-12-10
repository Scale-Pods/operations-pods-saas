import React, { useState } from 'react';
import { Search, Download, Plus, Sparkles, TrendingUp, AlertTriangle, ShieldCheck, Phone, Mail, MapPin, ChevronLeft, ChevronRight } from 'lucide-react';
import { CustomerHistory } from '../types';
import { formatMoney, formatDate, downloadCsv } from '../lib/format';

interface CustomerDirectoryViewProps {
  customers: CustomerHistory[];
  currency?: string;
  onTriggerReorderForCustomer: (customerId: string) => void;
  onPredictCustomer: (customerId: string) => Promise<void>;
  isPredicting: boolean;
}

export const CustomerDirectoryView: React.FC<CustomerDirectoryViewProps> = ({
  customers,
  currency,
  onTriggerReorderForCustomer,
  onPredictCustomer,
  isPredicting
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [healthFilter, setHealthFilter] = useState<'all' | 'healthy' | 'at_risk' | 'dormant'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 20;

  const filtered = customers.filter(c => {
    const matchesSearch = 
      c.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.city.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.salesRep.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.preferredProducts.some(p => p.toLowerCase().includes(searchTerm.toLowerCase()));
    
    const matchesHealth = healthFilter === 'all' || c.healthScore === healthFilter;
    return matchesSearch && matchesHealth;
  });

  const hasAnyLtv = customers.some(c => c.lifetimeValue > 0);
  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCustomers = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  return (
    <div className="space-y-4">
      {/* Control bar */}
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
            aria-label="Search customers"
            placeholder="Search by client, city, SKU, or sales rep..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
          <div className="flex rounded-xl liquid-glass-pill p-1 border border-white/10 text-xs">
            <button
              onClick={() => {
                setHealthFilter('all');
                setCurrentPage(1);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all ${
                healthFilter === 'all' ? 'bg-cyan-500/20 text-cyan-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              All ({customers.length})
            </button>
            <button
              onClick={() => {
                setHealthFilter('healthy');
                setCurrentPage(1);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all ${
                healthFilter === 'healthy' ? 'bg-emerald-500/20 text-emerald-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Healthy
            </button>
            <button
              onClick={() => {
                setHealthFilter('at_risk');
                setCurrentPage(1);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all ${
                healthFilter === 'at_risk' ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              At-Risk
            </button>
            <button
              onClick={() => {
                setHealthFilter('dormant');
                setCurrentPage(1);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-all ${
                healthFilter === 'dormant' ? 'bg-rose-500/20 text-rose-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Dormant
            </button>
          </div>

          <button
            onClick={() =>
              downloadCsv(`crr-customers-${new Date().toISOString().slice(0, 10)}.csv`, [
                ['Customer', 'Phone', 'Email', 'Average cycle (days)', 'Orders', 'Total quantity', 'Unit', ...(hasAnyLtv ? ['Lifetime value'] : []), 'Last order', 'Next predicted', 'Sales rep'],
                ...filtered.map(c => [c.customerName, c.phone, c.email, c.averageCycleDays, c.totalOrdersCount, c.totalOrderedQuantity, c.quantityUnit, ...(hasAnyLtv ? [c.lifetimeValue] : []), c.lastOrderDate, c.nextPredictedDate, c.salesRep])
              ])
            }
            className="btn-secondary min-h-[40px] px-3.5 py-2 text-xs"
            title="Export filtered customers as CSV"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Export CSV</span>
          </button>
        </div>
      </div>

      {/* Customer Intelligence Table */}
      <div className="liquid-glass rounded-2xl border border-white/10 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6">
            <div className="empty-state space-y-2">
              <p className="text-sm font-semibold text-white">
                {customers.length === 0 ? 'No customers synced yet' : 'No matching customers found'}
              </p>
              <p className="helper-text max-w-md mx-auto">
                {customers.length === 0
                  ? 'Upload or connect your customer and order sheets in Google Sheets Hub to populate this directory.'
                  : 'Try clearing your search term or switching the health filter.'}
              </p>
            </div>
          </div>
        ) : (
        <div className="overflow-x-auto max-h-[600px]">
          <table className="w-full text-left text-xs text-slate-300 glass-table-sticky">
            <thead className="bg-[var(--surface)] text-xs uppercase tracking-wider text-slate-400 border-b border-white/10 font-bold">
              <tr>
                <th className="py-3.5 px-4">Client Name &amp; Legal Entity</th>
                <th className="py-3.5 px-4">Direct Contact</th>
                <th className="py-3.5 px-4 text-right">Replenishment Cadence</th>
                <th className="py-3.5 px-4">Next Predicted Reorder</th>
                <th className="py-3.5 px-4 text-right">{hasAnyLtv ? 'Value / Volume' : 'Total Volume'}</th>
                <th className="py-3.5 px-4">Account Health</th>
                <th className="py-3.5 px-4 text-right">Quick Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {paginatedCustomers.map(c => (
                <tr key={c.id} className="hover:bg-white/[0.04] transition-colors">
                  {/* Name */}
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-white text-xs">{c.customerName}</div>
                    <div className="text-xs text-slate-400 truncate max-w-[220px]">{c.entityName}</div>
                    <div className="flex items-center gap-1 text-xs text-slate-400 mt-0.5">
                      {c.city && (
                        <>
                          <MapPin className="w-3 h-3" />
                          <span>{c.city} •</span>
                        </>
                      )}
                      <span>Owner: {c.salesRep}</span>
                    </div>
                  </td>

                  {/* Contact */}
                  <td className="py-3.5 px-4">
                    <div className="text-slate-200 font-medium">{c.phone || (c.email ? '' : '—')}</div>
                    <div className="text-xs text-slate-400 truncate max-w-[180px]">{c.email}</div>
                  </td>

                  {/* Cadence */}
                  <td className="py-3.5 px-4 text-right">
                    <div className="font-bold text-cyan-300 tabular-nums">
                      Every {c.averageCycleDays} days
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums">
                      {c.totalOrdersCount} verified orders
                    </div>
                  </td>

                  {/* Next predicted */}
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-white">{formatDate(c.nextPredictedDate)}</div>
                    <div className="text-xs text-slate-400">
                      Last order: {formatDate(c.lastOrderDate)}
                    </div>
                  </td>

                  {/* LTV or Volume */}
                  <td className="py-3.5 px-4 text-right">
                    {c.lifetimeValue > 0 && (
                      <div className="font-bold text-emerald-400 tabular-nums">{formatMoney(c.lifetimeValue, currency)}</div>
                    )}
                    <div className="text-slate-200 tabular-nums">
                      {(c.totalOrderedQuantity ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} {c.quantityUnit || 'units'}
                    </div>
                    <div className="text-xs text-slate-400 truncate max-w-[180px] ml-auto">
                      Top SKU: {c.preferredProducts[0]}
                    </div>
                  </td>

                  {/* Health */}
                  <td className="py-3.5 px-4">
                    {c.healthScore === 'healthy' && (
                      <span className="badge bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                        <ShieldCheck className="w-3 h-3" /> Healthy
                      </span>
                    )}
                    {c.healthScore === 'at_risk' && (
                      <span className="badge bg-amber-500/15 text-amber-300 border-amber-500/30">
                        <AlertTriangle className="w-3 h-3" /> At Risk
                      </span>
                    )}
                    {c.healthScore === 'dormant' && (
                      <span className="badge bg-slate-500/20 text-slate-300 border-slate-500/30">
                        Dormant
                      </span>
                    )}
                  </td>

                  {/* Action */}
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => onPredictCustomer(c.id)}
                        disabled={isPredicting}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/30 hover:bg-purple-500/25 transition-all inline-flex items-center gap-1 disabled:opacity-50"
                        title="Recalculate this customer's prediction"
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>Predict</span>
                      </button>
                      <button
                        onClick={() => onTriggerReorderForCustomer(c.id)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition-all inline-flex items-center gap-1"
                        title="Open Reorder Pipeline for this customer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Start Reorder</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}

        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-white/10 flex items-center justify-between gap-3 bg-black/20">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="btn-secondary px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <span className="text-xs text-slate-300 font-medium tabular-nums">
              Page {safePage} of {totalPages} ({filtered.length} customers)
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              className="btn-secondary px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
