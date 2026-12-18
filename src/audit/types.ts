import type { PlanTier } from '../types';

export type AuditFlowType = 'purchase' | 'sales';
export type AuditOverallStatus = 'pending' | 'match' | 'partial_match' | 'mismatch' | 'critical' | 'held_quota';
export type AuditCheckStatus = 'match' | 'partial_match' | 'mismatch' | 'critical' | 'missing';
export type AuditRiskTier = 'low' | 'medium' | 'high';
export type AuditApprovalStatus =
  | 'pending'
  | 'pending_l1'
  | 'pending_l2'
  | 'pending_l3'
  | 'approved'
  | 'rejected'
  | 'correction_requested';

export interface AuditTenant {
  id: string;
  organization_name: string;
  org_slug: string;
  industry_vertical: string;
  currency: string;
  plan_tier: PlanTier;
  p3_provisioned: boolean;
  tables: Record<string, string>;
}

export interface AuditLegalEntity {
  id: string;
  organisation_id: string;
  entity_code: string;
  legal_name: string;
  tax_registration_no: string;
  country_code: string;
  is_default: boolean;
}

export interface AuditStockBook {
  id: string;
  organisation_id: string;
  legal_entity_id: string;
  book_code: string;
  book_name: string;
  is_default: boolean;
}

export interface AuditItemSpecField {
  key: string;
  label: string;
  data_type: 'text' | 'numeric';
  comparison_mode: 'strict' | 'fuzzy' | 'tolerance';
  tolerance_abs?: number;
  tolerance_pct?: number;
}

export interface AuditTolerances {
  quantity_abs: number;
  quantity_unit: string;
  quantity_pct: number;
  weight_abs: number;
  weight_pct: number;
  date_days: number;
  rate_variance_pct: number;
  hsn_prefix_digits: number;
  min_ocr_confidence: number;
}

export interface AuditProfile {
  id?: string;
  organisation_id: string;
  legal_entity_id: string | null;
  stock_book_id: string | null;
  profile_name: string;
  industry_vertical: string;
  plan_tier: PlanTier;
  enabled_flows: { purchase: boolean; sales: boolean };
  item_schema: AuditItemSpecField[];
  unit_conversions: Record<string, { base: string; factor: number }>;
  approved_bill_to_locations: string[];
  approved_ship_to_locations: string[];
  tolerances: AuditTolerances;
  risk_tier_rules: {
    high_amount_threshold: number;
    require_note_on_high_risk: boolean;
    batch_approve_clean_known_vendor: boolean;
  };
  gst_config: {
    enabled: boolean;
    gstin: string;
    direct_pull_permitted: boolean;
    monthly_upload_fallback: boolean;
  };
  n8n_webhook_url: string;
  settings?: {
    topup_ceiling_pages?: number;
    internal_alert_email?: string;
  };
}

export interface AuditDocumentType {
  id: string;
  organisation_id: string | null;
  code: string;
  display_name: string;
  flow: 'purchase' | 'sales' | 'both';
  min_plan: 'growth' | 'enterprise';
  field_schema: Array<{
    key: string;
    label: string;
    data_type: string;
    comparison_mode: string;
    required: boolean;
  }>;
  is_system: boolean;
  is_active: boolean;
}

export interface AuditMasterParty {
  id?: string;
  party_type: 'vendor' | 'customer' | 'broker' | 'transporter';
  party_code?: string;
  canonical_name: string;
  aliases: string[];
  tax_id: string;
  payment_terms?: string;
  is_approved: boolean;
  custom_fields?: {
    contact_email?: string;
    whatsapp_phone?: string;
    [key: string]: unknown;
  };
}

export interface AuditMasterItem {
  id?: string;
  item_code: string;
  canonical_name: string;
  aliases: string[];
  classification_code: string;
  default_unit: string;
  min_rate: number | null;
  max_rate: number | null;
  currency: string;
}

