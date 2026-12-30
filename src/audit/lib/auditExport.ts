import type {
  AuditApprovalEvent,
  AuditCheck,
  AuditDocumentRecord,
  AuditException,
  AuditGstRecord,
  AuditMasterItem,
  AuditMasterParty,
  AuditRun
} from '../types';

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const head = headers.map(escapeCsvCell).join(',');
  const body = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  return `${head}\r\n${body}`;
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportRunsCsv(runs: AuditRun[]) {
  const headers = [
    'created_at',
    'reference_key',
    'audit_type',
    'overall_status',
    'audit_score',
    'risk_tier',
    'approval_status',
    'current_approval_level',
    'required_approval_levels',
    'p4_handoff_ready',
    'p4_traceability_key',
    'summary'
  ];
  const rows = runs.map((r) => [
    r.created_at,
    r.reference_key,
    r.audit_type,
    r.overall_status,
    r.audit_score,
    r.risk_tier,
    r.approval_status,
    r.current_approval_level,
    r.required_approval_levels,
    r.p4_handoff_ready,
    r.p4_traceability_key,
    r.summary
  ]);
  downloadBlob(`p3-audit-history-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8');
}

export function exportRunsJson(runs: AuditRun[]) {
  downloadBlob(
    `p3-audit-history-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ exported_at: new Date().toISOString(), count: runs.length, runs }, null, 2),
    'application/json'
  );
}

export function exportRunDetailCsv({
  run,
  effectiveDocuments,
  checks,
  exceptions
}: {
  run: AuditRun;
  effectiveDocuments: AuditDocumentRecord[];
  checks: AuditCheck[];
  exceptions: AuditException[];
}) {
  const docTypes = effectiveDocuments.map((d) => d.doc_type);
  const headers = ['section', 'key', 'label', 'status', 'variance', ...docTypes, 'details'];
  const rows: Array<Array<unknown>> = [
    [
      'RUN',
      run.reference_key,
      `${run.audit_type.toUpperCase()} Audit`,
      run.overall_status,
      `Score ${run.audit_score}% | Risk ${run.risk_tier} | Approval ${run.approval_status}`,
      ...docTypes.map(() => ''),
      run.summary
    ],
    ...checks.map((c) => [
      'CHECK',
      c.check_key,
      c.check_label,
      c.status,
      c.variance_value || '',
      ...docTypes.map((dt) => c.values_by_doc?.[dt] ?? ''),
      c.variance_explanation
    ]),
    ...exceptions.map((e) => [
      'EXCEPTION',
      e.exception_type,
      e.title,
      `${e.severity}/${e.resolution_status}`,
      '',
      ...docTypes.map(() => ''),
      e.description
    ])
  ];

  downloadBlob(`${run.reference_key || 'audit-run'}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8');
}

export function exportRunDetailJson(payload: {
  run: AuditRun;
  documents: AuditDocumentRecord[];
  effectiveDocuments: AuditDocumentRecord[];
  checks: AuditCheck[];
  exceptions: AuditException[];
  approvals: AuditApprovalEvent[];
  gst: AuditGstRecord[];
}) {
  downloadBlob(
    `${payload.run.reference_key || 'audit-run'}.json`,
    JSON.stringify({ exported_at: new Date().toISOString(), ...payload }, null, 2),
    'application/json'
  );
}

export function exportGstRecordsCsv(records: AuditGstRecord[]) {
  const headers = [
    'filing_period',
    'return_type',
    'source_method',
    'invoice_number',
    'counterparty_gstin',
    'invoice_date',
    'taxable_value',
    'tax_amount',
    'total_value',
    'recon_status',
    'discrepancies',
    'audit_run_id',
    'created_at'
  ];
  const rows = records.map((r) => [
    r.filing_period,
    r.return_type,
    r.source_method,
    r.invoice_number,
    r.counterparty_gstin,
    r.invoice_date ?? '',
    r.taxable_value ?? '',
    r.tax_amount ?? '',
    r.total_value ?? '',
    r.recon_status,
    (r.discrepancies || []).join('; '),
    r.audit_run_id ?? '',
    r.created_at
  ]);
  downloadBlob(`p3-gst-reconciliation-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8');
}

export async function exportMasterPartiesFile(
  parties: AuditMasterParty[],
  format: 'csv' | 'xlsx',
  filterLabel = 'all'
) {
  const headers = [
    'canonical_name',
    'party_type',
    'approval_status',
    'tax_id',
    'contact_email',
    'whatsapp_phone',
    'party_code',
    'payment_terms',
    'aliases'
  ];
  const rows = parties.map((p) => [
    p.canonical_name || '',
    p.party_type || 'vendor',
    p.is_approved === false ? 'Unapproved' : 'Approved',
    p.tax_id || '',
    String(p.custom_fields?.contact_email || ''),
    String(p.custom_fields?.whatsapp_phone || ''),
    p.party_code || '',
    p.payment_terms || '',
    (p.aliases || []).join('; ')
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeFilter = filterLabel.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'all';
  if (format === 'xlsx') {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Parties');
    XLSX.writeFile(wb, `p3-parties-${safeFilter}-${stamp}.xlsx`);
    return;
  }
  downloadBlob(`p3-parties-${safeFilter}-${stamp}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8');
}

export async function exportMasterItemsFile(items: AuditMasterItem[], format: 'csv' | 'xlsx') {
  const headers = [
    'item_code',
    'canonical_name',
    'classification_code',
    'default_unit',
    'min_rate',
    'max_rate',
    'currency',
    'aliases'
  ];
  const rows = items.map((it) => [
    it.item_code || '',
    it.canonical_name || '',
    it.classification_code || '',
    it.default_unit || 'KG',
    it.min_rate ?? '',
    it.max_rate ?? '',
    it.currency || 'INR',
    (it.aliases || []).join('; ')
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'xlsx') {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Items');
    XLSX.writeFile(wb, `p3-items-${stamp}.xlsx`);
    return;
  }
  downloadBlob(`p3-items-${stamp}.csv`, toCsv(headers, rows), 'text/csv;charset=utf-8');
}
