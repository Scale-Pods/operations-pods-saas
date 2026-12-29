import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
} from 'lucide-react';
import { CcCustomer, CcCustomerFilters } from '../../types/customerCare';
import { fetchCustomersPaginated } from '../../lib/customerCareApi';

interface P2CustomersViewProps {
  organisationId: string;
  refreshKey: number;
  onSelectCustomer: (customer: CcCustomer) => void;
  onOpenCreateCustomer: () => void;
}

export const P2CustomersView: React.FC<P2CustomersViewProps> = ({
  organisationId,
  refreshKey,
  onSelectCustomer,
  onOpenCreateCustomer,
}) => {
  const [filters, setFilters] = useState<CcCustomerFilters>({
    search: '',
    customerType: 'all',
    status: 'all',
    sortBy: 'created_at',
    sortDir: 'desc',
    page: 1,
    pageSize: 15,
  });

  const [customers, setCustomers] = useState<CcCustomer[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    if (!organisationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchCustomersPaginated(organisationId, filters);
      setCustomers(res.customers);
      setTotalCount(res.totalCount);
    } catch (err: any) {
      setError(err?.message || 'Failed to load customers.');
    } finally {
      setLoading(false);
    }
  }, [organisationId, filters, refreshKey]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const toggleSort = (col: CcCustomerFilters['sortBy']) => {
    setFilters((prev) => ({
      ...prev,
      sortBy: col,
      sortDir: prev.sortBy === col && prev.sortDir === 'desc' ? 'asc' : 'desc',
      page: 1,
    }));
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));

  if (!organisationId) {
    return (
      <div className="liquid-glass-card rounded-2xl p-8 border border-white/15 text-center text-slate-300">
        Select or create an organization to manage customers.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Customers</h1>
          <p className="text-sm text-slate-400 mt-1">
            {totalCount} customer{totalCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadCustomers}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={onOpenCreateCustomer}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, search: e.target.value, page: 1 }))
            }
            placeholder="Search name, company, email, phone..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
          />
        </div>

        <select
          value={filters.customerType}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, customerType: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Customer Types</option>
          <option value="business">Business</option>
          <option value="individual">Individual</option>
        </select>

        <select
          value={filters.status}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, status: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          
        </select>
      </div>

      {/* Table */}
      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
            <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
            <span>Loading customers...</span>
          </div>
        ) : error ? (
          <div className="p-6 flex items-center justify-between gap-4 text-rose-200 bg-rose-500/10">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              onClick={loadCustomers}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
            >
              Retry
            </button>
          </div>
        ) : customers.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No customers match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                  <th
                    onClick={() => toggleSort('customer_name')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Customer Name <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th
                    onClick={() => toggleSort('company_name')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Company Name <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4">Channel</th>
                  <th
                    onClick={() => toggleSort('status')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Status <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th
                    onClick={() => toggleSort('created_at')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Created Date <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {customers.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onSelectCustomer(c)}
                    className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 text-white font-medium whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span>{c.customer_name}</span>
                        {c.do_not_contact && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            Do Not Contact
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {c.company_name || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400 capitalize text-xs whitespace-nowrap">
                      {c.customer_type || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-300 text-xs whitespace-nowrap">
                      {c.email || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-300 text-xs whitespace-nowrap">
                      {c.phone || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400 capitalize text-xs whitespace-nowrap">
                      {c.preferred_channel || 'email'}
                    </td>
                    <td className="py-3 px-4 capitalize text-xs whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full border ${
                          c.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-500/20 text-slate-300 border-slate-500/30'
                        }`}
                      >
                        {c.status || 'active'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs whitespace-nowrap">
                      {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <span>
            Page {filters.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={filters.page <= 1}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              disabled={filters.page >= totalPages}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
