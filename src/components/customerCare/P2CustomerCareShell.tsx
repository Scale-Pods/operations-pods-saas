import React, { useEffect, useState, useCallback } from 'react';
import {
  CcCustomer,
  CcOrgMember,
  CcServiceType,
  CcTicket,
  P2Tab,
} from '../../types/customerCare';
import {
  fetchCcCustomers,
  fetchCcServiceTypes,
  fetchOrganizationMembers,
} from '../../lib/customerCareApi';
import { P2OverviewDashboard } from './P2OverviewDashboard';
import { P2TicketsView } from './P2TicketsView';
import { P2TicketDetailModal } from './P2TicketDetailModal';
import { P2CreateTicketModal } from './P2CreateTicketModal';
import { P2CustomersView } from './P2CustomersView';
import { P2CustomerModal } from './P2CustomerModal';
import { P2CustomerDetailModal } from './P2CustomerDetailModal';
import { P2SettingsView } from './P2SettingsView';
import { P2KnowledgeBaseView } from './P2KnowledgeBaseView';
import { P2RenewalsView } from './P2RenewalsView';
import { P2CampaignsView } from './P2CampaignsView';

interface P2CustomerCareShellProps {
  organizationId: string;
  activeTab: P2Tab;
  onTabSelect: (tab: P2Tab) => void;
}

const PLACEHOLDER_LABELS: Record<
  Exclude<P2Tab, 'overview' | 'tickets' | 'customers' | 'settings' | 'knowledge_base' | 'renewals'>,
  { title: string; desc: string }
> = {
  campaigns: {
    title: 'Campaigns',
    desc: 'Customer re-engagement campaigns will be implemented in Phase 4.',
  },
};

export const P2CustomerCareShell: React.FC<P2CustomerCareShellProps> = ({
  organizationId,
  activeTab,
  onTabSelect,
}) => {
  const [customers, setCustomers] = useState<CcCustomer[]>([]);
  const [serviceTypes, setServiceTypes] = useState<CcServiceType[]>([]);
  const [members, setMembers] = useState<CcOrgMember[]>([]);

  const [selectedTicket, setSelectedTicket] = useState<CcTicket | null>(null);
  const [isCreateTicketOpen, setIsCreateTicketOpen] = useState<boolean>(false);

  const [selectedCustomer, setSelectedCustomer] = useState<CcCustomer | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CcCustomer | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState<boolean>(false);

  const [refreshKey, setRefreshKey] = useState<number>(0);

  const loadLookups = useCallback(async () => {
    if (!organizationId) return;
    const [c, st, m] = await Promise.all([
      fetchCcCustomers(organizationId).catch(() => []),
      fetchCcServiceTypes(organizationId).catch(() => []),
      fetchOrganizationMembers(organizationId).catch(() => []),
    ]);
    setCustomers(c);
    setServiceTypes(st);
    setMembers(m);
  }, [organizationId]);

  useEffect(() => {
    loadLookups();
  }, [loadLookups]);

  const handleTicketCreated = (ticket: CcTicket) => {
    setRefreshKey((k) => k + 1);
    setSelectedTicket(ticket);
  };

  const handleTicketUpdated = (updated: CcTicket) => {
    setSelectedTicket(updated);
    setRefreshKey((k) => k + 1);
  };

  const handleCustomerSaved = (saved: CcCustomer) => {
    setRefreshKey((k) => k + 1);
    loadLookups();
    if (selectedCustomer && selectedCustomer.id === saved.id) {
      setSelectedCustomer(saved);
    }
  };

  return (
    <div className="space-y-6">
      {activeTab === 'overview' && (
        <P2OverviewDashboard
          organizationId={organizationId}
          onSelectTicket={setSelectedTicket}
          onNavigateToTickets={() => onTabSelect('tickets')}
          onOpenCreateTicket={() => setIsCreateTicketOpen(true)}
        />
      )}

      {activeTab === 'tickets' && (
        <P2TicketsView
          organizationId={organizationId}
          serviceTypes={serviceTypes}
          members={members}
          refreshKey={refreshKey}
          onSelectTicket={setSelectedTicket}
          onOpenCreateTicket={() => setIsCreateTicketOpen(true)}
        />
      )}

      {activeTab === 'customers' && (
        <P2CustomersView
          organisationId={organizationId}
          refreshKey={refreshKey}
          onSelectCustomer={setSelectedCustomer}
          onOpenCreateCustomer={() => {
            setEditingCustomer(null);
            setIsCustomerModalOpen(true);
          }}
        />
      )}

      {activeTab === 'settings' && (
        <P2SettingsView
          organisationId={organizationId}
          serviceTypes={serviceTypes}
          onServiceTypesChanged={loadLookups}
        />
      )}

      {activeTab === 'knowledge_base' && (
        <P2KnowledgeBaseView organisationId={organizationId} />
      )}

      {activeTab === 'renewals' && (
        <P2RenewalsView organisationId={organizationId} customers={customers} />
      )}

      {activeTab === 'campaigns' && (
        <P2CampaignsView organisationId={organizationId} />
      )}

      {selectedTicket && (
        <P2TicketDetailModal
          organizationId={organizationId}
          ticket={selectedTicket}
          members={members}
          onClose={() => setSelectedTicket(null)}
          onTicketUpdated={handleTicketUpdated}
        />
      )}

      {isCreateTicketOpen && (
        <P2CreateTicketModal
          organizationId={organizationId}
          customers={customers}
          serviceTypes={serviceTypes.filter((st) => st.is_active !== false)}
          members={members}
          onClose={() => setIsCreateTicketOpen(false)}
          onCreated={handleTicketCreated}
        />
      )}

      {selectedCustomer && (
        <P2CustomerDetailModal
          organisationId={organizationId}
          customer={selectedCustomer}
          onClose={() => setSelectedCustomer(null)}
          onEdit={(c) => {
            setEditingCustomer(c);
            setIsCustomerModalOpen(true);
          }}
          onSelectTicket={(t) => {
            setSelectedCustomer(null);
            setSelectedTicket(t);
          }}
        />
      )}

      {isCustomerModalOpen && (
        <P2CustomerModal
          organisationId={organizationId}
          customer={editingCustomer}
          onClose={() => {
            setIsCustomerModalOpen(false);
            setEditingCustomer(null);
          }}
          onSaved={handleCustomerSaved}
        />
      )}
    </div>
  );
};
