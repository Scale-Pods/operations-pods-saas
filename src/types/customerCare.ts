export type P2Tab =
  | 'overview'
  | 'tickets'
  | 'workspace'
  | 'customers'
  | 'team'
  | 'knowledge_base'
  | 'renewals'
  | 'campaigns'
  | 'settings';

export type TicketStatus =
  | 'submitted'
  | 'ai_analysis'
  | 'unassigned'
  | 'assigned'
  | 'acknowledged'
  | 'in_progress'
  | 'waiting_for_customer'
  | 'escalated'
  | 'resolved'
  | 'closed'
  | 'reopened'
  | 'cancelled'
  | 'open'
  | 'pending';

export type P2Role =
  | 'owner'
  | 'admin'
  | 'manager'
  | 'developer'
  | 'support_agent'
  | 'viewer'
  | 'frontend_developer'
  | 'backend_developer'
  | 'payment_developer'
  | 'mobile_developer'
  | 'database_developer'
  | 'devops_engineer'
  | 'security_engineer'
  | 'qa_engineer'
  | 'tech_lead'
  | (string & {});

export interface CcCustomRole {
  id: string;
  organisation_id: string;
  role_key: string;
  role_label: string;
}

export type MemberAvailability = 'available' | 'busy' | 'offline' | 'on_leave';
export type MemberStatus = 'invited' | 'active' | 'inactive';

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TicketUrgency = 'low' | 'medium' | 'high' | 'urgent';

export type TicketSourceChannel = 'email' | 'whatsapp' | 'messenger';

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
  do_not_contact?: boolean;
  whatsapp_opt_in?: boolean;
  whatsapp_opt_in_at?: string | null;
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
  // sla_response_due_at?: string | null;
  // sla_resolution_due_at?: string | null;
  ai_confidence?: number | null;
  ai_analysis?: Record<string, any> | null;
  assignment_status?: string | null;
  custom_fields?: Record<string, any>;
  created_at: string;
  updated_at: string | null;
  // Joined relations
  customer?: Pick<
    CcCustomer,
    'id' | 'customer_name' | 'email' | 'phone' | 'company_name' | 'do_not_contact' | 'whatsapp_opt_in' | 'whatsapp_opt_in_at' | 'custom_fields'
  > | null;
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
  assignmentBucket?: 'assigned' | 'new_assignments' | 'in_progress' | 'waiting' | 'resolved' | 'closed' | 'escalated';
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
  custom_fields?: Record<string, any>;
  attachments?: Array<{
    file_name: string;
    file_size?: number;
    mime_type?: string;
    storage_path: string;
  }>;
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
  do_not_contact?: boolean;
  whatsapp_opt_in?: boolean;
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
export type KbExtractionStatus = 'pending' | 'processing' | 'completed' | 'failed';

export type KbArticleType =
  | 'article'
  | 'faq'
  | 'policy'
  | 'product'
  | 'service'
  | 'company_info'
  | 'troubleshooting';

export interface CcKbArticle {
  id: string;
  organisation_id: string;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  status: KbArticleStatus;
  article_type?: KbArticleType | string | null;
  question?: string | null;
  short_answer?: string | null;
  keywords?: string[];
  last_reviewed_at?: string | null;
  source_type?: 'manual' | 'document' | string | null;
  source_file_name?: string | null;
  source_file_path?: string | null;
  extraction_status?: KbExtractionStatus | string | null;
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
  articleType?: string;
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
  article_type?: KbArticleType;
  question?: string | null;
  short_answer?: string | null;
  keywords?: string[];
  last_reviewed_at?: string | null;
}

export interface CcKbCategory {
  id: string;
  organisation_id: string;
  name: string;
  description?: string | null;
  sort_order?: number;
}

export interface SaveKbCategoryInput {
  organisationId: string;
  id?: string;
  name: string;
  description?: string | null;
  sort_order?: number;
}

export type KbDraftReplyStatus = 'pending_review' | 'approved' | 'rejected' | 'sent' | 'failed';

export interface CcKbDraftReply {
  id: string;
  organisation_id: string;
  ticket_id?: string | null;
  customer_id?: string | null;
  channel?: string | null;
  customer_question: string;
  draft_answer: string;
  article_ids?: string[];
  confidence?: number | null;
  reviewer_member_id?: string | null;
  status: KbDraftReplyStatus;
  review_note?: string | null;
  reviewed_at?: string | null;
  sent_at?: string | null;
  created_at: string;
}

export type KbGapStatus = 'open' | 'article_created' | 'ignored';

