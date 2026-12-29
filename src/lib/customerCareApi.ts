
import {
  AiTicketAnalysis,
  CcAiScorecard,
  CcAutonomySummary,
  CcCampaign,
  CcCampaignFilters,
  CcCampaignRecipient,
  CcCampaignStats,
  CcChannelAccount,
  CcContractFilters,
  CcCustomer,
  CcCustomerFilters,
  CcDashboardStats,
  CcKbArticle,
  CcKbCategory,
  CcKbCoverage,
  CcKbDraftReply,
  CcIndustryPack,
  CcKbFilters,
  CcKbGap,
  CcNotification,
  CcOrganisation,
  CcOrgMember,
  CcReminderFilters,
  CcRenewalReminder,
  CcServiceContract,
  CcServiceType,
  // CcSlaPolicy,
  CcTeamMember,
  CcCustomRole,
  CcTicket,
  CcTicketAttachment,
  CcTicketEvent,
  CcTicketFilters,
  CcTicketMessage,
  CreateReminderInput,
  CreateTicketInput,
  KbArticleStatus,
  KbDraftReplyStatus,
  KbGapStatus,
  MemberStatus,
  SaveCampaignInput,
  SaveCcOrganisationInput,
  SaveChannelAccountInput,
  SaveContractInput,
  SaveCustomerInput,
  SaveKbArticleInput,
  SaveKbCategoryInput,
  SaveServiceTypeInput,
  // SaveSlaPolicyInput,
  SaveTeamMemberInput,
  SegmentCriteria,
  TicketPriority,
  TicketSourceChannel,
  TicketStatus,
} from '../types/customerCare';

// Increased from 15s to 30s to allow slower backend queries.
const CC_API_TIMEOUT_MS = 30000;

