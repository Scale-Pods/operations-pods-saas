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
  fetchTeamMembers,
} from '../../lib/customerCareApi';
import { P2OverviewDashboard } from './P2OverviewDashboard';
import { P2TicketsView } from './P2TicketsView';
import { P2TicketDetailModal } from './P2TicketDetailModal';
import { P2CreateTicketModal, CreateTicketDraft } from './P2CreateTicketModal';
import { P2CustomersView } from './P2CustomersView';
import { P2CustomerModal } from './P2CustomerModal';
import { P2CustomerDetailModal } from './P2CustomerDetailModal';
import { P2SettingsView } from './P2SettingsView';
import { P2KnowledgeBaseView } from './P2KnowledgeBaseView';
import { P2RenewalsView } from './P2RenewalsView';
import { P2CampaignsView } from './P2CampaignsView';
import { P2TeamManagementView } from './P2TeamManagementView';
import { P2OrgOnboardingView } from './P2OrgOnboardingView';
import { P2DeveloperWorkspaceView } from './P2DeveloperWorkspaceView';
import { Bell } from 'lucide-react';
import { CcNotification, CcOrganisation } from '../../types/customerCare';
import {
  fetchMyP2Organisations,
  fetchNotifications,
  markNotificationRead,
} from '../../lib/customerCareApi';