export interface CcKbGap {
  id: string;
  organisation_id: string;
  ticket_id?: string | null;
  question: string;
  channel?: string | null;
  status: KbGapStatus;
  created_at: string;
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
  error_message?: string | null;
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
  inactive_days?: number;
}

export interface CcCampaignStats {
  sent: number;
  failed: number;
  replies: number;
  renewals: number;
}

export interface CcCampaignRecipient {
  id: string;
  campaign_id: string;
  customer_id: string;
  channel: TicketSourceChannel | string;
  status: string;
  sent_at: string | null;
  error_message?: string | null;
  customer?: Pick<CcCustomer, 'id' | 'customer_name'> | null;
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


// ==========================================
// P2 PHASE 1: INDEPENDENT ORGS, TEAM & PORTAL
// ==========================================

export interface CcIndustryPack {
  id: string;
  industry_key: string;
  name: string;
  description: string | null;
}

export interface CcOrganisation {
  id: string;
  company_name: string;
  industry: string | null;
  industry_pack_id?: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  address: string | null;
  website: string | null;
  timezone: string;
  currency: string;
  support_email: string | null;
  onboarding_step: number;
  onboarding_completed: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SaveCcOrganisationInput {
  id?: string;
  company_name: string;
  industry?: string | null;
  industryPackId?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
  address?: string | null;
  website?: string | null;
  timezone?: string;
  currency?: string;
  support_email?: string | null;
  onboarding_step?: number;
  onboarding_completed?: boolean;
  owner_email?: string | null;
  owner_name?: string | null;
}

export interface CcTeamMember {
  id: string;
  organisation_id: string;
  user_id: string | null;
  email: string;
  full_name: string;
  availability: MemberAvailability;
  role: P2Role;
  is_active: boolean;
  invitation_status: string;
  invited_at: string | null;
  accepted_at?: string | null;
  created_at: string;
  updated_at: string;
  open_ticket_count?: number;
}

export interface SaveTeamMemberInput {
  organisationId: string;
  email: string;
  full_name: string;
  availability?: MemberAvailability;
  role: P2Role;
}

export interface CcTicketAttachment {
  id: string;
  organisation_id: string;
  ticket_id: string;
  message_id: string | null;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  storage_path: string;
  uploaded_by_type: 'agent' | 'customer';
  uploaded_by_id: string | null;
  created_at: string;
}


// ==========================================
// P2 PHASE 2: AI, SLA, ROUTING & NOTIFICATIONS
// ==========================================

export interface AiTicketAnalysis {
  category: string;
  recommended_priority: TicketPriority;
  required_skills: string[];
  escalation_required: boolean;
  confidence: number;
  summary: string;
  suggested_next_steps: string[];
  matched_kb_article_ids?: string[];
}

// export interface CcSlaPolicy {
//   id: string;
//   organisation_id: string;
//   priority: TicketPriority;
//   first_response_minutes: number;
//   resolution_minutes: number;
//   working_hours_start: string;
//   working_hours_end: string;
//   timezone: string;
//   is_active: boolean;
//   created_at: string;
//   updated_at: string;
// }

// export interface SaveSlaPolicyInput {
//   organisationId: string;
//   priority: TicketPriority;
//   first_response_minutes: number;
//   resolution_minutes: number;
//   working_hours_start: string;
//   working_hours_end: string;
//   timezone: string;
//   is_active: boolean;
// }

export interface CcNotification {
  id: string;
  organisation_id: string;
  recipient_member_id: string | null;
  ticket_id: string | null;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface CcAiScorecard {
  periodDays: number;
  total: number;
  aiResolved: number;
  aiPending: number;
  humanResolved: number;
  escalated: number;
  open: number;
  autonomousResolutionRate: number | null;
  avgFirstResponseMinutes: number | null;
  avgResolutionMinutes: number | null;
  avgResolutionMinutesAi: number | null;
  avgResolutionMinutesHuman: number | null;
}

export interface CcAutonomySummary {
  periodDays: number;
  thresholds: {
    minConfidence: number;
    minSimilarity: number;
  };
  high: {
    count: number;
  };
  medium: {
    count: number;
    pendingReview: number;
    approved: number;
    rejected: number;
  };
  low: {
    count: number;
    byReason: Record<string, number>;
  };
  topReviewReasons: {
    reason: string;
    count: number;
  }[];
}

export interface CcKbCoverageMissing {
  id: string;
  question: string;
  category: string | null;
  bestSimilarity: number | null;
  source: 'industry' | 'gap';
  gapId?: string;
}

export interface CcKbCoverage {
  mode: 'industry' | 'live';
  industry: string | null;
  threshold: number;
  score: number | null;
  covered: number;
  total: number;
  missing: CcKbCoverageMissing[];
  note?: string;
}