async function postCcApi<T>(
  action: string,
  payload: Record<string, any>
): Promise<T> {
  const controller = new AbortController();

  const timeoutId = setTimeout(() => {
    controller.abort();
  }, CC_API_TIMEOUT_MS);

  try {
    const res = await fetch('/api/cc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action,
        ...payload,
      }),
      signal: controller.signal,
    });

    const text = await res.text();

    if (!text) {
      throw new Error(
        `Server returned an empty response (${res.status}) for ${action}.`
      );
    }

    let json: any;

    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(
        `Server returned an invalid response (${res.status}) for ${action}.`
      );
    }

    if (!res.ok || !json?.success) {
      throw new Error(
        json?.error ||
          `Request failed (${res.status}) for ${action}.`
      );
    }

    return json.data as T;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        `Request timed out after ${CC_API_TIMEOUT_MS / 1000}s (${action}). Check backend processing and database queries.`
      );
    }

    if (err instanceof TypeError) {
      throw new Error(
        `Network error while executing ${action}. Check your connection and API server.`
      );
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

export function fetchTicketAttachments(
  organisationId: string,
  ticketId: string
): Promise<CcTicketAttachment[]> {
  return postCcApi<CcTicketAttachment[]>('ticketAttachments', { organisationId, ticketId });
}

export function addTicketReply(
  organisationId: string,
  ticketId: string,
  messageBody: string,
  channel: TicketSourceChannel = 'email'
): Promise<CcTicketMessage> {
  return postCcApi<CcTicketMessage>('addTicketReply', {
    organisationId,
    ticketId,
    messageBody,
    channel,
  });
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
  if (!input.title.trim()) {
    return Promise.reject(new Error('Article title is required.'));
  }

  if (!input.content.trim()) {
    return Promise.reject(new Error('Article content is required.'));
  }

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
  if (!input.title.trim()) {
    return Promise.reject(new Error('Article title is required.'));
  }

  if (!input.content.trim()) {
    return Promise.reject(new Error('Article content is required.'));
  }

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

export function uploadKbDocument(
  organisationId: string,
  fileName: string,
  mimeType: string,
  fileBase64: string
): Promise<CcKbArticle> {
  return postCcApi<CcKbArticle>('uploadKbDocument', {
    organisationId,
    fileName,
    mimeType,
    fileBase64,
  });
}

export function getKbDocumentSignedUrl(
  organisationId: string,
  articleId: string
): Promise<{ signedUrl: string; fileName: string | null }> {
  return postCcApi<{ signedUrl: string; fileName: string | null }>('getKbDocumentSignedUrl', {
    organisationId,
    articleId,
  });
}

export function fetchKbCategories(organisationId: string): Promise<CcKbCategory[]> {
  return postCcApi<CcKbCategory[]>('listKbCategories', { organisationId });
}

export function saveKbCategory(input: SaveKbCategoryInput): Promise<CcKbCategory> {
  if (!input.name.trim()) {
    return Promise.reject(new Error('Category name is required.'));
  }
  return postCcApi<CcKbCategory>('saveKbCategory', {
    organisationId: input.organisationId,
    input,
  });
}

export function deleteKbCategory(
  organisationId: string,
  categoryId: string
): Promise<{ id: string }> {
  return postCcApi<{ id: string }>('deleteKbCategory', {
    organisationId,
    categoryId,
  });
}

export function fetchKbDraftReplies(
  organisationId: string,
  status?: string
): Promise<CcKbDraftReply[]> {
  return postCcApi<CcKbDraftReply[]>('listKbDraftReplies', {
    organisationId,
    status,
  });
}

export function updateKbDraftReplyStatus(
  organisationId: string,
  draftId: string,
  status: KbDraftReplyStatus,
  reviewNote?: string | null,
  draftAnswer?: string,
  agentId?: string | null
): Promise<CcKbDraftReply> {
  return postCcApi<CcKbDraftReply>('updateKbDraftReplyStatus', {
    organisationId,
    draftId,
    status,
    reviewNote: reviewNote ?? null,
    draftAnswer,
    agentId: agentId ?? null,
  });
}

export function fetchKbGaps(
  organisationId: string,
  status?: string
): Promise<CcKbGap[]> {
  return postCcApi<CcKbGap[]>('listKbGaps', {
    organisationId,
    status,
  });
}

export function updateKbGapStatus(
  organisationId: string,
  gapId: string,
  status: KbGapStatus
): Promise<CcKbGap> {
  return postCcApi<CcKbGap>('updateKbGapStatus', {
    organisationId,
    gapId,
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
  if (!input.customer_id) {
    return Promise.reject(new Error('Customer is required.'));
  }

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
  if (!input.customer_id) {
    return Promise.reject(new Error('Customer is required.'));
  }

  if (input.start_date && input.expiry_date && input.expiry_date < input.start_date) {
    return Promise.reject(new Error('Expiry date cannot be earlier than start date.'));
  }

  return postCcApi<CcServiceContract>('updateContract', {
    organisationId,
    contractId,
    input,
  });
}

export function fetchExpiringContracts(organisationId: string): Promise<CcServiceContract[]> {
  return postCcApi<CcServiceContract[]>('listExpiringContracts', { organisationId });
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

export interface CcRenewalDueItem {
  id: string;
  organisation_id: string;
  customer_id: string;
  customer_name: string | null;
  email: string | null;
  phone: string | null;
  contract_reference: string | null;
  contract_type: string | null;
  expiry_date: string | null;
  days_left: number;
  last_reminder_at: string | null;
  last_reminder_type: string | null;
  last_reminder_status: string | null;
  followup_status: 'pending' | 'contacted' | 'renewed' | 'lost' | string | null;
  followup_note: string | null;
  followed_up_at: string | null;
  status: string | null;
}

export interface CcRenewalDueFilters {
  bucket?: 'all' | 'overdue' | '0_7' | '8_30' | '31_90';
  followup_status?: string;
}

export function fetchRenewalDue(
  organisationId: string,
  filters: CcRenewalDueFilters = {}
): Promise<CcRenewalDueItem[]> {
  return postCcApi<CcRenewalDueItem[]>('listRenewalDue', { organisationId, filters });
}

export function updateContractFollowup(
  organisationId: string,
  contractId: string,
  input: {
    followup_status: 'pending' | 'contacted' | 'renewed' | 'lost';
    followup_note?: string | null;
    followed_up_at?: string | null;
  }
): Promise<CcServiceContract> {
  return postCcApi<CcServiceContract>('updateContractFollowup', {
    organisationId,
    contractId,
    input,
  });
}

export interface CcReminderSettings {
  organisation_id: string;
  enabled: boolean;
  days_before: number[];
  updated_at?: string;
}

export function getReminderSettings(organisationId: string): Promise<CcReminderSettings | null> {
  return postCcApi<CcReminderSettings | null>('getReminderSettings', { organisationId });
}

export function upsertReminderSettings(
  organisationId: string,
  input: { enabled: boolean; days_before: number[] }
): Promise<CcReminderSettings> {
  return postCcApi<CcReminderSettings>('upsertReminderSettings', { organisationId, input });
}

export interface CcCustomerSegment {
  id: string;
  organisation_id: string;
  name: string;
  criteria: {
    status?: string;
    customer_type?: string;
    preferred_channel?: string;
    inactive_days?: number;
  };
  created_at: string;
  updated_at?: string;
}

export function listCustomerSegments(organisationId: string): Promise<CcCustomerSegment[]> {
  return postCcApi<CcCustomerSegment[]>('listCustomerSegments', { organisationId });
}

export function createCustomerSegment(
  organisationId: string,
  input: { name: string; criteria: CcCustomerSegment['criteria'] }
): Promise<CcCustomerSegment> {
  return postCcApi<CcCustomerSegment>('createCustomerSegment', { organisationId, input });
}

export function updateCustomerSegment(
  organisationId: string,
  segmentId: string,
  input: { name: string; criteria: CcCustomerSegment['criteria'] }
): Promise<CcCustomerSegment> {
  return postCcApi<CcCustomerSegment>('updateCustomerSegment', {
    organisationId,
    segmentId,
    input,
  });
}

export function deleteCustomerSegment(
  organisationId: string,
  segmentId: string
): Promise<boolean> {
  return postCcApi<boolean>('deleteCustomerSegment', { organisationId, segmentId });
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
  if (!input.account_name.trim()) {
    return Promise.reject(new Error('Account name is required.'));
  }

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
  if (!input.account_name.trim()) {
    return Promise.reject(new Error('Account name is required.'));
  }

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
  if (!input.campaign_name.trim()) {
    return Promise.reject(new Error('Campaign name is required.'));
  }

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
  input: SaveCampaignInput & { repeat_every_days?: number | null }
): Promise<CcCampaign> {
  if (!input.campaign_name.trim()) {
    return Promise.reject(new Error('Campaign name is required.'));
  }

  if (!input.message_template.trim()) {
    return Promise.reject(new Error('Message template is required.'));
  }

  return postCcApi<CcCampaign>('updateCampaign', {
    organisationId,
    campaignId,
    input,
  });
}

export function cancelCampaign(
  organisationId: string,
  campaignId: string
): Promise<CcCampaign> {
  return postCcApi<CcCampaign>('cancelCampaign', { organisationId, campaignId });
}

export function getCampaignStats(
  organisationId: string,
  campaignId: string
): Promise<CcCampaignStats> {
  return postCcApi<CcCampaignStats>('getCampaignStats', {
    organisationId,
    campaignId,
  });
}

export function listCampaignRecipients(
  organisationId: string,
  campaignId: string
): Promise<CcCampaignRecipient[]> {
  return postCcApi<CcCampaignRecipient[]>('listCampaignRecipients', {
    organisationId,
    campaignId,
  });
}


// ==========================================
// P2 PHASE 1: INDEPENDENT ORGS, TEAM & PORTAL
// ==========================================

export function fetchMyP2Organisations(): Promise<CcOrganisation[]> {
  return postCcApi<CcOrganisation[]>('getMyP2Organisations', {});
}

export function createP2Organisation(input: SaveCcOrganisationInput): Promise<CcOrganisation> {
  return postCcApi<CcOrganisation>('createP2Organisation', { input });
}

export function updateP2OrganisationOnboarding(
  organisationId: string,
  input: SaveCcOrganisationInput
): Promise<CcOrganisation> {
  return postCcApi<CcOrganisation>('updateP2OrganisationOnboarding', {
    organisationId,
    input,
  });
}

export function fetchTeamMembers(organisationId: string): Promise<CcTeamMember[]> {
  return postCcApi<CcTeamMember[]>('listTeamMembers', { organisationId });
}

export function fetchCustomRoles(organisationId: string): Promise<CcCustomRole[]> {
  return postCcApi<CcCustomRole[]>('listCustomRoles', { organisationId });
}

export function createCustomRole(
  organisationId: string,
  roleLabel: string
): Promise<CcCustomRole> {
  return postCcApi<CcCustomRole>('createCustomRole', { organisationId, roleLabel });
}

export function inviteTeamMember(input: SaveTeamMemberInput): Promise<CcTeamMember> {
  return postCcApi<CcTeamMember>('inviteTeamMember', {
    organisationId: input.organisationId,
    input,
  });
}

export function acceptTeamInvitation(
  organisationId: string,
  memberId: string
): Promise<CcTeamMember> {
  return postCcApi<CcTeamMember>('acceptTeamInvitation', { organisationId, memberId });
}

export function updateTeamMember(
  organisationId: string,
  memberId: string,
  input: SaveTeamMemberInput
): Promise<CcTeamMember> {
  return postCcApi<CcTeamMember>('updateTeamMember', {
    organisationId,
    memberId,
    input,
  });
}

export function toggleTeamMemberStatus(
  organisationId: string,
  memberId: string,
  isActive: boolean
): Promise<CcTeamMember> {
  return postCcApi<CcTeamMember>('toggleTeamMemberStatus', {
    organisationId,
    memberId,
    isActive,
  });
}

export function removeTeamMember(
  organisationId: string,
  memberId: string
): Promise<{ removed: boolean }> {
  return postCcApi<{ removed: boolean }>('removeTeamMember', { organisationId, memberId });
}

export function revokeTeamInvitation(
  organisationId: string,
  memberId: string
): Promise<CcTeamMember> {
  return postCcApi<CcTeamMember>('revokeTeamInvitation', { organisationId, memberId });
}

export function escalateTicket(
  organisationId: string,
  ticketId: string,
  isEscalated: boolean,
  reason?: string
): Promise<CcTicket> {
  return postCcApi<CcTicket>('escalateTicket', {
    organisationId,
    ticketId,
    isEscalated,
    reason,
  });
}


// ==========================================
// P2 PHASE 2: AI, SLA, ROUTING & NOTIFICATIONS
// ==========================================

export function analyzeTicketWithAi(
  organisationId: string,
  ticketId: string
): Promise<AiTicketAnalysis> {
  return postCcApi<AiTicketAnalysis>('analyzeTicketWithAi', { organisationId, ticketId });
}

export function autoAssignTicket(
  organisationId: string,
  ticketId: string
): Promise<CcTicket> {
  return postCcApi<CcTicket>('autoAssignTicket', { organisationId, ticketId });
}

export function respondToAssignment(
  organisationId: string,
  ticketId: string,
  decision: 'accept' | 'reject',
  reason?: string
): Promise<CcTicket> {
  return postCcApi<CcTicket>('respondToAssignment', {
    organisationId,
    ticketId,
    decision,
    reason,
  });
}

// export function fetchSlaPolicies(organisationId: string): Promise<CcSlaPolicy[]> {
//   return postCcApi<CcSlaPolicy[]>('listSlaPolicies', { organisationId });
// }

// export function saveSlaPolicy(input: SaveSlaPolicyInput): Promise<CcSlaPolicy> {
//   return postCcApi<CcSlaPolicy>('saveSlaPolicy', {
//     organisationId: input.organisationId,
//     input,
//   });
// }

export function fetchNotifications(organisationId: string): Promise<CcNotification[]> {
  return postCcApi<CcNotification[]>('listNotifications', { organisationId });
}

export function markNotificationRead(
  organisationId: string,
  notificationId: string
): Promise<CcNotification> {
  return postCcApi<CcNotification>('markNotificationRead', {
    organisationId,
    notificationId,
  });
}


// ==========================================
// P2 PHASE 3: SUBSCRIPTIONS & KB PROPOSALS
// ==========================================

export function fetchSubscriptionUsage(organisationId: string): Promise<{
  plan: string;
  limits: { ticketsPerMonth: number; customers: number; whatsapp: boolean; aiKb: boolean; segments: number };
  usage: {
    monthlyTickets: number;
    customers: number;
    ticketUsagePct: number;
    customerUsagePct: number;
    alert80Pct: boolean;
  };
}> {
  return postCcApi('getSubscriptionUsage', { organisationId });
}

export function proposeKbFromTicket(
  organisationId: string,
  ticketId: string,
  title: string,
  resolutionContent: string,
  category?: string
): Promise<CcKbArticle> {
  return postCcApi<CcKbArticle>('proposeKbFromTicket', {
    organisationId,
    ticketId,
    title,
    resolutionContent,
    category,
  });
}

export function fetchAiScorecard(
  organisationId: string,
  days: number
): Promise<CcAiScorecard> {
  return postCcApi<CcAiScorecard>('getAiScorecard', { organisationId, days });
}

export function fetchAutonomySummary(
  organisationId: string,
  days: number
): Promise<CcAutonomySummary> {
  return postCcApi<CcAutonomySummary>('getAutonomySummary', { organisationId, days });
}

export function fetchKbCoverage(
  organisationId: string,
  days: number
): Promise<CcKbCoverage> {
  return postCcApi<CcKbCoverage>('getKbCoverage', { organisationId, days });
}

export function fetchIndustryPacks(
  organisationId: string
): Promise<CcIndustryPack[]> {
  return postCcApi<CcIndustryPack[]>('getIndustryPacks', { organisationId });
}

export function setOrganisationIndustryPack(
  organisationId: string,
  packId: string | null
): Promise<CcOrganisation> {
  return postCcApi<CcOrganisation>('setOrganisationIndustryPack', {
    organisationId,
    packId,
  });
}