export interface AuditRun {
  id: string;
  organisation_id: string;
  legal_entity_id: string;
  stock_book_id: string;
  audit_type: AuditFlowType;
  reference_key: string;
  source_mode: string;
  overall_status: AuditOverallStatus;
  risk_tier: AuditRiskTier;
  audit_score: number;
  approval_status: AuditApprovalStatus;
  required_approval_levels: number;
  current_approval_level: number;
  missing_documents: string[];
  summary: string;
  ai_recommendation: {
    recommendation?: string;
    batch_approvable?: boolean;
    require_reviewer_note?: boolean;
    suggested_corrections?: Array<{
      check_key: string;
      status: string;
      field?: string;
      suggested_value?: unknown;
      reason?: string;
      doc_type?: string;
    }>;
  };
  p4_handoff_ready: boolean;
  p4_traceability_key: string;
  metadata?: {
    extracted_reference_key?: string;
    extracted_doc_numbers?: Array<{ doc_type: string; doc_number: string }>;
    is_duplicate_extracted_key?: boolean;
    rejection_count?: number;
    last_rejection_reason?: string;
    last_rejected_at?: string;
    [key: string]: unknown;
  };
  created_at: string;
  updated_at?: string;
}

export interface AuditDocumentRecord {
  id: string;
  audit_run_id: string;
  doc_type: string;
  doc_number: string;
  doc_date: string | null;
  party_name: string;
  party_tax_id: string;
  traceability_key: string;
  total_amount: number | null;
  currency: string;
  source_mode: string;
  file_name: string;
  storage_path?: string;
  page_count: number;
  ocr_confidence: number | null;
  extracted_header: Record<string, unknown>;
  line_items: Array<Record<string, unknown>>;
  custom_fields: Record<string, unknown>;
  source_data?: Record<string, unknown>;
  supersedes_document_id: string | null;
  is_correction: boolean;
  correction_reason: string;
  created_by: string;
  created_at: string;
}

export interface AuditCheck {
  id?: string;
  check_key: string;
  check_label: string;
  category: string;
  comparison_mode: string;
  values_by_doc: Record<string, unknown>;
  status: AuditCheckStatus;
  variance_value: string;
  variance_explanation: string;
  ai_suggested_correction: {
    field?: string;
    suggested_value?: unknown;
    reason?: string;
    doc_type?: string;
  };
}

export interface AuditException {
  id: string;
  audit_run_id: string;
  document_id: string | null;
  exception_type: string;
  severity: 'warning' | 'mismatch' | 'critical';
  title: string;
  description: string;
  ai_suggested_action: Record<string, unknown>;
  resolution_status: 'open' | 'acknowledged' | 'corrected' | 'dismissed';
  resolved_by: string;
  resolution_note: string;
  resolved_at: string | null;
  created_at: string;
}

export interface AuditApprovalEvent {
  id: string;
  audit_run_id: string;
  document_id: string | null;
  event_type: string;
  decision: string;
  approval_level: number;
  risk_tier: AuditRiskTier;
  reviewer_note: string;
  comments: string;
  actor_name: string;
  actor_role: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface AuditGstRecord {
  id: string;
  audit_run_id: string | null;
  return_type: 'GSTR-2B' | 'GSTR-1';
  filing_period: string;
  source_method: 'direct_pull' | 'monthly_upload';
  counterparty_gstin: string;
  invoice_number: string;
  invoice_date: string | null;
  taxable_value: number | null;
  tax_amount: number | null;
  total_value: number | null;
  recon_status: 'matched' | 'different' | 'missing';
  discrepancies: string[];
  created_at: string;
}

export interface AuditQuotaSummary {
  billing_period: string;
  pool_limit: number;
  pool_used: number;
  topup_remaining?: number;
  topup_ceiling_pages?: number | null;
  next_topup_expiry?: string | null;
  remaining: number;
  usage_pct: number;
  alert_80_pct: boolean;
}

export interface AuditInternalAlert {
  id: string;
  alert_type: 'quota_80' | 'quota_100' | 'quota_held' | 'exception' | 'approval_pending' | 'topup' | 'audit_rejected';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  run_id?: string | null;
  read: boolean;
  created_at: string;
}

export interface AuditDashboardMetrics {
  total_audits: number;
  passed_audits: number;
  issues_audits: number;
  critical_audits: number;
  held_quota_audits: number;
  pending_approvals: number;
  open_exceptions: number;
}

export interface AuditAnalyticsResponse {
  success: boolean;
  error?: string;
  summary: {
    total_audits: number;
    passed_audits: number;
    error_rate_pct: number;
    success_rate_pct: number;
  };
  supplierIssues: Array<{
    party: string;
    total_audits: number;
    issue_audits: number;
    critical_audits: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    total: number;
    mismatches: number;
  }>;
}
