export type AdminRoute =
  | '/admin'
  | '/admin/login'
  | '/admin/access-denied'
  | '/admin/organizations'
  | '/admin/users'
  | '/admin/customers'
  | '/admin/orders'
  | '/admin/predictions'
  | '/admin/outreach'
  | '/admin/quotations'
  | '/admin/imports'
  | '/admin/integrations'
  | '/admin/upload-p2'
  | '/admin/logs';

export interface AdminUserSession {
  id: string;
  email: string;
  role: string;
  fullName?: string;
  verifiedVia: 'supabase_app_metadata' | 'platform_admins_table';
}

export interface AdminOrgTableStatus {
  table: string | null;
  exists: boolean;
  count: number;
  error?: string;
}

export interface AdminOrganization {
  id: string;
  organization_name: string;
  legal_entity_name: string | null;
  industry_vertical: string | null;
  currency: string | null;
  prediction_window_days: number | null;
  salesperson_notification_contact: string | null;
  timezone: string | null;
  created_by: string | null;
  settings: Record<string, any> | null;
  created_at: string;
  updated_at: string | null;
  _orgSlug?: string;
  _tables?: {
    orders: AdminOrgTableStatus;
    predictions: AdminOrgTableStatus;
    outreach: AdminOrgTableStatus;
  };
  _counts?: {
    members: number;
    customers: number;
    orders: number;
    predictions: number;
    outreach: number;
  };
}

export interface AdminUserRecord {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  platform_admin: boolean;
  platform_role: string | null;
  memberships: {
    organisation_id: string;
    organization_name: string;
    role: string;
    created_at: string;
  }[];
}

export interface AdminOrgMembership {
  organisation_id: string;
  organization_name: string;
  industry_vertical: string;
  user_id: string;
  user_email: string | null;
  role: string;
  created_at: string;
}

export interface AdminContact {
  id: string;
  organisation_id: string;
  customer_id: string;
  contact_person: string | null;
  designation: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean | null;
  preferred_channel: string | null;
  custom_fields: Record<string, any> | null;
  created_at: string;
  updated_at: string | null;
  _customerName?: string;
  _orgName?: string;
}

export interface AdminCustomer {
  id: string;
  organisation_id: string;
  customer_reference: string | null;
  party_name: string;
  company_name: string | null;
  customer_type: string | null;
  salesperson_name: string | null;
  broker_name: string | null;
  status: string | null;
  notes: string | null;
  custom_fields: Record<string, any> | null;
  created_at: string;
  updated_at: string | null;
  _orgName?: string;
  _orgSlug?: string;
  contacts?: AdminContact[];
}

export interface AdminOrder {
  id: string;
  organisation_id: string;
  customer_id: string | null;
  order_number: string | null;
  order_line_number: number | null;
  order_date: string | null;
  product_name: string | null;
  product_code: string | null;
  quantity: number | null;
  quantity_unit: string | null;
  unit_price: number | null;
  total_amount: number | null;
  currency: string | null;
  order_status: string | null;
  source_record_id: string | null;
  source_data: Record<string, any> | null;
  custom_fields: Record<string, any> | null;
  created_at: string;
  updated_at: string | null;
  _orgName?: string;
  _orgSlug?: string;
  _customerName?: string;
  _sourceTable?: string;
}

export interface AdminPrediction {
  id: string;
  organisation_id: string;
  customer_id: string | null;
  prediction_date: string | null;
  last_order_date: string | null;
  last_order_quantity: number | null;
  average_order_quantity: number | null;
  average_order_interval_days: number | null;
  predicted_next_order_date: string | null;
  predicted_order_quantity: number | null;
  quantity_unit: string | null;
  cadence: string | null;
  trend: string | null;
  confidence_score: number | null;
  alert_type: string | null;
  tier: string | null;
  reasoning: string | null;
  action_message: string | null;
  prediction_status: string | null;
  pipeline_stage: string | null;
  customer_interest: string | null;
  _orgName?: string;
  _orgSlug?: string;
  _customerName?: string;
  _sourceTable?: string;
  _timingBucket?: 'upcoming' | 'overdue' | 'inactive' | 'unscheduled';
}

