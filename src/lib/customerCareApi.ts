import {
  CcCampaign,
  CcCampaignFilters,
  CcChannelAccount,
  CcContractFilters,
  CcCustomer,
  CcCustomerFilters,
  CcDashboardStats,
  CcKbArticle,
  CcKbFilters,
  CcOrgMember,
  CcReminderFilters,
  CcRenewalReminder,
  CcServiceContract,
  CcServiceType,
  CcTicket,
  CcTicketEvent,
  CcTicketFilters,
  CcTicketMessage,
  CreateReminderInput,
  CreateTicketInput,
  KbArticleStatus,
  SaveCampaignInput,
  SaveChannelAccountInput,
  SaveContractInput,
  SaveCustomerInput,
  SaveKbArticleInput,
  SaveServiceTypeInput,
  SegmentCriteria,
  TicketPriority,
  TicketSourceChannel,
  TicketStatus,
} from '../types/customerCare';

const CC_API_TIMEOUT_MS = 15000;

async function postCcApi<T>(action: string, payload: Record<string, any>): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CC_API_TIMEOUT_MS);

  try {
    const res = await fetch('/api/cc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
      signal: controller.signal,
    });

    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Server returned an invalid response (${res.status}).`);
    }

    if (!res.ok || !json?.success) {
      throw new Error(json?.error || `Request failed (${res.status}).`);
    }

    return json.data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`Request timed out after ${CC_API_TIMEOUT_MS / 1000}s (${action}).`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

// ==========================================
// PHASE 1: DASHBOARD, TICKETS, MESSAGES & EVENTS
// ==========================================

export function fetchCcDashboardStats(organisationId: string): Promise<CcDashboardStats> {
  return postCcApi<CcDashboardStats>('dashboardStats', { organisationId });
}

export function fetchRecentTickets(organisationId: string, limit = 5): Promise<CcTicket[]> {
  return postCcApi<CcTicket[]>('recentTickets', { organisationId, limit });
}

export function fetchRecentTicketEvents(organisationId: string, limit = 8): Promise<CcTicketEvent[]> {
  return postCcApi<CcTicketEvent[]>('recentTicketEvents', { organisationId, limit });
}

export function fetchTickets(
  organisationId: string,
  filters: CcTicketFilters
): Promise<{ tickets: CcTicket[]; totalCount: number }> {
  return postCcApi<{ tickets: CcTicket[]; totalCount: number }>('listTickets', {
    organisationId,
    filters,
  });
}

export function fetchCcCustomers(organisationId: string): Promise<CcCustomer[]> {
  return postCcApi<CcCustomer[]>('listCustomers', { organisationId });
}

export function fetchCcServiceTypes(organisationId: string): Promise<CcServiceType[]> {
  return postCcApi<CcServiceType[]>('listServiceTypes', { organisationId });
}

export function fetchOrganizationMembers(organisationId: string): Promise<CcOrgMember[]> {
  return postCcApi<CcOrgMember[]>('listOrgMembers', { organisationId });
}

export function fetchTicketMessages(
  organisationId: string,
  ticketId: string
): Promise<CcTicketMessage[]> {
  return postCcApi<CcTicketMessage[]>('ticketMessages', { organisationId, ticketId });
}

export function fetchTicketEvents(
  organisationId: string,
  ticketId: string
): Promise<CcTicketEvent[]> {
  return postCcApi<CcTicketEvent[]>('ticketEvents', { organisationId, ticketId });
}

export function updateTicketStatus(
  organisationId: string,
  ticketId: string,
  oldStatus: TicketStatus,
  newStatus: TicketStatus
): Promise<CcTicket> {
  return postCcApi<CcTicket>('updateTicketStatus', {
    organisationId,
    ticketId,
    oldStatus,
    newStatus,
  });
}

export function updateTicketPriority(
  organisationId: string,
  ticketId: string,
  oldPriority: TicketPriority,
  newPriority: TicketPriority
): Promise<CcTicket> {
  return postCcApi<CcTicket>('updateTicketPriority', {
    organisationId,
    ticketId,
    oldPriority,
    newPriority,
  });
}

export function assignTicket(
  organisationId: string,
  ticketId: string,
  oldAssignee: string | null,
  newAssignee: string | null
): Promise<CcTicket> {
  return postCcApi<CcTicket>('assignTicket', {
    organisationId,
    ticketId,
    oldAssignee,
    newAssignee,
  });
}

export function addInternalNote(
  organisationId: string,
  ticketId: string,
  messageBody: string,
  channel: TicketSourceChannel = 'email'
): Promise<CcTicketMessage> {
  return postCcApi<CcTicketMessage>('addInternalNote', {
    organisationId,
    ticketId,
    messageBody,
    channel,
  });
}

const VALID_URGENCIES = new Set(['low', 'medium', 'high', 'urgent']);

export function createTicket(input: CreateTicketInput): Promise<CcTicket> {
  if (input.urgency !== null && !VALID_URGENCIES.has(input.urgency)) {
    return Promise.reject(
      new Error('Invalid urgency value. Allowed values: low, medium, high, urgent.')
    );
  }
  return postCcApi<CcTicket>('createTicket', {
    organisationId: input.organisationId,
    input,
  });
}

// ==========================================
// PHASE 2: CUSTOMER & SERVICE TYPE MANAGEMENT
// ==========================================

export function fetchCustomersPaginated(
  organisationId: string,
  filters: CcCustomerFilters
): Promise<{ customers: CcCustomer[]; totalCount: number }> {
  return postCcApi<{ customers: CcCustomer[]; totalCount: number }>('listCustomersPaginated', {
    organisationId,
    filters,
  });
}

export function createCustomer(input: SaveCustomerInput): Promise<CcCustomer> {
  return postCcApi<CcCustomer>('createCustomer', {
    organisationId: input.organisationId,
    input,
  });
}

export function updateCustomer(
  organisationId: string,
  customerId: string,
  input: SaveCustomerInput
): Promise<CcCustomer> {
  return postCcApi<CcCustomer>('updateCustomer', {
    organisationId,
    customerId,
    input,
  });
}

export function fetchCustomerTickets(
  organisationId: string,
  customerId: string
): Promise<CcTicket[]> {
  return postCcApi<CcTicket[]>('customerTickets', { organisationId, customerId });
}

export function fetchCustomerServiceContracts(
  organisationId: string,
  customerId: string
): Promise<CcServiceContract[]> {
  return postCcApi<CcServiceContract[]>('customerContracts', { organisationId, customerId });
}

export function createServiceType(input: SaveServiceTypeInput): Promise<CcServiceType> {
  return postCcApi<CcServiceType>('createServiceType', {
    organisationId: input.organisationId,
    input,
  });
}

export function updateServiceType(
  organisationId: string,
  serviceTypeId: string,
  input: SaveServiceTypeInput
): Promise<CcServiceType> {
  return postCcApi<CcServiceType>('updateServiceType', {
    organisationId,
    serviceTypeId,
    input,
  });
}

export function toggleServiceTypeActive(
  organisationId: string,
  serviceTypeId: string,
  isActive: boolean
): Promise<CcServiceType> {
  return postCcApi<CcServiceType>('toggleServiceTypeActive', {
    organisationId,
    serviceTypeId,
    isActive,
  });
}

// ==========================================
// PHASE 3: KNOWLEDGE BASE, CONTRACTS & REMINDERS
// ==========================================

export function fetchKbArticles(
  organisationId: string,
  filters: CcKbFilters
): Promise<{ articles: CcKbArticle[]; totalCount: number }> {
  return postCcApi<{ articles: CcKbArticle[]; totalCount: number }>('listKbArticles', {
    organisationId,
    filters,
  });
}

export function fetchPublishedKbArticles(organisationId: string): Promise<CcKbArticle[]> {
  return postCcApi<CcKbArticle[]>('listPublishedKbArticles', { organisationId });
}

export function createKbArticle(input: SaveKbArticleInput): Promise<CcKbArticle> {
  if (!input.title.trim()) return Promise.reject(new Error('Article title is required.'));
  if (!input.content.trim()) return Promise.reject(new Error('Article content is required.'));
  return postCcApi<CcKbArticle>('createKbArticle', {
    organisationId: input.organisationId,
    input,
  });
}

export function updateKbArticle(
  organisationId: string,
  articleId: string,
  input: SaveKbArticleInput,
  currentVersion = 1
): Promise<CcKbArticle> {
  if (!input.title.trim()) return Promise.reject(new Error('Article title is required.'));
  if (!input.content.trim()) return Promise.reject(new Error('Article content is required.'));
  return postCcApi<CcKbArticle>('updateKbArticle', {
    organisationId,
    articleId,
    input,
    currentVersion,
  });
}

export function updateKbArticleStatus(
  organisationId: string,
  articleId: string,
  status: KbArticleStatus
): Promise<CcKbArticle> {
  return postCcApi<CcKbArticle>('updateKbArticleStatus', {
    organisationId,
    articleId,
    status,
  });
}

export function fetchContractsPaginated(
  organisationId: string,
  filters: CcContractFilters
): Promise<{ contracts: CcServiceContract[]; totalCount: number }> {
  return postCcApi<{ contracts: CcServiceContract[]; totalCount: number }>(
    'listContractsPaginated',
    { organisationId, filters }
  );
}

export function createContract(input: SaveContractInput): Promise<CcServiceContract> {
  if (!input.customer_id) return Promise.reject(new Error('Customer is required.'));
  if (input.start_date && input.expiry_date && input.expiry_date < input.start_date) {
    return Promise.reject(new Error('Expiry date cannot be earlier than start date.'));
  }
  return postCcApi<CcServiceContract>('createContract', {
    organisationId: input.organisationId,
    input,
  });
}

export function updateContract(
  organisationId: string,
  contractId: string,
  input: SaveContractInput
): Promise<CcServiceContract> {
  if (!input.customer_id) return Promise.reject(new Error('Customer is required.'));
  if (input.start_date && input.expiry_date && input.expiry_date < input.start_date) {
    return Promise.reject(new Error('Expiry date cannot be earlier than start date.'));
  }
  return postCcApi<CcServiceContract>('updateContract', {
    organisationId,
    contractId,
    input,
  });
}

export function fetchRemindersPaginated(
  organisationId: string,
  filters: CcReminderFilters
): Promise<{ reminders: CcRenewalReminder[]; totalCount: number }> {
  return postCcApi<{ reminders: CcRenewalReminder[]; totalCount: number }>(
    'listRemindersPaginated',
    { organisationId, filters }
  );
}

export function scheduleReminder(input: CreateReminderInput): Promise<CcRenewalReminder> {
  if (!input.contract_id || !input.customer_id) {
    return Promise.reject(new Error('Customer and service contract are required.'));
  }
  if (!input.scheduled_at) {
    return Promise.reject(new Error('Scheduled date is required.'));
  }
  return postCcApi<CcRenewalReminder>('scheduleReminder', {
    organisationId: input.organisationId,
    input,
  });
}

export function cancelReminder(
  organisationId: string,
  reminderId: string
): Promise<CcRenewalReminder> {
  return postCcApi<CcRenewalReminder>('cancelReminder', { organisationId, reminderId });
}

// ==========================================
// PHASE 4: CHANNEL SETTINGS & CAMPAIGNS
// ==========================================

export function fetchChannelAccounts(organisationId: string): Promise<CcChannelAccount[]> {
  return postCcApi<CcChannelAccount[]>('listChannelAccounts', { organisationId });
}

export function createChannelAccount(
  input: SaveChannelAccountInput
): Promise<CcChannelAccount> {
  if (!input.account_name.trim()) return Promise.reject(new Error('Account name is required.'));
  return postCcApi<CcChannelAccount>('createChannelAccount', {
    organisationId: input.organisationId,
    input,
  });
}

export function updateChannelAccount(
  organisationId: string,
  accountId: string,
  input: SaveChannelAccountInput
): Promise<CcChannelAccount> {
  if (!input.account_name.trim()) return Promise.reject(new Error('Account name is required.'));
  return postCcApi<CcChannelAccount>('updateChannelAccount', {
    organisationId,
    accountId,
    input,
  });
}

export function toggleChannelAccountActive(
  organisationId: string,
  accountId: string,
  isActive: boolean
): Promise<CcChannelAccount> {
  return postCcApi<CcChannelAccount>('toggleChannelAccountActive', {
    organisationId,
    accountId,
    isActive,
  });
}

export function countMatchingSegmentCustomers(
  organisationId: string,
  criteria: SegmentCriteria
): Promise<number> {
  return postCcApi<number>('countSegmentCustomers', { organisationId, criteria });
}

export function fetchCampaignsPaginated(
  organisationId: string,
  filters: CcCampaignFilters
): Promise<{ campaigns: CcCampaign[]; totalCount: number }> {
  return postCcApi<{ campaigns: CcCampaign[]; totalCount: number }>(
    'listCampaignsPaginated',
    { organisationId, filters }
  );
}

export function createCampaign(input: SaveCampaignInput): Promise<CcCampaign> {
  if (!input.campaign_name.trim()) return Promise.reject(new Error('Campaign name is required.'));
  if (!input.message_template.trim()) {
    return Promise.reject(new Error('Message template is required.'));
  }
  return postCcApi<CcCampaign>('createCampaign', {
    organisationId: input.organisationId,
    input,
  });
}

export function updateCampaign(
  organisationId: string,
  campaignId: string,
  input: SaveCampaignInput
): Promise<CcCampaign> {
  if (!input.campaign_name.trim()) return Promise.reject(new Error('Campaign name is required.'));
  if (!input.message_template.trim()) {
    return Promise.reject(new Error('Message template is required.'));
  }
  return postCcApi<CcCampaign>('updateCampaign', {
    organisationId,
    campaignId,
    input,
  });
}