interface P2CustomerCareShellProps {
  organizationId: string;
  activeTab: P2Tab;
  onTabSelect: (tab: P2Tab) => void;
}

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
  const [ticketDraft, setTicketDraft] = useState<CreateTicketDraft | null>(null);
  const [returnToCreateTicket, setReturnToCreateTicket] = useState<boolean>(false);

  const [selectedCustomer, setSelectedCustomer] = useState<CcCustomer | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CcCustomer | null>(null);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState<boolean>(false);
  const [customerSuccessMessage, setCustomerSuccessMessage] = useState<string | null>(null);

  const [refreshKey, setRefreshKey] = useState<number>(0);
  const [p2Org, setP2Org] = useState<CcOrganisation | null>(null);
  const [orgChecked, setOrgChecked] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<CcNotification[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
  const [orgLoadError, setOrgLoadError] = useState<string | null>(null);

  // The P2 workspace is keyed by a row in cc_organisations. The legacy tenant id
  // (organizationId prop) is NOT a valid P2 organisation id unless that row exists,
  // so it is never used as a fallback for P2 tables.
  useEffect(() => {
    setOrgChecked(false);
    setOrgLoadError(null);
    setP2Org(null);
    fetchMyP2Organisations()
      .then((orgs) => {
        const list = orgs || [];
        const match = list.find((o) => o.id === organizationId);
        setP2Org(match || null);
      })
      .catch((err: any) => {
        setOrgLoadError(err?.message || 'Failed to load your Customer Care organization.');
      })
      .finally(() => setOrgChecked(true));
  }, [organizationId]);

  const effectiveOrgId = p2Org?.id || '';

  const loadLookups = useCallback(async () => {
    if (!effectiveOrgId) return;
    const [c, st, team] = await Promise.all([
      fetchCcCustomers(effectiveOrgId).catch(() => []),
      fetchCcServiceTypes(effectiveOrgId).catch(() => []),
      fetchTeamMembers(effectiveOrgId).catch(() => []),
    ]);
    setCustomers(c);
    setServiceTypes(st);
    setMembers(
      team
        .filter((m) => m.is_active && m.role !== 'viewer')
        .map((m) => ({
          id: m.id,
          organization_id: m.organisation_id,
          user_id: m.user_id ?? null,
          email: m.email,
          full_name: m.full_name,
          role: m.role,
        }))
    );
  }, [effectiveOrgId]);

  useEffect(() => {
    loadLookups();
  }, [loadLookups, isCreateTicketOpen]);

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
    setCustomers((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev];
    });
    loadLookups();
    if (selectedCustomer && selectedCustomer.id === saved.id) {
      setSelectedCustomer(saved);
    }
    setCustomerSuccessMessage(`Customer "${saved.customer_name}" saved successfully.`);
    setTimeout(() => setCustomerSuccessMessage(null), 4000);
    if (returnToCreateTicket) {
      setTicketDraft((prev) => (prev ? { ...prev, customerId: saved.id } : prev));
      setIsCustomerModalOpen(false);
      setEditingCustomer(null);
      setReturnToCreateTicket(false);
      setIsCreateTicketOpen(true);
    }
  };

  return (
    <div className="space-y-6">
      {customerSuccessMessage && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-sm">
          {customerSuccessMessage}
        </div>
      )}
      {orgChecked && orgLoadError && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
          {orgLoadError}
        </div>
      )}

      {orgChecked && !orgLoadError && !effectiveOrgId && (
        <P2OrgOnboardingView
          existingOrg={p2Org}
          desiredOrgId={organizationId}
          onCompleted={(org) => {
            setP2Org(org);
            loadLookups();
          }}
        />
      )}

      {effectiveOrgId && activeTab === 'overview' && (
        <P2OverviewDashboard
          organizationId={effectiveOrgId}
          organisationName={p2Org?.company_name}
          onSelectTicket={setSelectedTicket}
          onNavigateToTickets={() => onTabSelect('tickets')}
          onOpenCreateTicket={() => setIsCreateTicketOpen(true)}
          onNavigateToKnowledgeBase={() => onTabSelect('knowledge_base')}
        />
      )}

      {effectiveOrgId && activeTab === 'workspace' && (
        <P2DeveloperWorkspaceView
          organisationId={effectiveOrgId}
          members={members}
          onSelectTicket={setSelectedTicket}
        />
      )}

      {effectiveOrgId && activeTab === 'team' && (
        <P2TeamManagementView organisationId={effectiveOrgId} />
      )}

      {effectiveOrgId && activeTab === 'tickets' && (
        <P2TicketsView
          organizationId={effectiveOrgId}
          serviceTypes={serviceTypes}
          members={members}
          refreshKey={refreshKey}
          onSelectTicket={setSelectedTicket}
          onOpenCreateTicket={() => setIsCreateTicketOpen(true)}
        />
      )}

      {effectiveOrgId && activeTab === 'customers' && (
        <P2CustomersView
          organisationId={effectiveOrgId}
          refreshKey={refreshKey}
          onSelectCustomer={setSelectedCustomer}
          onOpenCreateCustomer={() => {
            setEditingCustomer(null);
            setIsCustomerModalOpen(true);
          }}
        />
      )}

      {effectiveOrgId && activeTab === 'settings' && (
        <P2SettingsView
          organisationId={effectiveOrgId}
          serviceTypes={serviceTypes}
          onServiceTypesChanged={loadLookups}
        />
      )}

      {effectiveOrgId && activeTab === 'knowledge_base' && (
        <P2KnowledgeBaseView organisationId={effectiveOrgId} />
      )}

      {effectiveOrgId && activeTab === 'renewals' && (
        <P2RenewalsView organisationId={effectiveOrgId} customers={customers} />
      )}

      {effectiveOrgId && activeTab === 'campaigns' && (
        <P2CampaignsView organisationId={effectiveOrgId} />
      )}

      {effectiveOrgId && selectedTicket && (
        <P2TicketDetailModal
          organizationId={effectiveOrgId}
          ticket={selectedTicket}
          members={members}
          onClose={() => setSelectedTicket(null)}
          onTicketUpdated={handleTicketUpdated}
        />
      )}

      {effectiveOrgId && isCreateTicketOpen && (
        <P2CreateTicketModal
          organizationId={effectiveOrgId}
          customers={customers}
          serviceTypes={serviceTypes.filter((st) => st.is_active !== false)}
          members={members}
          initialDraft={ticketDraft}
          onClose={() => {
            setIsCreateTicketOpen(false);
            setTicketDraft(null);
          }}
          onCreated={(ticket) => {
            setTicketDraft(null);
            handleTicketCreated(ticket);
          }}
          onRequestAddCustomer={(draft) => {
            setTicketDraft(draft);
            setIsCreateTicketOpen(false);
            setReturnToCreateTicket(true);
            onTabSelect('customers');
            setEditingCustomer(null);
            setIsCustomerModalOpen(true);
          }}
        />
      )}

      {effectiveOrgId && selectedCustomer && (
        <P2CustomerDetailModal
          organisationId={effectiveOrgId}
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

      {effectiveOrgId && isCustomerModalOpen && (
        <P2CustomerModal
          organisationId={effectiveOrgId}
          customer={editingCustomer}
          onClose={() => {
            setIsCustomerModalOpen(false);
            setEditingCustomer(null);
            if (returnToCreateTicket) {
              setReturnToCreateTicket(false);
              setIsCreateTicketOpen(true);
            }
          }}
          onSaved={handleCustomerSaved}
        />
      )}
    </div>
  );
};
