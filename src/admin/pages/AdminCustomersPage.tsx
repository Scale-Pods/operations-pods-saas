import React, { useEffect, useState } from 'react';
import { Users, Contact, Phone, Mail } from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { AdminContact, AdminCustomer } from '../types';
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminDataTable,
  AdminDetailDrawer,
  ColumnDef,
  StatusBadge,
  formatDateTime
} from '../components/AdminUI';

export const AdminCustomersPage: React.FC = () => {
  const [tab, setTab] = useState<'customers' | 'contacts'>('customers');
  const [orgs, setOrgs] = useState<{ id: string; organization_name: string }[]>([]);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [contacts, setContacts] = useState<AdminContact[]>([]);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomer | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await adminApi.getCustomers();
    if (!res.ok) {
      setError(res.error);
    } else {
      setOrgs(res.organizations);
      setCustomers(res.customers);
      setContacts(res.contacts);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const statuses = Array.from(new Set(customers.map((c) => c.status || 'active')));

  const filteredCustomers = customers.filter((c) => {
    const matchesOrg = orgFilter === 'all' || c.organisation_id === orgFilter;
    const matchesStatus = statusFilter === 'all' || (c.status || 'active') === statusFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      c.party_name.toLowerCase().includes(q) ||
      (c.company_name || '').toLowerCase().includes(q) ||
      (c.salesperson_name || '').toLowerCase().includes(q) ||
      (c._orgName || '').toLowerCase().includes(q);
    return matchesOrg && matchesStatus && matchesSearch;
  });

  const filteredContacts = contacts.filter((ct) => {
    const matchesOrg = orgFilter === 'all' || ct.organisation_id === orgFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      (ct.contact_person || '').toLowerCase().includes(q) ||
      (ct.phone || '').toLowerCase().includes(q) ||
      (ct.email || '').toLowerCase().includes(q) ||
      (ct._customerName || '').toLowerCase().includes(q) ||
      (ct._orgName || '').toLowerCase().includes(q);
    return matchesOrg && matchesSearch;
  });

  const customerCols: ColumnDef<AdminCustomer>[] = [
    {
      key: 'party',
      header: 'Customer / Party',
      render: (c) => (
        <div>
          <p className="font-bold text-white">{c.party_name}</p>
          <p className="text-[11px] text-slate-400">
            {c.company_name || '—'} {c.customer_reference ? `• Ref: ${c.customer_reference}` : ''}
          </p>
        </div>
      )
    },
    {
      key: 'org',
      header: 'Organization',
      render: (c) => <span className="text-cyan-300 font-semibold">{c._orgName}</span>
    },
    {
      key: 'salesperson',
      header: 'Salesperson / Broker',
      render: (c) => (
        <div className="text-[11px]">
          <p className="text-slate-200">{c.salesperson_name || 'Unassigned'}</p>
          {c.broker_name && <p className="text-slate-400">Broker: {c.broker_name}</p>}
        </div>
      )
    },
    {
      key: 'contacts',
      header: 'Contacts',
      render: (c) => {
        const list = c.contacts || [];
        const primary = list.find((x) => x.is_primary) || list[0];
        return primary ? (
          <div className="text-[11px]">
            <p className="text-slate-200">{primary.contact_person || 'Primary'}</p>
            <p className="text-slate-400">{primary.phone || primary.email || '—'}</p>
          </div>
        ) : (
          <span className="text-slate-500">0 contacts</span>
        );
      }
    },
    {
      key: 'status',
      header: 'Status',
      render: (c) => <StatusBadge value={c.status || 'active'} />
    }
  ];

  const contactCols: ColumnDef<AdminContact>[] = [
    {
      key: 'person',
      header: 'Contact Person',
      render: (ct) => (
        <div>
          <p className="font-bold text-white flex items-center gap-1.5">
            <span>{ct.contact_person || 'Unnamed Contact'}</span>
            {ct.is_primary && <StatusBadge value="Primary" tone="cyan" />}
          </p>
          <p className="text-[11px] text-slate-400">{ct.designation || '—'}</p>
        </div>
      )
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (ct) => <span className="font-semibold text-slate-200">{ct._customerName}</span>
    },
    {
      key: 'org',
      header: 'Organization',
      render: (ct) => <span className="text-cyan-300 font-semibold">{ct._orgName}</span>
    },
    {
      key: 'reach',
      header: 'Phone / Email',
      render: (ct) => (
        <div className="text-[11px] space-y-0.5">
          {ct.phone && (
            <p className="flex items-center gap-1 text-slate-200">
              <Phone className="w-3 h-3 text-emerald-400" /> {ct.phone}
            </p>
          )}
          {ct.email && (
            <p className="flex items-center gap-1 text-slate-400">
              <Mail className="w-3 h-3 text-cyan-400" /> {ct.email}
            </p>
          )}
        </div>
      )
    },
    {
      key: 'channel',
      header: 'Preferred Channel',
      render: (ct) => <StatusBadge value={ct.preferred_channel || 'unspecified'} />
    }
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Customers & Contacts"
        subtitle="Cross-organization directory from crr_customers and crr_contacts"
        badge={`${customers.length} CUSTOMERS • ${contacts.length} CONTACTS`}
        actions={
          <div className="flex rounded-xl liquid-glass-pill p-1 border border-white/10 text-xs">
            <button
              onClick={() => setTab('customers')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                tab === 'customers' ? 'bg-cyan-500/20 text-cyan-300 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Customers ({customers.length})</span>
            </button>
            <button
              onClick={() => setTab('contacts')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                tab === 'contacts' ? 'bg-purple-500/20 text-purple-300 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Contact className="w-3.5 h-3.5" />
              <span>Contacts ({contacts.length})</span>
            </button>
          </div>
        }
      />

      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={
          tab === 'customers'
            ? 'Search by party name, company, salesperson, or org...'
            : 'Search by contact person, phone, email, customer, or org...'
        }
        orgFilter={orgFilter}
        onOrgFilterChange={setOrgFilter}
        organizations={orgs}
        extraFilters={
          tab === 'customers'
            ? [
                {
                  label: 'Status',
                  value: statusFilter,
                  onChange: setStatusFilter,
                  options: [
                    { label: 'All Statuses', value: 'all' },
                    ...statuses.map((s) => ({ label: s, value: s }))
                  ]
                }
              ]
            : undefined
        }
        onRefresh={load}
        isLoading={loading}
      />

      {tab === 'customers' ? (
        <AdminDataTable
          columns={customerCols}
          rows={filteredCustomers}
          rowKey={(c) => c.id}
          isLoading={loading}
          error={error}
          emptyTitle="No customers found"
          onRowClick={setSelectedCustomer}
        />
      ) : (
        <AdminDataTable
          columns={contactCols}
          rows={filteredContacts}
          rowKey={(ct) => ct.id}
          isLoading={loading}
          error={error}
          emptyTitle="No contacts found"
        />
      )}

      <AdminDetailDrawer
        isOpen={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={selectedCustomer?.party_name || 'Customer Details'}
        subtitle={`${selectedCustomer?._orgName || ''} • ID: ${selectedCustomer?.id || ''}`}
      >
        {selectedCustomer && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Company Name</span>
                <p className="font-semibold text-white">{selectedCustomer.company_name || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Customer Type</span>
                <p className="text-slate-200">{selectedCustomer.customer_type || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Salesperson</span>
                <p className="text-slate-200">{selectedCustomer.salesperson_name || 'Unassigned'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Broker</span>
                <p className="text-slate-200">{selectedCustomer.broker_name || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Status</span>
                <div className="mt-1"><StatusBadge value={selectedCustomer.status || 'active'} /></div>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Created</span>
                <p className="text-slate-200">{formatDateTime(selectedCustomer.created_at)}</p>
              </div>
            </div>

            {selectedCustomer.notes && (
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                <span className="text-[10px] uppercase text-slate-400 block mb-1">Notes</span>
                <p className="text-slate-200">{selectedCustomer.notes}</p>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="font-bold text-white">Associated Contacts ({selectedCustomer.contacts?.length || 0})</h3>
              {(selectedCustomer.contacts || []).length === 0 ? (
                <p className="text-slate-500">No contacts linked to this customer.</p>
              ) : (
                selectedCustomer.contacts?.map((ct) => (
                  <div key={ct.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{ct.contact_person || 'Unnamed'}</span>
                      <div className="flex items-center gap-1.5">
                        {ct.is_primary && <StatusBadge value="Primary" tone="cyan" />}
                        <StatusBadge value={ct.preferred_channel || 'none'} />
                      </div>
                    </div>
                    <p className="text-slate-300">
                      {ct.phone || 'No phone'} • {ct.email || 'No email'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </AdminDetailDrawer>
    </div>
  );
};
