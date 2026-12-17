import React, { useEffect, useState } from 'react';
import {
  X,
  Edit3,
  Ticket,
  FileText,
  RefreshCw,
  User,
  Building2,
} from 'lucide-react';
import {
  CcCustomer,
  CcServiceContract,
  CcTicket,
} from '../../types/customerCare';
import {
  fetchCustomerServiceContracts,
  fetchCustomerTickets,
  updateCustomer,
} from '../../lib/customerCareApi';

interface P2CustomerDetailModalProps {
  organisationId: string;
  customer: CcCustomer;
  onClose: () => void;
  onEdit: (customer: CcCustomer) => void;
  onSelectTicket: (ticket: CcTicket) => void;
}

export const P2CustomerDetailModal: React.FC<P2CustomerDetailModalProps> = ({
  organisationId,
  customer,
  onClose,
  onEdit,
  onSelectTicket,
}) => {
  const [tickets, setTickets] = useState<CcTicket[]>([]);
  const [contracts, setContracts] = useState<CcServiceContract[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetchCustomerTickets(organisationId, customer.id).catch(() => []),
      fetchCustomerServiceContracts(organisationId, customer.id).catch(() => []),
    ]).then(([t, c]) => {
      if (!active) return;
      setTickets(t);
      setContracts(c);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [organisationId, customer.id]);

  const contacts = Array.isArray(customer.contacts) ? customer.contacts : [];
  const properties = Array.isArray(customer.properties) ? customer.properties : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-3xl h-full liquid-glass border-l border-white/15 shadow-glass-lg flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 capitalize">
                {customer.status || 'active'}
              </span>
              <span className="text-xs text-slate-400 capitalize">
                {customer.customer_type || 'business'}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white mt-1">
              {customer.customer_name}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onEdit(customer)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Profile & Contact Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs text-slate-300">
              <div className="flex items-center gap-2 font-semibold uppercase text-slate-400">
                <User className="w-3.5 h-3.5 text-cyan-400" />
                Customer Profile
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Company:</span>
                <span>{customer.company_name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Email:</span>
                <span>{customer.email || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Phone:</span>
                <span>{customer.phone || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Preferred Channel:</span>
                <span className="capitalize">{customer.preferred_channel || 'email'}</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs text-slate-300">
              <div className="flex items-center gap-2 font-semibold uppercase text-slate-400">
                <Building2 className="w-3.5 h-3.5 text-cyan-400" />
                Notes
              </div>
              <p className="text-slate-200 whitespace-pre-wrap">
                {customer.notes || 'No notes recorded.'}
              </p>
            </div>
          </div>

          {/* Contacts & Properties JSONB */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
              <h3 className="text-xs font-semibold uppercase text-slate-400">
                Contacts ({contacts.length})
              </h3>
              {contacts.length === 0 ? (
                <p className="text-xs text-slate-500">No additional contacts.</p>
              ) : (
                <pre className="text-xs text-cyan-200 font-mono overflow-x-auto max-h-40">
                  {JSON.stringify(contacts, null, 2)}
                </pre>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
              <h3 className="text-xs font-semibold uppercase text-slate-400">
                Properties ({properties.length})
              </h3>
              {properties.length === 0 ? (
                <p className="text-xs text-slate-500">No properties recorded.</p>
              ) : (
                <pre className="text-xs text-cyan-200 font-mono overflow-x-auto max-h-40">
                  {JSON.stringify(properties, null, 2)}
                </pre>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-slate-400 text-sm">
              <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
              Loading related records...
            </div>
          ) : (
            <>
              {/* Related Tickets */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-400">
                  <Ticket className="w-3.5 h-3.5 text-cyan-400" />
                  Related Support Tickets ({tickets.length})
                </div>
                {tickets.length === 0 ? (
                  <p className="text-xs text-slate-500">No support tickets for this customer.</p>
                ) : (
                  <div className="space-y-2">
                    {tickets.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => onSelectTicket(t)}
                        className="p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 cursor-pointer flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-mono text-cyan-300 mr-2">
                            {t.ticket_number}
                          </span>
                          <span className="text-white font-medium">{t.subject}</span>
                        </div>
                        <span className="capitalize text-slate-400">
                          {t.status.replace('_', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Related Service Contracts */}
              {contracts.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-400">
                    <FileText className="w-3.5 h-3.5 text-cyan-400" />
                    Service Contracts ({contracts.length})
                  </div>
                  <div className="space-y-2">
                    {contracts.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-mono text-cyan-300 mr-2">
                            {c.contract_reference || 'Contract'}
                          </span>
                          <span className="text-white">
                            {c.service_description || c.contract_type || '—'}
                          </span>
                        </div>
                        <span className="capitalize text-slate-400">
                          {c.status || 'active'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
