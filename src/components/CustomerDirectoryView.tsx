import React, { useState } from 'react';
import { Search, Download, Plus, Sparkles, TrendingUp, AlertTriangle, ShieldCheck, Phone, Mail, MapPin } from 'lucide-react';
import { CustomerHistory } from '../types';

interface CustomerDirectoryViewProps {
  customers: CustomerHistory[];
  onTriggerReorderForCustomer: (customerId: string) => void;
  onPredictCustomer: (customerId: string) => Promise<void>;
  isPredicting: boolean;
}

export const CustomerDirectoryView: React.FC<CustomerDirectoryViewProps> = ({
  customers,
  onTriggerReorderForCustomer,
  onPredictCustomer,
  isPredicting
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [healthFilter, setHealthFilter] = useState<'all' | 'healthy' | 'at_risk' | 'dormant'>('all');

  const filtered = customers.filter(c => {
    const matchesSearch = 
      c.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.city.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.salesRep.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.preferredProducts.some(p => p.toLowerCase().includes(searchTerm.toLowerCase()));
    
    const matchesHealth = healthFilter === 'all' || c.healthScore === healthFilter;
    return matchesSearch && matchesHealth;
  });

  return (
    <div className="space-y-4">
      {/* Control bar */}
      <div className="p-3.5 rounded-2xl liquid-glass border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by client, city, grade, sales rep..."
            className="w-full pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
          />
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <div className="flex rounded-xl liquid-glass-pill p-1 border border-white/10 text-xs">
            <button
              onClick={() => setHealthFilter('all')}
              className={`px-3 py-1 rounded-lg transition-all ${
                healthFilter === 'all' ? 'bg-cyan-500/20 text-cyan-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              All ({customers.length})
            </button>
            <button
              onClick={() => setHealthFilter('healthy')}
              className={`px-3 py-1 rounded-lg transition-all ${
                healthFilter === 'healthy' ? 'bg-emerald-500/20 text-emerald-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Healthy
            </button>
            <button
              onClick={() => setHealthFilter('at_risk')}
              className={`px-3 py-1 rounded-lg transition-all ${
                healthFilter === 'at_risk' ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              At-Risk
            </button>
          </div>

          <button
            onClick={() => {
              const headers = "Customer,City,Avg_Cycle,Orders,LTV,Last_Order,Next_Predicted,Sales_Rep\n";
              const rows = filtered.map(c => `"${c.customerName}","${c.city}",${c.averageCycleDays},${c.totalOrdersCount},${c.lifetimeValue},"${c.lastOrderDate}","${c.nextPredictedDate}","${c.salesRep}"`).join("\n");
              const blob = new Blob([headers + rows], { type: 'text/csv' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `crr-customers-${Date.now()}.csv`;
              a.click();
            }}
            className="px-3 py-2 rounded-xl text-xs font-medium liquid-glass-interactive flex items-center gap-1.5 text-slate-300"
            title="Export CSV"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>

      {/* Customer Intelligence Table */}
      <div className="liquid-glass rounded-2xl border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10 font-bold">
              <tr>
                <th className="py-3.5 px-4">Client Name & Legal Entity</th>
                <th className="py-3.5 px-4">Direct Contact</th>
                <th className="py-3.5 px-4">Replenishment Cadence</th>
                <th className="py-3.5 px-4">Next Predicted Reorder</th>
                <th className="py-3.5 px-4">LTV / Volume</th>
                <th className="py-3.5 px-4">Account Health</th>
                <th className="py-3.5 px-4 text-right">Quick Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.map(c => (
                <tr key={c.id} className="hover:bg-white/[0.03] transition-colors">
                  {/* Name */}
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-white text-xs">{c.customerName}</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-[220px]">{c.entityName}</div>
                    <div className="flex items-center gap-1 text-[10px] text-cyan-400 mt-0.5">
                      <MapPin className="w-3 h-3" />
                      <span>{c.city}</span>
                      <span className="text-slate-500">•</span>
                      <span>Owner: {c.salesRep}</span>
                    </div>
                  </td>

                  {/* Contact */}
                  <td className="py-3.5 px-4">
                    <div className="text-slate-200 font-medium">{c.phone}</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-[180px]">{c.email}</div>
                  </td>

                  {/* Cadence */}
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-1.5 font-bold text-cyan-300">
                      <span>Every {c.averageCycleDays} days</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Based on {c.totalOrdersCount} verified transactions
                    </div>
                  </td>

                  {/* Next predicted */}
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-white">{c.nextPredictedDate}</div>
                    <div className="text-[10px] text-slate-400">
                      Last dispatch: {c.lastOrderDate}
                    </div>
                  </td>

                  {/* LTV */}
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-emerald-400">${c.lifetimeValue.toLocaleString()}</div>
                    <div className="text-[10px] text-slate-400">
                      Top SKU: {c.preferredProducts[0]}
                    </div>
                  </td>

                  {/* Health */}
                  <td className="py-3.5 px-4">
                    {c.healthScore === 'healthy' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        <ShieldCheck className="w-3 h-3" /> Healthy
                      </span>
                    )}
                    {c.healthScore === 'at_risk' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        <AlertTriangle className="w-3 h-3" /> At Risk (Delayed)
                      </span>
                    )}
                  </td>

                  {/* Action */}
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => onPredictCustomer(c.id)}
                        disabled={isPredicting}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/30 hover:bg-purple-500/25 transition-all inline-flex items-center gap-1"
                        title="Run Claude AI Prediction for this customer"
                      >
                        <TrendingUp className="w-3 h-3" />
                        <span>Predict</span>
                      </button>
                      <button
                        onClick={() => onTriggerReorderForCustomer(c.id)}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 transition-all inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Start Reorder</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
