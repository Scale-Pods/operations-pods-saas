export type P2Tab =
  | 'overview'
  | 'tickets'
  | 'customers'
  | 'knowledge_base'
  | 'renewals'
  | 'campaigns'
  | 'settings';

export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'pending'
  | 'resolved'
  | 'closed';

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TicketUrgency = 'low' | 'medium' | 'high' | 'urgent';

export type TicketSourceChannel = 'email' | 'whatsapp';

export interface CcCustomer {
  id: string;
  organisation_id: string;
  customer_reference?: string | null;
  customer_name: string;
  company_name: string | null;
  customer_type?: string | null;
  email: string | null;
  phone: string | null;
  preferred_channel?: string | null;
  contacts?: any[];
  properties?: any[];
  status?: string | null;
  notes?: string | null;
  custom_fields?: Record<string, any>;
  created_at?: string;
  updated_at?: string | null;
}

export interface CcServiceType {
  id: string;
  organisation_id: string;
  service_name: string;
  description?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string | null;
}

export interface CcOrgMember {
  id: string;
  organization_id: string;
  user_id: string | null;
  email: string | null;
  full_name: string | null;
  role: string | null;
}

export interface CcTicket {
  id: string;
  organisation_id: string;
  ticket_number: string;
  customer_id: string | null;
  service_type_id: string | null;
  subject: string;
  description: string | null;
  source_channel: TicketSourceChannel | string | null;
  source_message_id?: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  urgency: string | null;
  assigned_to: string | null;
  created_by_type?: string | null;
  ai_category_suggestion?: string | null;
  ai_summary?: string | null;
  is_escalated?: boolean;
  escalation_reason: string | null;
  first_response_at?: string | null;
  due_at: string | null;
  resolved_at: string | null;
  closed_at?: string | null;
  custom_fields?: Record<string, any>;
  created_at: string;
  updated_at: string | null;
  // Joined relations
  customer?: Pick<CcCustomer, 'id' | 'customer_name' | 'email' | 'phone' | 'company_name'> | null;
  service_type?: Pick<CcServiceType, 'id' | 'service_name'> | null;
}

export interface CcTicketMessage {
  id: string;
  organisation_id: string;
  ticket_id: string;
  channel: TicketSourceChannel | string;
  direction?: string | null;
  sender_type: string;
  sender_user_id: string | null;
  sender_address?: string | null;
  recipient_address?: string | null;
  subject?: string | null;
  message_body: string;
  message_type: string | null;
  provider_message_id?: string | null;
  thread_reference?: string | null;
  delivery_status?: string | null;
  attachments?: any[];
  metadata?: Record<string, any>;
  sent_at?: string | null;
  received_at?: string | null;
  created_at: string;
}

export interface CcTicketEvent {
  id: string;
  organisation_id: string;
  ticket_id: string;
  event_type: string;
  old_value: string | null;
  new_value: string | null;
  description: string | null;
  performed_by: string | null;
  performed_by_type: string | null;
  created_at: string;
}

export interface CcDashboardStats {
  total: number;
  open: number;
  inProgress: number;
  pending: number;
  resolved: number;
  urgentOrHigh: number;
  statusDistribution: Record<string, number>;
  priorityDistribution: Record<string, number>;
}

