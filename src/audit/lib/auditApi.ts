import type {
  AuditAnalyticsResponse,
  AuditApprovalEvent,
  AuditCheck,
  AuditDashboardMetrics,
  AuditDocumentRecord,
  AuditDocumentType,
  AuditException,
  AuditFlowType,
  AuditGstRecord,
  AuditInternalAlert,
  AuditLegalEntity,
  AuditMasterItem,
  AuditMasterParty,
  AuditProfile,
  AuditQuotaSummary,
  AuditRun,
  AuditStockBook,
  AuditTenant
} from '../types';

async function postAudit<T>(
  path: string,
  body: Record<string, unknown> = {},
  options?: { signal?: AbortSignal }
): Promise<T> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      signal: options?.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      return {
        success: false,
        error: `Invalid response from ${path} (HTTP ${res.status}). If running locally, restart "npm run dev".`
      } as T;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        success: false,
        cancelled: true,
        error: 'Extraction cancelled by user.'
      } as T;
    }
    return {
      success: false,
      error: err instanceof Error ? `Network error reaching ${path}: ${err.message}` : `Request failed for ${path}`
    } as T;
  }
}

export function fetchAuditTenants() {
  return postAudit<{ success: boolean; error?: string; organizations: AuditTenant[] }>('/api/audit/tenants');
}

export function provisionOrgAudit(params: {
  orgId: string;
  orgSlug: string;
  planTier?: string;
  industry?: string;
}) {
  return postAudit<{ success: boolean; error?: string; tables?: Record<string, string> }>('/api/audit/provision', params);
}

export function fetchAuditProfile(params: {
  orgId: string;
  orgSlug?: string;
  legalEntityId?: string;
  stockBookId?: string;
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    p3Provisioned?: boolean;
    org: { id: string; slug: string; name: string };
    entities: AuditLegalEntity[];
    stockBooks: AuditStockBook[];
    profile: AuditProfile;
    documentTypes: AuditDocumentType[];
    masterParties: AuditMasterParty[];
    masterItems: AuditMasterItem[];
    quota: AuditQuotaSummary;
  }>('/api/audit/profile', params);
}

export function saveAuditProfile(params: Record<string, unknown>) {
  return postAudit<{
    success: boolean;
    error?: string;
    entities: AuditLegalEntity[];
    stockBooks: AuditStockBook[];
    profile: AuditProfile;
    documentTypes: AuditDocumentType[];
    masterParties: AuditMasterParty[];
    masterItems: AuditMasterItem[];
    quota: AuditQuotaSummary;
  }>('/api/audit/profile/save', params);
}

export function executeAudit(
  params: {
    orgId: string;
    orgSlug: string;
    legalEntityId?: string;
    stockBookId?: string;
    auditType: AuditFlowType;
    sourceMode: 'ocr' | 'manual' | 'sheet';
    referenceKey?: string;
    planTier?: string;
    documents: Array<Record<string, unknown>>;
    actor?: { id?: string; name?: string; role?: string };
  },
  options?: { signal?: AbortSignal }
) {
  return postAudit<{
    success: boolean;
    held?: boolean;
    cancelled?: boolean;
    error?: string;
    run?: AuditRun;
    documents?: AuditDocumentRecord[];
    checks?: AuditCheck[];
    exceptions?: AuditException[];
    quota?: AuditQuotaSummary;
    n8n?: { sent: boolean; skipped?: boolean; status?: number; error?: string };
  }>('/api/audit/execute', params, options);
}

export function fetchAuditDashboard(params: {
  orgId: string;
  orgSlug: string;
  legalEntityId?: string;
  stockBookId?: string;
  auditType?: string;
  statusFilter?: string;
  search?: string;
  limit?: number;
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    profile: AuditProfile;
    metrics: AuditDashboardMetrics;
    runs: AuditRun[];
    exceptions: AuditException[];
    alerts?: AuditInternalAlert[];
    quota: AuditQuotaSummary;
  }>('/api/audit/dashboard', params);
}

export function fetchAuditRunDetail(params: { orgId: string; orgSlug: string; runId: string }) {
  return postAudit<{
    success: boolean;
    error?: string;
    run: AuditRun;
    documents: AuditDocumentRecord[];
    effectiveDocuments: AuditDocumentRecord[];
    checks: AuditCheck[];
    exceptions: AuditException[];
    approvals: AuditApprovalEvent[];
    gst: AuditGstRecord[];
    counterpartyContact?: {
      party_name?: string;
      party_type?: string;
      party_tax_id?: string;
      email?: string;
      whatsapp_phone?: string;
      source?: string;
    };
    webhookActive?: boolean;
  }>('/api/audit/run', params);
}