export interface AdminOutreach {
  id: string;
  organisation_id: string;
  customer_id: string | null;
  prediction_id: string | null;
  channel: string;
  direction: string | null;
  touchpoint_number: number | null;
  outreach_type: string | null;
  outreach_status: string | null;
  message_content: string | null;
  response_message: string | null;
  sentiment: string | null;
  provider_message_id: string | null;
  contacted_at: string | null;
  responded_at: string | null;
  stop_outreach: boolean | null;
  metadata: Record<string, any> | null;
  created_at: string;
  updated_at: string | null;
  _orgName?: string;
  _orgSlug?: string;
  _customerName?: string;
  _sourceTable?: string;
  _prediction?: AdminPrediction | null;
}

export interface AdminImportItem {
  id: string;
  organisation_id: string;
  organization_name: string;
  source_name: string;
  source_type: string;
  sheet_purpose: string | null;
  spreadsheet_id: string | null;
  sheet_url: string;
  tab_name: string | null;
  description: string;
  detected_columns: string[];
  column_mappings: Record<string, any>;
  mapping_status: string;
  sync_status: string;
  is_active: boolean;
  last_synced_at: string | null;
  created_at: string | null;
}

export interface AdminOverviewPayload {
  metrics: {
    totalOrganizations: number;
    totalUsers: number | null;
    totalMemberships: number | null;
    totalCustomers: number | null;
    totalContacts: number | null;
    totalOrders: number;
    totalPredictions: number;
    totalOutreach: number;
    totalQuotations: number | null;
    quotationsSchemaVerified: boolean;
    quotationsError: string | null;
  };
  recentOrganizations: AdminOrganization[];
  recentCustomers: AdminCustomer[];
  recentOrders: AdminOrder[];
  upcomingPredictions: {
    id: string;
    organisation_id: string;
    organization_name: string;
    customer_id: string;
    customer_name: string;
    predicted_next_order_date: string;
    predicted_order_quantity: number | null;
    quantity_unit: string | null;
    confidence_score: number | null;
    pipeline_stage: string | null;
    prediction_status: string | null;
    _sourceTable: string;
  }[];
  predictionStatusDistribution: {
    active: number;
    upcoming: number;
    overdue: number;
    inactive: number;
    byStage: Record<string, number>;
  };
  outreachSummary: {
    byStatus: Record<string, number>;
    byChannel: Record<string, number>;
    stopCount: number;
  };
  recentImports: AdminImportItem[];
  organizationSummaries: {
    id: string;
    organization_name: string;
    org_slug: string;
    industry_vertical: string;
    currency: string;
    created_at: string;
    membersCount: number;
    customersCount: number;
    ordersCount: number;
    predictionsCount: number;
    outreachCount: number;
    dynamicTablesReady: boolean;
  }[];
  warnings: string[];
}

export interface P2SafetyRule {
  label?: string;
  level?: string;
  keywords?: string[];
  message?: string;
  message_to_customer?: string;
  [key: string]: any;
}

export interface P2IndustryPack {
  id: string;
  industry_key: string;
  name: string;
  description: string | null;
  version: number | null;
  status: string;
  safety_rules: P2SafetyRule[] | null;
  ai_rules: string | null;
  updated_at: string | null;
}

export interface P2IndustryPackArticle {
  id: string;
  pack_id: string;
  category: string | null;
  title: string;
  content: string;
  status: string;
  version: number | null;
  updated_at: string | null;
}

export interface P2IndustryPackUpload {
  id: string;
  pack_id: string;
  file_name: string;
  file_path: string;
  mode: 'add' | 'replace' | string;
  status: 'pending' | 'processing' | 'published' | 'failed' | string;
  error: string | null;
  result: {
    published_items?: any[];
    safety_rules_count?: number;
    skipped_sections?: any[];
    [key: string]: any;
  } | null;
  uploaded_by: string | null;
  created_at: string;
  processed_at: string | null;
}