export interface CcTicketFilters {
  search: string;
  status: string;
  priority: string;
  serviceTypeId: string;
  assignedTo: string;
  sortBy: 'created_at' | 'priority' | 'status' | 'ticket_number';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface CreateTicketInput {
  organisationId: string;
  customerId: string;
  subject: string;
  description: string;
  serviceTypeId: string | null;
  priority: TicketPriority;
  urgency: TicketUrgency | null;
  assignedTo: string | null;
  sourceChannel: TicketSourceChannel;
}

export interface CcCustomerFilters {
  search: string;
  customerType: string;
  status: string;
  sortBy: 'customer_name' | 'company_name' | 'created_at' | 'status';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface SaveCustomerInput {
  organisationId: string;
  customer_reference?: string | null;
  customer_name: string;
  company_name?: string | null;
  customer_type?: string | null;
  email?: string | null;
  phone?: string | null;
  preferred_channel?: string | null;
  contacts: any[];
  properties: any[];
  notes?: string | null;
  status: string;
  custom_fields?: Record<string, any>;
}

export interface CcServiceContract {
  id: string;
  organisation_id: string;
  customer_id: string;
  contract_reference: string | null;
  contract_type: string | null;
  service_description: string | null;
  start_date: string | null;
  expiry_date: string | null;
  status: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string | null;
  customer?: Pick<CcCustomer, 'id' | 'customer_name' | 'email' | 'phone'> | null;
}

export interface SaveServiceTypeInput {
  organisationId: string;
  service_name: string;
  description?: string | null;
  is_active: boolean;
}


// ==========================================
// PHASE 3: KNOWLEDGE BASE, CONTRACTS & REMINDERS
// ==========================================

export type KbArticleStatus = 'draft' | 'published' | 'archived';

export interface CcKbArticle {
  id: string;
  organisation_id: string;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  status: KbArticleStatus;
  version: number;
  created_by: string | null;
  updated_by: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string | null;
  customer?: Pick<CcCustomer, 'id' | 'customer_name' | 'email' | 'phone'> | null;
}

export interface CcKbFilters {
  search: string;
  category: string;
  status: string;
  sortBy: 'created_at' | 'updated_at' | 'title';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface SaveKbArticleInput {
  organisationId: string;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  status: KbArticleStatus;
}

export interface CcContractFilters {
  search: string;
  status: string;
  expiryBefore: string;
  sortBy: 'expiry_date' | 'start_date' | 'created_at' | 'contract_reference';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface SaveContractInput {
  organisationId: string;
  customer_id: string;
  contract_reference: string | null;
  contract_type: string | null;
  service_description: string | null;
  start_date: string | null;
  expiry_date: string | null;
  status: string;
  notes: string | null;
}

export type ReminderType = '30_day' | '14_day' | '7_day' | 'manual';
export type ReminderStatus = 'scheduled' | 'sent' | 'failed' | 'cancelled';

export interface CcRenewalReminder {
  id: string;
  organisation_id: string;
  contract_id: string;
  customer_id: string;
  reminder_type: ReminderType;
  scheduled_at: string;
  channel: TicketSourceChannel;
  message_content: string | null;
  status: ReminderStatus;
  sent_at: string | null;
  response_received_at: string | null;
  created_at: string;
  updated_at: string | null;
  customer?: Pick<CcCustomer, 'id' | 'customer_name' | 'email' | 'phone'> | null;
  contract?: Pick<CcServiceContract, 'id' | 'contract_reference' | 'expiry_date' | 'status'> | null;
}

export interface CcReminderFilters {
  search: string;
  status: string;
  page: number;
  pageSize: number;
}

export interface CreateReminderInput {
  organisationId: string;
  contract_id: string;
  customer_id: string;
  reminder_type: ReminderType;
  scheduled_at: string;
  channel: TicketSourceChannel;
  message_content: string | null;
}


// ==========================================
// PHASE 4: CHANNEL SETTINGS & CAMPAIGNS
// ==========================================

export interface CcChannelAccount {
  id: string;
  organisation_id: string;
  channel: TicketSourceChannel;
  account_name: string;
  email_address: string | null;
  provider: string | null;
  provider_account_id: string | null;
  configuration?: Record<string, any>;
  credential_reference?: string | null;
  is_active: boolean;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface SaveChannelAccountInput {
  organisationId: string;
  channel: TicketSourceChannel;
  account_name: string;
  email_address: string | null;
  provider: string | null;
  provider_account_id: string | null;
  is_active: boolean;
}

export type CampaignStatus = 'draft' | 'scheduled' | 'processing' | 'completed' | 'failed';

export interface SegmentCriteria {
  status?: string;
  customer_type?: string;
  preferred_channel?: string;
}

export interface CcCampaign {
  id: string;
  organisation_id: string;
  campaign_name: string;
  campaign_type: string | null;
  description: string | null;
  segment_name: string | null;
  segment_criteria: SegmentCriteria;
  recipient_results: any[];
  channel: TicketSourceChannel;
  subject: string | null;
  message_template: string;
  status: CampaignStatus | string;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface CcCampaignFilters {
  search: string;
  campaignType: string;
  channel: string;
  status: string;
  sortBy: 'created_at' | 'scheduled_at' | 'campaign_name';
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface SaveCampaignInput {
  organisationId: string;
  campaign_name: string;
  campaign_type: string | null;
  description: string | null;
  segment_name: string | null;
  segment_criteria: SegmentCriteria;
  channel: TicketSourceChannel;
  subject: string | null;
  message_template: string;
  status: 'draft' | 'scheduled';
  scheduled_at: string | null;
}