export function correctAuditDocument(params: {
  orgId: string;
  orgSlug: string;
  runId: string;
  originalDocumentId: string;
  correctedFields?: Record<string, unknown>;
  correctedCustomFields?: Record<string, unknown>;
  correctionReason?: string;
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
  storage_path?: string;
  page_count?: number;
  source_mode?: 'ocr' | 'manual' | 'sheet';
  rawText?: string;
  actor?: { id?: string; name?: string; role?: string };
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    correctionDocument?: AuditDocumentRecord;
    approval_status?: string;
  }>('/api/audit/correct', params);
}

export function decideAuditRun(params: {
  orgId: string;
  orgSlug: string;
  runId?: string;
  batchRunIds?: string[];
  decision: 'approve' | 'reject';
  reviewerNote?: string;
  rejectionReason?: string;
  comments?: string;
  notifyParty?: {
    email?: string;
    whatsapp?: string;
    channels?: Array<'email' | 'whatsapp'>;
  };
  actor?: { id?: string; name?: string; role?: string };
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    results?: Array<{
      id: string;
      approval_status: string;
      current_approval_level: number;
      p4_handoff_ready: boolean;
      rejection_count?: number;
      notification?: {
        sent: boolean;
        skipped?: boolean;
        error?: string;
        channels: string[];
        recipient?: { party_name?: string; email?: string; whatsapp_phone?: string };
      };
    }>;
  }>('/api/audit/decide', params);
}

export function resolveAuditException(params: {
  orgId: string;
  orgSlug: string;
  exceptionId?: string;
  exceptionIds?: string[];
  resolutionStatus: 'open' | 'acknowledged' | 'corrected' | 'dismissed';
  resolutionNote?: string;
  actor?: { id?: string; name?: string; role?: string };
}) {
  return postAudit<{ success: boolean; error?: string; exception?: AuditException; exceptions?: AuditException[] }>(
    '/api/audit/exception/resolve',
    params
  );
}

export function reconcileAuditGst(params: {
  orgId: string;
  orgSlug: string;
  legalEntityId?: string;
  returnType: 'GSTR-2B' | 'GSTR-1';
  filingPeriod: string;
  sourceMethod: 'direct_pull' | 'monthly_upload';
  records: Array<Record<string, unknown>>;
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    summary?: { total: number; matched: number; different: number; missing: number };
    records?: AuditGstRecord[];
  }>('/api/audit/gst/reconcile', params);
}

export function fetchAuditGstHistory(params: {
  orgId: string;
  orgSlug: string;
  returnType?: string;
  filingPeriod?: string;
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    periods?: string[];
    summary?: { total: number; matched: number; different: number; missing: number };
    records?: AuditGstRecord[];
  }>('/api/audit/gst/history', params);
}

export function fetchAuditAnalytics(params: { orgId: string; orgSlug: string }) {
  return postAudit<AuditAnalyticsResponse>('/api/audit/analytics', params);
}

export function testAuditWebhook(params: { orgId: string; orgSlug: string; webhookUrl?: string }) {
  return postAudit<{ success: boolean; error?: string; status?: number }>('/api/audit/webhook/test', params);
}

export function fetchAuditDocumentUrl(params: { orgId: string; orgSlug: string; storagePath: string }) {
  return postAudit<{ success: boolean; error?: string; signedUrl?: string; storagePath?: string }>(
    '/api/audit/document/url',
    params
  );
}

export function requestAuditUploadUrl(
  params: {
    orgId: string;
    orgSlug: string;
    auditType: AuditFlowType;
    docType: string;
    fileName: string;
    mimeType?: string;
    fileSizeBytes?: number;
  },
  options?: { signal?: AbortSignal }
) {
  return postAudit<{ success: boolean; error?: string; storagePath?: string; signedUrl?: string; token?: string }>(
    '/api/audit/upload-url',
    params,
    options
  );
}

export function markAuditAlertsRead(params: {
  orgId: string;
  orgSlug: string;
  alertIds?: string[];
  markAll?: boolean;
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    alerts?: AuditInternalAlert[];
  }>('/api/audit/alerts/read', params);
}

export function pullAuditGstDirect(params: {
  orgId: string;
  orgSlug: string;
  legalEntityId?: string;
  returnType: 'GSTR-2B' | 'GSTR-1';
  filingPeriod: string;
  gstin?: string;
}) {
  return postAudit<{
    success: boolean;
    error?: string;
    summary?: { total: number; matched: number; different: number; missing: number };
    records?: AuditGstRecord[];
  }>('/api/audit/gst/pull', params);
}
