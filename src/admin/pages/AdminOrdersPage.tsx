import React, { useEffect, useState } from 'react';
import { adminApi } from '../lib/adminApi';
import { AdminOrder } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  StatusBadge,
  formatDateTime
} from '../components/AdminUI';

export const AdminOrdersPage: React.FC = () => {
  const [orgs, setOrgs] = useState<{ id: string; organization_name: string }[]>([]);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminOrder | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getOrders();
    if (!res.ok) {
      setError(res.error);
    } else {
      setOrgs(res.organizations);
      setOrders(res.orders);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const statuses = Array.from(new Set(orders.map((o) => o.order_status || 'completed')));

  const filtered = orders.filter((o) => {
    const matchesOrg = orgFilter === 'all' || o.organisation_id === orgFilter;
    const matchesStatus = statusFilter === 'all' || (o.order_status || 'completed') === statusFilter;
    const matchesDate = !dateFilter || (o.order_date || '').startsWith(dateFilter);
    const q = search.toLowerCase();
    const matchesSearch =
      (o.order_number || '').toLowerCase().includes(q) ||
      (o._customerName || '').toLowerCase().includes(q) ||
      (o.product_name || '').toLowerCase().includes(q) ||
      (o.product_code || '').toLowerCase().includes(q) ||
      (o._orgName || '').toLowerCase().includes(q);
    return matchesOrg && matchesStatus && matchesDate && matchesSearch;
  });

  const cols: ColumnDef<AdminOrder>[] = [
    {
      key: 'order',
      header: 'Order # / Date',
      render: (o) => (
        <div>
          <p className="font-mono font-bold text-white">{o.order_number || '—'}</p>
          <p className="text-[11px] text-cyan-300 font-mono">{o.order_date || 'No date'}</p>
        </div>
      )
    },
    {
      key: 'org',
      header: 'Organization & Source',
      render: (o) => (
        <div>
          <p className="font-semibold text-cyan-300">{o._orgName}</p>
          <code className="text-[10px] text-slate-400">{o._sourceTable}</code>
        </div>
      )
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (o) => <span className="font-semibold text-white">{o._customerName}</span>
    },
    {
      key: 'product',
      header: 'Product',
      render: (o) => (
        <div>
          <p className="text-slate-200 max-w-[220px] truncate">{o.product_name || '—'}</p>
          {o.product_code && <p className="text-[10px] font-mono text-slate-400">{o.product_code}</p>}
        </div>
      )
    },
    {
      key: 'qty',
      header: 'Qty & Rate',
      align: 'right',
      render: (o) => (
        <div>
          <p className="font-bold text-emerald-300">
            {o.quantity ?? 0} {o.quantity_unit || ''}
          </p>
          <p className="text-[10px] text-slate-400">
            @ {o.unit_price ?? 0} {o.currency || 'USD'}
          </p>
        </div>
      )
    },
    {
      key: 'total',
      header: 'Total Amount',
      align: 'right',
      render: (o) => (
        <span className="font-bold text-white">
          {(o.total_amount ?? 0).toLocaleString()} {o.currency || 'USD'}
        </span>
      )
    },
    {
      key: 'status',
      header: 'Status',
      render: (o) => <StatusBadge value={o.order_status || 'completed'} />
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Orders"
        subtitle="Cross-organization order ledger aggregated from per-org dynamic tables (org_*_orders) and crr_orders"
        badge={`${filtered.length} OF ${orders.length} ORDERS`}
      />

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by order #, customer, product, SKU, or organization..."
        orgFilter={orgFilter}
        onOrgFilterChange={setOrgFilter}
        organizations={orgs}
        extraFilters={[
          {
            label: 'Status',
            value: statusFilter,
            onChange: setStatusFilter,
            options: [
              { label: 'All Statuses', value: 'all' },
              ...statuses.map((s) => ({ label: s, value: s }))
            ]
          }
        ]}
        rightContent={
          <input
            type="date"
            aria-label="Filter by order date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="liquid-glass-input px-3 py-1.5 rounded-xl text-xs"
          />
        }
        onRefresh={load}
        isLoading={loading}
      />

      <AdminDataTable
        columns={cols}
        rows={filtered}
        rowKey={(o) => `${o._sourceTable}:${o.id}`}
        isLoading={loading}
        error={error}
        emptyTitle="No orders found"
        onRowClick={setSelected}
      />

      <AdminDetailDrawer
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Order ${selected?.order_number || selected?.id || ''}`}
        subtitle={`${selected?._orgName || ''} • Source: ${selected?._sourceTable || ''}`}
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Customer</span>
                <p className="font-bold text-white">{selected._customerName}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Order Date</span>
                <p className="font-mono text-cyan-300">{selected.order_date || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Product</span>
                <p className="text-slate-200">{selected.product_name || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Product Code / Line</span>
                <p className="text-slate-200">
                  {selected.product_code || '—'} (Line {selected.order_line_number ?? 1})
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Quantity</span>
                <p className="font-bold text-emerald-300">
                  {selected.quantity ?? 0} {selected.quantity_unit || ''}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Unit Price / Total</span>
                <p className="font-bold text-white">
                  {selected.unit_price ?? 0} / {(selected.total_amount ?? 0).toLocaleString()} {selected.currency || 'USD'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Source Record ID</span>
                <p className="font-mono text-[10px] text-slate-400 break-all">{selected.source_record_id || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Created</span>
                <p className="text-slate-200">{formatDateTime(selected.created_at)}</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase text-slate-400">Source Data Payload</span>
              <pre className="p-3 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-cyan-200 overflow-x-auto">
                {JSON.stringify(selected.source_data || {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
