import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseGstJsonPayload, parseGstWorkbook } from '../shared/gstParse.mjs';
import { evaluateAuditRun, normalizeQuantityUnit, tokenSimilarity, validatePlanAccess } from '../server/auditEngine.mjs';
import { extractAuditDocument } from '../server/auditOcr.mjs';
import { buildExtractionSystemPrompt, buildExtractionUserPrompt } from '../server/auditOcrPrompts.mjs';
import {
  extractJsonObjectStrict,
  normalizeDatePreservingRaw,
  parseFinancialNumber,
  validateExtractionPayload
} from '../server/auditOcrSchema.mjs';
import {
  runAuditAddTopup,
  runAuditAlertsRead,
  runAuditCorrectDocument,
  runAuditDashboard,
  runAuditDecide,
  runAuditDocumentUrl,
  runAuditExecute,
  runAuditGstDirectPull,
  runAuditGstHistory,
  runAuditGstReconcile,
  runAuditProfileSave,
  runAuditRunDetail,
  setAuditSupabaseClient
} from '../server/auditData.mjs';

function createFakeAuditSupabase(initialTables = {}) {
  const tables = structuredClone(initialTables);
  const buckets = {};
  const blobs = {};
  let nextId = 1;
  let pageUsed = 0;

  const field = (row, col) => (col.includes('->>') ? row[col.split('->>')[0]]?.[col.split('->>')[1]] : row[col]);

  function from(name) {
    tables[name] ||= [];
    const filters = [];
    let action = 'select';
    let payload;
    let isSingle = false;

    const q = {
      select: () => q,
      order: () => q,
      limit: () => q,
      or: () => q,
      single: () => ((isSingle = true), q),
      eq: (c, v) => (filters.push((r) => field(r, c) === v), q),
      insert: (rows) => ((action = 'insert'), (payload = [].concat(rows)), q),
      update: (patch) => ((action = 'update'), (payload = patch), q),
      delete: () => ((action = 'delete'), q),
      upsert: (rows, { onConflict }) => ((action = 'upsert'), (payload = { rows: [].concat(rows), onConflict }), q),
      then(resolve) {
        const match = (r) => filters.every((f) => f(r));
        let data = null;
        if (action === 'insert') {
          data = payload.map((r) => ({ id: r.id || `uuid-${nextId++}`, created_at: new Date().toISOString(), ...r }));
          tables[name].push(...data);
        } else if (action === 'update') {
          data = tables[name].filter(match);
          data.forEach((r) => Object.assign(r, payload));
        } else if (action === 'delete') {
          tables[name] = tables[name].filter((r) => !match(r));
          data = [];
        } else if (action === 'upsert') {
          for (const row of payload.rows) {
            const keys = String(payload.onConflict).split(',').map((s) => s.trim());
            const idx = tables[name].findIndex((r) => keys.every((k) => r[k] === row[k]));
            if (idx >= 0) Object.assign(tables[name][idx], row);
            else tables[name].push({ id: `uuid-${nextId++}`, ...row });
          }
          data = payload.rows;
        } else {
          data = tables[name].filter(match);
        }
        resolve({ data: isSingle ? data?.[0] || null : data, error: null });
      }
    };
    return q;
  }

  return {
    tables,
    blobs,
    from,
    storage: {
      async getBucket(id) {
        return buckets[id] ? { data: buckets[id], error: null } : { data: null, error: { message: 'Not found', statusCode: '404' } };
      },
      async createBucket(id, opts) {
        buckets[id] = { id, ...opts };
        return { data: buckets[id], error: null };
      },
      from(bucket) {
        return {
          async upload(path, buf) {
            blobs[`${bucket}/${path}`] = buf;
            return { data: { path }, error: null };
          },
          async createSignedUrl(path) {
            return { data: { signedUrl: `https://signed.local/${bucket}/${path}` }, error: null };
          }
        };
      }
    },
    async rpc(fn, args) {
      if (fn === 'consume_audit_page_credits') {
        const limit = args.p_plan_tier === 'enterprise' ? 5000 : args.p_plan_tier === 'growth' ? 500 : 0;
        if (pageUsed + args.p_pages > limit) {
          return {
            data: { allowed: false, reason: 'quota_exceeded', pool_limit: limit, pool_used: pageUsed, remaining: Math.max(limit - pageUsed, 0) },
            error: null
          };
        }
        pageUsed += args.p_pages;
        return {
          data: { allowed: true, pool_limit: limit, pool_used: pageUsed, remaining: limit - pageUsed, alert_80_pct: pageUsed / limit >= 0.8 },
          error: null
        };
      }
      return { data: { success: true }, error: null };
    }
  };
}

test('auditEngine: plan gating enforces Growth vs Enterprise flows and document types', () => {
  assert.equal(validatePlanAccess('free', 'purchase', [{ doc_type: 'invoice' }]).allowed, false);
  assert.equal(validatePlanAccess('basic', 'purchase', [{ doc_type: 'invoice' }]).allowed, false);
  assert.equal(validatePlanAccess('growth', 'purchase', [{ doc_type: 'po' }, { doc_type: 'invoice' }]).allowed, true);
  assert.equal(validatePlanAccess('growth', 'sales', [{ doc_type: 'sales_invoice' }]).allowed, false);
  assert.equal(validatePlanAccess('growth', 'purchase', [{ doc_type: 'eway_bill' }]).allowed, false);
  assert.equal(validatePlanAccess('enterprise', 'sales', [{ doc_type: 'sales_order' }, { doc_type: 'sales_invoice' }]).allowed, true);
});

test('auditEngine: normalizes company names, units, dates, and passes clean Purchase Audit', () => {
  assert.ok(tokenSimilarity('Apex Alloys Pvt. Ltd.', 'Apex Alloys Private Limited') >= 0.9);
  assert.equal(normalizeQuantityUnit(12.5, 'MT').value, 12500);

  const res = evaluateAuditRun({
    auditType: 'purchase',
    planTier: 'growth',
    profile: {
      approved_bill_to_locations: ['Unit 1 Central Office'],
      approved_ship_to_locations: ['North Hub Warehouse'],
      tolerances: { quantity_abs: 300, date_days: 1, hsn_prefix_digits: 4 }
    },
    masterParties: [{ canonical_name: 'Apex Alloys Private Limited', tax_id: '27AABCA1234F1Z5', is_approved: true }],
    documents: [
      {
        doc_type: 'po',
        source_mode: 'manual',
        extracted_header: {
          doc_number: 'PO-101',
          doc_date: '24-May-26',
          party_name: 'Apex Alloys Pvt Ltd',
          party_tax_id: '27AABCA1234F1Z5',
          quantity: 10,
          uom: 'MT',
          weight: 10,
          unit_rate: 50000,
          total_amount: 500000
        }
      },
      {
        doc_type: 'invoice',
        source_mode: 'manual',
        extracted_header: {
          doc_number: 'INV-9001',
          doc_date: '24/05/2026',
          party_name: 'Apex Alloys Private Limited',
          party_tax_id: '27AABCA1234F1Z5',
          bill_to: 'Unit 1 Central Office',
          ship_to: 'North Hub Warehouse',
          traceability_key: 'BATCH-778',
          classification_code: '721420',
          quantity: 10000,
          uom: 'KG',
          weight: 10050,
          unit_rate: 50,
          total_amount: 500000
        }
      }
    ]
  });

  // 10 MT (10,000 KG) vs 10,050 KG is within ±300 KG tolerance -> partial_match on qty, 0 critical issues
  assert.equal(res.overall_status, 'partial_match');
  assert.equal(res.p4_handoff_candidate, true);
  assert.equal(res.exceptions.length, 0);
});

test('auditEngine: flags critical GSTIN mismatch, duplicate traceability key, and out-of-range rate', () => {
  const res = evaluateAuditRun({
    auditType: 'enterprise' === 'enterprise' ? 'purchase' : 'purchase',
    planTier: 'enterprise',
    masterParties: [{ canonical_name: 'Delta Chem Ltd', tax_id: '27AABCD0001A1Z1', is_approved: true }],
    masterItems: [{ item_code: 'SOL-01', canonical_name: 'Industrial Solvent', min_rate: 90, max_rate: 110 }],
    existingTraceabilityKeys: ['LOT-DUP-99'],
    documents: [
      {
        doc_type: 'invoice',
        source_mode: 'ocr',
        ocr_confidence: 0.62,
        extracted_header: {
          doc_number: 'INV-501',
          party_name: 'Delta Chem Limited',
          party_tax_id: '27AABCD0001A1Z1',
          product_description: 'Industrial Solvent',
          traceability_key: 'LOT-DUP-99',
          quantity: 100,
          unit_rate: 145,
          total_amount: 14500
        }
      },
      {
        doc_type: 'eway_bill',
        source_mode: 'ocr',
        ocr_confidence: 0.95,
        extracted_header: {
          doc_number: 'EWB-11',
          invoice_number: 'INV-501',
          party_tax_id: '29XXXXX9999X1Z9',
          vehicle_number: 'MH01AB1234'
        }
      }
    ]
  });

  assert.equal(res.overall_status, 'critical');
  assert.equal(res.risk_tier, 'high');
  assert.equal(res.required_approval_levels, 3);
  const excTypes = new Set(res.exceptions.map((e) => e.exception_type));
  assert.ok(excTypes.has('low_ocr_confidence'));
  assert.ok(excTypes.has('duplicate_traceability_key'));
  assert.ok(excTypes.has('gst_mismatch'));
  assert.ok(excTypes.has('out_of_range_rate'));
});

test('auditEngine: diverse non-metal Sales Audit detects over-invoicing and custom pharma spec mismatch', () => {
  const res = evaluateAuditRun({
    auditType: 'sales',
    planTier: 'enterprise',
    profile: {
      tolerances: { quantity_abs: 50, date_days: 1 },
      item_schema: [
        { key: 'expiry_date', label: 'Expiry Date', data_type: 'text', comparison_mode: 'strict' },
        { key: 'purity_pct', label: 'Purity %', data_type: 'numeric', tolerance_pct: 0.5 }
      ]
    },
    documents: [
      {
        doc_type: 'sales_order',
        source_mode: 'manual',
        extracted_header: {
          doc_number: 'SO-2026-88',
          party_name: 'MedCore Pharma',
          quantity: 1000,
          uom: 'PCS',
          unit_rate: 25
        },
        custom_fields: { expiry_date: '2028-05-01', purity_pct: 99.5 }
      },
      {
        doc_type: 'sales_invoice',
        source_mode: 'manual',
        extracted_header: {
          doc_number: 'SINV-440',
          so_number: 'SO-2026-88',
          party_name: 'MedCore Pharma',
          quantity: 1200,
          uom: 'PCS',
          unit_rate: 25,
          total_amount: 30000
        },
        custom_fields: { expiry_date: '2027-11-01', purity_pct: 99.4 }
      }
    ]
  });

  assert.equal(res.overall_status, 'critical');
  assert.ok(res.exceptions.some((e) => e.exception_type === 'over_invoicing'));
  const expiryCheck = res.checks.find((c) => c.check_key === 'spec_expiry_date');
  assert.equal(expiryCheck?.status, 'mismatch');
  const purityCheck = res.checks.find((c) => c.check_key === 'spec_purity_pct');
  assert.equal(purityCheck?.status, 'partial_match');
});

test('auditOcr: extracts CSV spreadsheet rows cleanly via shared parser', async () => {
  const csv = 'invoice_number,party_name,quantity,uom,unit_rate,total_amount\nINV-77,Nordic Pack,500,KG,20,10000\n';
  const extracted = await extractAuditDocument({
    doc: {
      doc_type: 'invoice',
      source_mode: 'sheet',
      fileName: 'invoice.csv',
      mimeType: 'text/csv',
      fileBase64: Buffer.from(csv, 'utf8').toString('base64')
    }
  });
  assert.equal(extracted.extracted_header.doc_number, 'INV-77');
  assert.equal(extracted.extracted_header.party_name, 'Nordic Pack');
  assert.equal(extracted.page_count, 1);
});

test('auditData: full lifecycle execute -> append-only correction -> multi-level approval -> GST recon', async () => {
  const orgId = '11111111-1111-1111-1111-111111111111';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [
      { id: orgId, organization_name: 'Tenant Alpha', currency: 'INR', settings: { org_slug: 'alpha' } }
    ],
    audit_legal_entities: [{ id: 'le-1', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Alpha', is_default: true }],
    audit_stock_books: [{ id: 'sb-1', organisation_id: orgId, legal_entity_id: 'le-1', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      {
        id: 'prof-1',
        organisation_id: orgId,
        legal_entity_id: 'le-1',
        stock_book_id: 'sb-1',
        plan_tier: 'enterprise',
        enabled_flows: { purchase: true, sales: true },
        tolerances: { quantity_abs: 300, date_days: 1, hsn_prefix_digits: 4 },
        risk_tier_rules: { high_amount_threshold: 500000, require_note_on_high_risk: true, batch_approve_clean_known_vendor: true }
      }
    ],
    audit_document_types: [],
    audit_master_parties: [{ id: 'mp-1', organisation_id: orgId, canonical_name: 'Vendor One Pvt Ltd', tax_id: '27AAACV1111A1Z5', is_approved: true }],
    audit_master_items: [],
    audit_usage_ledger: []
  });

  setAuditSupabaseClient(fakeDb);

  // 1. Execute an audit with a mismatched GSTIN
  const execRes = await runAuditExecute({
    orgId,
    orgSlug: 'alpha',
    auditType: 'purchase',
    sourceMode: 'manual',
    referenceKey: 'PUR-REF-1',
    documents: [
      {
        doc_type: 'po',
        extracted_header: { doc_number: 'PO-1', party_name: 'Vendor One Pvt Ltd', party_tax_id: '27AAACV1111A1Z5', quantity: 1000, unit_rate: 100, total_amount: 100000 }
      },
      {
        doc_type: 'invoice',
        extracted_header: {
          doc_number: 'INV-1',
          party_name: 'Vendor One Private Limited',
          party_tax_id: '27WRONG0000A1Z5',
          traceability_key: 'BATCH-900',
          quantity: 1000,
          unit_rate: 100,
          total_amount: 100000
        }
      }
    ]
  });

  assert.equal(execRes.success, true);
  assert.equal(execRes.run.overall_status, 'critical');

  // 2. Append-only correction on the Invoice (original row preserved, new row added)
  const invDoc = execRes.documents.find((d) => d.doc_type === 'invoice');
  const corrRes = await runAuditCorrectDocument({
    orgId,
    orgSlug: 'alpha',
    runId: execRes.run.id,
    originalDocumentId: invDoc.id,
    correctedFields: { party_tax_id: '27AAACV1111A1Z5' },
    correctionReason: 'OCR misread GSTIN digit'
  });

  assert.equal(corrRes.success, true);
  assert.equal(corrRes.evaluation.overall_status, 'match');
  assert.equal(fakeDb.tables.org_alpha_audit_documents.length, 3); // 2 originals + 1 correction

  const detail = await runAuditRunDetail({ orgId, orgSlug: 'alpha', runId: execRes.run.id });
  assert.equal(detail.documents.length, 3);
  assert.equal(detail.effectiveDocuments.length, 2);

  // 3. Approve clean run -> becomes P4 handoff ready
  const approveRes = await runAuditDecide({
    orgId,
    orgSlug: 'alpha',
    runId: execRes.run.id,
    decision: 'approve',
    actor: { id: 'u1', name: 'Manager A', role: 'manager' }
  });
  assert.equal(approveRes.success, true);
  assert.equal(approveRes.results[0].approval_status, 'approved');
  assert.equal(approveRes.results[0].p4_handoff_ready, true);

  // 4. Enterprise GST Reconciliation (GSTR-2B) — also test portal aliases + history fetch
  const gstRes = await runAuditGstReconcile({
    orgId,
    orgSlug: 'alpha',
    returnType: 'GSTR-2B',
    filingPeriod: '2026-12',
    sourceMethod: 'monthly_upload',
    records: [
      { inum: 'INV-1', ctin: '27AAACV1111A1Z5', val: 100000 },
      { invoice_number: 'INV-MISSING', counterparty_gstin: '27AAACV1111A1Z5', total_value: 5000 }
    ]
  });
  assert.equal(gstRes.success, true);
  assert.equal(gstRes.summary.matched, 1);
  assert.equal(gstRes.summary.missing, 1);

  const gstHist = await runAuditGstHistory({ orgId, orgSlug: 'alpha', filingPeriod: '2026-12' });
  assert.equal(gstHist.success, true);
  assert.equal(gstHist.records.length, 2);
  assert.deepEqual(gstHist.periods, ['2026-12']);

  const dashRes = await runAuditDashboard({ orgId, orgSlug: 'alpha' });
  assert.equal(dashRes.metrics.passed_audits, 1);
});

test('auditData: stores uploaded files per org in Supabase Storage and enforces org isolation on signed URLs', async () => {
  const orgId = '22222222-2222-2222-2222-222222222222';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Beta', currency: 'INR', settings: { org_slug: 'beta' } }],
    audit_legal_entities: [{ id: 'le-b', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Beta', is_default: true }],
    audit_stock_books: [{ id: 'sb-b', organisation_id: orgId, legal_entity_id: 'le-b', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      {
        id: 'prof-b',
        organisation_id: orgId,
        legal_entity_id: 'le-b',
        stock_book_id: 'sb-b',
        plan_tier: 'growth',
        enabled_flows: { purchase: true, sales: false }
      }
    ],
    audit_document_types: [],
    audit_master_parties: [],
    audit_master_items: [],
    audit_usage_ledger: []
  });

  setAuditSupabaseClient(fakeDb);

  const csv = 'invoice_number,party_name,quantity,uom,unit_rate,total_amount\nINV-900,Beta Supply,100,KG,50,5000\n';
  const execRes = await runAuditExecute({
    orgId,
    orgSlug: 'beta',
    auditType: 'purchase',
    sourceMode: 'sheet',
    referenceKey: 'PUR-BETA-1',
    documents: [
      {
        doc_type: 'invoice',
        source_mode: 'sheet',
        fileName: 'beta_invoice.csv',
        mimeType: 'text/csv',
        fileBase64: Buffer.from(csv, 'utf8').toString('base64')
      }
    ]
  });

  assert.equal(execRes.success, true);
  const storedDoc = execRes.documents[0];
  assert.ok(storedDoc.storage_path.startsWith('org_beta/purchase/'));
  assert.ok(storedDoc.storage_path.endsWith('beta_invoice.csv'));
  assert.ok(fakeDb.blobs[`audit-documents/${storedDoc.storage_path}`]);

  const urlOk = await runAuditDocumentUrl({ orgId, orgSlug: 'beta', storagePath: storedDoc.storage_path });
  assert.equal(urlOk.success, true);
  assert.ok(urlOk.signedUrl.includes(storedDoc.storage_path));

  const urlCrossOrg = await runAuditDocumentUrl({ orgId, orgSlug: 'beta', storagePath: 'org_other/purchase/secret.pdf' });
  assert.equal(urlCrossOrg.success, false);
});

test('auditOcrPrompts & auditOcrSchema: modular prompt separation, Indian currency/negative/zero parsing, and raw date preservation', () => {
  const sysPrompt = buildExtractionSystemPrompt({ docType: 'credit_note', auditType: 'purchase' });
  assert.ok(sysPrompt.includes('NEVER evaluate compliance, approve/reject documents'));
  assert.ok(sysPrompt.includes('Credit Note'));
  assert.ok(sysPrompt.includes('GSTIN'));

  const userPrompt = buildExtractionUserPrompt({
    docType: 'invoice',
    docTypeLabel: 'Purchase Tax Invoice',
    auditType: 'purchase',
    fieldSchema: [{ key: 'eway_bill_number', label: 'E-Way Bill No.', data_type: 'text', required: true }],
    itemSchema: [{ key: 'batch_grade', label: 'Batch Grade', data_type: 'text' }],
    rawText: 'Invoice # INV-77\nTotal ₹1,25,450.50',
    pageCountHint: 2
  });
  assert.ok(userPrompt.includes('eway_bill_number'));
  assert.ok(userPrompt.includes('batch_grade'));
  assert.ok(userPrompt.includes('Estimated Page Count: 2'));

  // Numeric precision rules: Indian commas, credit-note negatives, zero vs null
  assert.equal(parseFinancialNumber('₹1,25,450.50'), 125450.5);
  assert.equal(parseFinancialNumber('(1,500.00)'), -1500);
  assert.equal(parseFinancialNumber('-250.25'), -250.25);
  assert.equal(parseFinancialNumber(0), 0);
  assert.equal(parseFinancialNumber('0'), 0);
  assert.equal(parseFinancialNumber('N/A'), null);
  assert.equal(parseFinancialNumber(''), null);

  // Date normalization preserves raw string separately
  const dt = normalizeDatePreservingRaw('24-May-26');
  assert.equal(dt.normalized, '2026-05-24');
  assert.equal(dt.raw, '24-May-26');

  // Invalid root fails schema validation
  assert.equal(validateExtractionPayload({ line_items: 'bad' }).valid, false);
});

test('auditOcr: handles controlled JSON repair retry, multi-page GST breakup, and surfaces unreadable evidence diagnostics', async () => {
  let callCount = 0;
  const mockFetch = async () => {
    callCount++;
    if (callCount === 1) {
      // First attempt returns malformed JSON (unclosed object) to trigger repair pass
      return {
        ok: true,
        status: 200,
        async json() {
          return { content: [{ type: 'text', text: '{"header": {"document_number": "INV-888"' }] };
        }
      };
    }
    // Second attempt (controlled repair pass) returns valid enterprise payload
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                document_metadata: {
                  detected_document_type: 'tax_invoice',
                  detected_document_subtype: 'b2b_gst_invoice',
                  document_language: 'en-IN',
                  page_count: 2,
                  multiple_documents_detected: false
                },
                ocr_confidence: 0.84,
                confidence: {
                  overall_confidence: 0.84,
                  field_confidence: { document_number: 0.96, supplier_gstin: 0.42 },
                  line_item_confidence: 0.88
                },
                header: {
                  document_number: 'INV-888',
                  document_date: '24-May-26',
                  supplier_name: 'Kaveri Industrial Controls Pvt Ltd',
                  supplier_gstin: null,
                  currency: 'INR'
                },
                financial_summary: {
                  total_taxable_value: '1,00,000.00',
                  total_cgst: '9,000.00',
                  total_sgst: '9,000.00',
                  round_off: 0,
                  grand_total: '1,18,000.00'
                },
                line_items: [
                  { line_number: 1, item_description: 'Control Valve V1', hsn_sac: '8481', quantity: 10, unit: 'PCS', unit_price: 5000, taxable_value: 50000, tax_rate: 18, cgst: 4500, sgst: 4500, total_amount: 59000, page: 1 },
                  { line_number: 2, item_description: 'Pressure Sensor S2', hsn_sac: '9026', quantity: 5, unit: 'PCS', unit_price: 10000, taxable_value: 50000, tax_rate: 18, cgst: 4500, sgst: 4500, total_amount: 59000, page: 2 }
                ],
                custom_fields: { warranty_months: 24 },
                field_evidence: {
                  document_number: { value: 'INV-888', raw_value: 'INV-888', confidence: 0.96, page: 1, source_snippet: 'Invoice No: INV-888', status: 'extracted' },
                  supplier_gstin: { value: null, raw_value: '27AA*** (smudged)', confidence: 0.25, page: 1, source_snippet: 'GSTIN: [smudged stamp]', status: 'unreadable' }
                },
                diagnostics: {
                  missing_fields: [],
                  unreadable_fields: ['supplier_gstin'],
                  ambiguous_fields: [],
                  conflicting_values: [],
                  extraction_warnings: []
                }
              })
            }
          ]
        };
      }
    };
  };

  const extracted = await extractAuditDocument({
    anthropicKey: 'sk-ant-test-key',
    auditType: 'purchase',
    docTypeLabel: 'Purchase Tax Invoice',
    doc: {
      doc_type: 'invoice',
      source_mode: 'ocr',
      fileName: 'inv_888.pdf',
      mimeType: 'application/pdf',
      rawText: 'Invoice No: INV-888',
      page_count: 2
    },
    fetchFn: mockFetch
  });

  assert.equal(callCount, 2); // initial + 1 controlled repair call
  assert.equal(extracted.extracted_header.doc_number, 'INV-888');
  assert.equal(extracted.extracted_header.doc_date, '2026-05-24');
  assert.equal(extracted.extracted_header.doc_date_raw, '24-May-26');
  assert.equal(extracted.extracted_header.taxable_amount, 100000);
  assert.equal(extracted.extracted_header.tax_amount, 18000);
  assert.equal(extracted.extracted_header.total_amount, 118000);
  assert.equal(extracted.extracted_header.round_off, 0);
  assert.equal(extracted.line_items.length, 2);
  assert.equal(extracted.custom_fields.warranty_months, 24);
  assert.ok(extracted.source_data.diagnostics.extraction_warnings.some((w) => w.includes('repair')));

  // Layer 3 surfaces unreadable field diagnostic as warning exception
  const auditRes = evaluateAuditRun({
    auditType: 'purchase',
    planTier: 'enterprise',
    documents: [extracted]
  });
  assert.ok(auditRes.exceptions.some((e) => e.exception_type === 'low_ocr_confidence' && e.description.includes('supplier_gstin')));

  // Never silently convert completely unrecoverable JSON into fake success
  const brokenFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { content: [{ type: 'text', text: 'not valid json at all' }] };
    }
  });
  await assert.rejects(
    () =>
      extractAuditDocument({
        anthropicKey: 'sk-ant-test-key',
        doc: { doc_type: 'invoice', source_mode: 'ocr', rawText: 'corrupt' },
        fetchFn: brokenFetch
      }),
    /schema validation after repair/
  );
});

test('auditOcrSchema: safely recovers unescaped internal quotes and trailing commas in JSON', () => {
  const broken = '{"header": {"document_number": "INV-1", "product_description": "4" NB "Heavy" Pipe", "bill_to": "Plot 5,\nMain Rd",}, "line_items": [{"item_description": "2" Elbow",},]}';
  const parsed = extractJsonObjectStrict(broken);
  assert.equal(parsed.header.document_number, 'INV-1');
  assert.equal(parsed.header.product_description, '4" NB "Heavy" Pipe');
  assert.equal(parsed.line_items[0].item_description, '2" Elbow');
});

test('auditOcr: bumps retry max_tokens to 8192 on truncation and reports clear error if 8192 is exceeded', async () => {
  const seenMaxTokens = [];
  const retrySuccessFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    seenMaxTokens.push(body.max_tokens);
    if (seenMaxTokens.length === 1) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"header":{"document_number":"INV-BIG"' }] };
        }
      };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '{"header":{"document_number":"INV-BIG"},"line_items":[]}' }]
        };
      }
    };
  };

  const okRes = await extractAuditDocument({
    anthropicKey: 'sk-ant-test-key',
    doc: { doc_type: 'invoice', source_mode: 'ocr', rawText: 'big invoice' },
    fetchFn: retrySuccessFetch
  });
  assert.deepEqual(seenMaxTokens, [4096, 8192]);
  assert.equal(okRes.extracted_header.doc_number, 'INV-BIG');

  const alwaysTruncatedFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"header":{"document_number":"INV-HUGE"' }] };
    }
  });
  await assert.rejects(
    () =>
      extractAuditDocument({
        anthropicKey: 'sk-ant-test-key',
        doc: { doc_type: 'invoice', source_mode: 'ocr', rawText: 'huge invoice' },
        fetchFn: alwaysTruncatedFetch
      }),
    /exceeded maximum output token limit \(8192\)/
  );
});

test('auditData: edit and delete master parties, master items, and custom doc types', async () => {
  const orgId = '33333333-3333-3333-3333-333333333333';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Gamma', currency: 'INR', settings: { org_slug: 'gamma' } }],
    audit_legal_entities: [{ id: 'le-g', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Gamma', is_default: true }],
    audit_stock_books: [{ id: 'sb-g', organisation_id: orgId, legal_entity_id: 'le-g', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      { id: 'prof-g', organisation_id: orgId, legal_entity_id: 'le-g', stock_book_id: 'sb-g', plan_tier: 'enterprise', enabled_flows: { purchase: true, sales: true } }
    ],
    audit_document_types: [
      { id: 'dt-custom-1', organisation_id: orgId, code: 'custom_lab_cert', display_name: 'Lab Cert', flow: 'purchase', min_plan: 'growth', is_system: false, is_active: true }
    ],
    audit_master_parties: [
      { id: 'mp-g1', organisation_id: orgId, party_type: 'vendor', canonical_name: 'Old Party Name', tax_id: '27AAA0000A1Z1', is_approved: true }
    ],
    audit_master_items: [
      { id: 'mi-g1', organisation_id: orgId, item_code: 'SKU-1', canonical_name: 'Old Item', min_rate: 10, max_rate: 20 }
    ],
    audit_usage_ledger: []
  });

  setAuditSupabaseClient(fakeDb);

  // Edit party + item
  const editRes = await runAuditProfileSave({
    orgId,
    orgSlug: 'gamma',
    masterParties: [{ id: 'mp-g1', party_type: 'vendor', canonical_name: 'Updated Party Name', tax_id: '27AAA0000A1Z2' }],
    masterItems: [{ id: 'mi-g1', item_code: 'SKU-1', canonical_name: 'Updated Item', min_rate: 15, max_rate: 30 }]
  });
  assert.equal(editRes.success, true);
  assert.equal(fakeDb.tables.audit_master_parties.length, 1);
  assert.equal(fakeDb.tables.audit_master_parties[0].canonical_name, 'Updated Party Name');
  assert.equal(fakeDb.tables.audit_master_items[0].max_rate, 30);

  // Delete party + item + custom doc type
  const delRes = await runAuditProfileSave({
    orgId,
    orgSlug: 'gamma',
    deleteMasterPartyIds: ['mp-g1'],
    deleteMasterItemIds: ['mi-g1'],
    deleteCustomDocTypeIds: ['dt-custom-1']
  });
  assert.equal(delRes.success, true);
  assert.equal(fakeDb.tables.audit_master_parties.length, 0);
  assert.equal(fakeDb.tables.audit_master_items.length, 0);
  assert.equal(fakeDb.tables.audit_document_types.length, 0);
});

test('parseGstWorkbook parses multi-sheet official Form GSTR-2B workbooks and reconciles with audit runs', async () => {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Read me metadata
  const readMe = XLSX.utils.aoa_to_sheet([
    ['Goods and Services Tax - Form GSTR-2B'],
    [''],
    ['Financial Year', '', '2026-27'],
    ['Tax Period', '', 'Nov, 2026-Nov, 2026'],
    ['GSTIN', '', '27ABCDE1234F1Z5'],
    ['Legal Name', '', 'Test Buyer Manufacturing LLP']
  ]);
  XLSX.utils.book_append_sheet(wb, readMe, 'Read me');

  // Sheet 2: ITC Available summary (should be skipped)
  const itcAvail = XLSX.utils.aoa_to_sheet([
    ['ITC Available Summary'],
    ['Heading', 'Integrated Tax', 'Central Tax'],
    ['All other ITC', 1000, 500]
  ]);
  XLSX.utils.book_append_sheet(wb, itcAvail, 'ITC Available');

  // Sheet 3: B2B with 4 banner rows + 2-row merged header (Rows 5-6) + Data
  const b2b = XLSX.utils.aoa_to_sheet([
    ['GSTR-2B - B2B Invoices'],
    [''],
    [''],
    [''],
    ['GSTIN of supplier', 'Trade/Legal name', 'Invoice Details', '', '', '', 'Place of supply', 'Supply Attract Reverse Charge', 'Taxable Value (₹)', 'Tax Amount', '', '', '', 'GSTR-1/1A/IFF/GSTR-5 Period'],
    ['', '', 'Invoice number', 'Invoice type', 'Invoice Date', 'Invoice Value(₹)', '', '', '', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)', ''],
    ['08AACCN6194P1ZP', 'Carrier Alpha', 'INV-2B-001', 'Regular', '11-11-2026', '10243.00', '27-MAHARASHTRA', 'N', '8344.00', '418.00', '0.00', '0.00', '0.00', '112026'],
    ['27AAACB3222E1ZB', 'Supplier Beta', 'MK/02016/26-27', 'Regular', '14-11-2026', '57152.00', '27-MAHARASHTRA', 'N', '48434.00', '0.00', '4359.00', '4359.00', '0.00', '112026'],
    ['Total', '', '', '', '', '67395.00', '', '', '56778.00', '418.00', '4359.00', '4359.00', '0.00', '']
  ]);
  XLSX.utils.book_append_sheet(wb, b2b, 'B2B');

  // Sheet 4: B2BA with Original Details vs Revised Details
  const b2ba = XLSX.utils.aoa_to_sheet([
    ['GSTR-2B - B2BA Amended'],
    [''],
    ['Original Details', '', 'Revised Details', '', '', '', 'Taxable Value (₹)', 'Tax Amount', '', '', ''],
    ['Invoice number', 'Invoice Date', 'GSTIN of supplier', 'Invoice number', 'Invoice Date', 'Invoice Value(₹)', '', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)'],
    ['OLD-001', '01-10-2026', '27AAA0000A1Z9', 'REV-002', '05-11-2026', '11800.00', '10000.00', '1800.00', '0.00', '0.00', '0.00']
  ]);
  XLSX.utils.book_append_sheet(wb, b2ba, 'B2BA');

  // Sheet 5: B2B-CDNR Credit/Debit Notes
  const cdnr = XLSX.utils.aoa_to_sheet([
    ['Credit/Debit Notes'],
    ['GSTIN of supplier', 'Trade/Legal name', 'Credit note/Debit note details', '', '', '', '', 'Taxable Value (₹)', 'Tax Amount', '', '', ''],
    ['', '', 'Note number', 'Note type', 'Note Supply type', 'Note date', 'Note Value (₹)', '', 'Integrated Tax(₹)', 'Central Tax(₹)', 'State/UT Tax(₹)', 'Cess(₹)'],
    ['27AAACB3222E1ZB', 'Supplier Beta', 'CN-001', 'Credit note', 'Regular', '20-11-2026', '1180.00', '1000.00', '0.00', '90.00', '90.00', '0.00']
  ]);
  XLSX.utils.book_append_sheet(wb, cdnr, 'B2B-CDNR');

  // Sheet 6: Rejected sheet (must be skipped)
  const rejected = XLSX.utils.aoa_to_sheet([
    ['GSTIN of supplier', 'Invoice number', 'Invoice Value(₹)'],
    ['27REJECTED000Z1', 'REJ-999', '9999']
  ]);
  XLSX.utils.book_append_sheet(wb, rejected, 'B2B(Rejected)');

  const parsed = parseGstWorkbook(XLSX, wb);
  assert.equal(parsed.filingPeriod, '2026-11');
  assert.equal(parsed.recipientGstin, '27ABCDE1234F1Z5');
  assert.equal(parsed.records.length, 4);
  assert.deepEqual(parsed.sheetsUsed, ['B2B (2)', 'B2BA (1)', 'B2B-CDNR (1)']);

  const first = parsed.records[0];
  assert.equal(first.invoice_number, 'INV-2B-001');
  assert.equal(first.counterparty_gstin, '08AACCN6194P1ZP');
  assert.equal(first.taxable_value, 8344);
  assert.equal(first.tax_amount, 418);
  assert.equal(first.total_value, 10243);

  const second = parsed.records[1];
  assert.equal(second.invoice_number, 'MK/02016/26-27');
  assert.equal(second.tax_amount, 8718);

  const amended = parsed.records[2];
  assert.equal(amended.invoice_number, 'REV-002');
  assert.equal(amended.counterparty_gstin, '27AAA0000A1Z9');

  const note = parsed.records[3];
  assert.equal(note.invoice_number, 'CN-001');
  assert.equal(note.tax_amount, 180);

  // Also test portal JSON cdnr support
  const jsonRes = parseGstJsonPayload({
    data: {
      rtnprd: '112026',
      gstin: '27ABCDE1234F1Z5',
      docdata: {
        b2b: [
          {
            ctin: '08AACCN6194P1ZP',
            inv: [{ inum: 'INV-2B-001', dt: '11-11-2026', val: 10243, itms: [{ txval: 8344, igst: 418, cgst: 0, sgst: 0, cess: 0 }] }]
          }
        ]
      }
    }
  });
  assert.equal(jsonRes.filingPeriod, '2026-11');
  assert.equal(jsonRes.records.length, 1);

  // Reconcile parsed workbook rows against a real purchase audit run in DB
  const orgId = '44444444-4444-4444-4444-444444444444';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Delta', currency: 'INR', settings: { org_slug: 'delta' } }],
    audit_legal_entities: [{ id: 'le-d', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Delta', is_default: true }],
    audit_stock_books: [{ id: 'sb-d', organisation_id: orgId, legal_entity_id: 'le-d', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      { id: 'prof-d', organisation_id: orgId, legal_entity_id: 'le-d', stock_book_id: 'sb-d', plan_tier: 'enterprise', enabled_flows: { purchase: true, sales: true } }
    ],
    org_delta_audit_runs: [
      {
        id: 'run-gst-2b-1',
        organisation_id: orgId,
        flow: 'purchase',
        reference_number: 'MK/02016/26-27',
        counterparty_name: 'Supplier Beta',
        counterparty_tax_id: '27AAACB3222E1ZB',
        doc_date: '2026-11-14',
        currency: 'INR',
        subtotal_amount: 48434,
        tax_amount: 8718,
        total_amount: 57152,
        status: 'matched'
      }
    ],
    org_delta_audit_documents: [
      {
        id: 'doc-gst-2b-1',
        organisation_id: orgId,
        audit_run_id: 'run-gst-2b-1',
        doc_type: 'invoice',
        doc_number: 'MK/02016/26-27',
        party_name: 'Supplier Beta',
        party_tax_id: '27AAACB3222E1ZB',
        doc_date: '2026-11-14',
        currency: 'INR',
        subtotal_amount: 48434,
        tax_amount: 8718,
        total_amount: 57152,
        version: 1
      }
    ],
    org_delta_audit_gst: []
  });
  setAuditSupabaseClient(fakeDb);

  const recon = await runAuditGstReconcile({
    orgId,
    orgSlug: 'delta',
    returnType: 'GSTR-2B',
    filingPeriod: parsed.filingPeriod,
    sourceMethod: 'monthly_upload',
    records: parsed.records
  });
  assert.equal(recon.summary.total, 4);
  assert.equal(recon.summary.matched, 1);
  assert.equal(recon.summary.missing, 3);
});

test('runAuditExecute auto-generates serial PUR-XX / SALES-XX reference keys and stores extracted keys with duplicate checks', async () => {
  const orgId = '55555555-5555-5555-5555-555555555555';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Epsilon', currency: 'INR', settings: { org_slug: 'epsilon' } }],
    audit_legal_entities: [{ id: 'le-e', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Epsilon', is_default: true }],
    audit_stock_books: [{ id: 'sb-e', organisation_id: orgId, legal_entity_id: 'le-e', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      { id: 'prof-e', organisation_id: orgId, legal_entity_id: 'le-e', stock_book_id: 'sb-e', plan_tier: 'enterprise', enabled_flows: { purchase: true, sales: true } }
    ],
    audit_document_types: [],
    audit_master_parties: [],
    audit_master_items: [],
    audit_usage_ledger: [],
    org_epsilon_audit_runs: [],
    org_epsilon_audit_documents: [],
    org_epsilon_audit_checks: [],
    org_epsilon_audit_exceptions: [],
    org_epsilon_audit_approvals: []
  });
  setAuditSupabaseClient(fakeDb);

  const res1 = await runAuditExecute({
    orgId,
    orgSlug: 'epsilon',
    auditType: 'purchase',
    sourceMode: 'manual',
    referenceKey: '',
    documents: [
      {
        doc_type: 'po',
        source_mode: 'manual',
        extracted_header: { doc_number: 'PO-AUTO-101', party_name: 'Vendor X', quantity: 10, total_amount: 1000 }
      },
      {
        doc_type: 'invoice',
        source_mode: 'manual',
        extracted_header: { doc_number: 'INV-AUTO-999', party_name: 'Vendor X', quantity: 10, total_amount: 1000 }
      }
    ]
  });

  assert.equal(res1.success, true);
  assert.equal(res1.run.reference_key, 'PUR-01');
  assert.equal(res1.run.metadata.extracted_reference_key, 'INV-AUTO-999');
  assert.equal(res1.run.metadata.is_duplicate_extracted_key, false);

  // Second purchase run increments to PUR-02 and flags duplicate extracted key INV-AUTO-999
  const res2 = await runAuditExecute({
    orgId,
    orgSlug: 'epsilon',
    auditType: 'purchase',
    sourceMode: 'manual',
    referenceKey: '',
    documents: [
      {
        doc_type: 'invoice',
        source_mode: 'manual',
        extracted_header: { doc_number: 'INV-AUTO-999', party_name: 'Vendor X', quantity: 10, total_amount: 1000 }
      }
    ]
  });

  assert.equal(res2.success, true);
  assert.equal(res2.run.reference_key, 'PUR-02');
  assert.equal(res2.run.metadata.extracted_reference_key, 'INV-AUTO-999');
  assert.equal(res2.run.metadata.is_duplicate_extracted_key, true);
  assert.equal(res2.exceptions.some((e) => e.severity === 'critical'), true);

  // Sales audit starts its own serial SALES-01 and stores extracted sales invoice number
  const res3 = await runAuditExecute({
    orgId,
    orgSlug: 'epsilon',
    auditType: 'sales',
    sourceMode: 'manual',
    referenceKey: '',
    documents: [
      {
        doc_type: 'sales_invoice',
        source_mode: 'manual',
        extracted_header: { doc_number: 'SINV-101', party_name: 'Buyer Y', quantity: 5, total_amount: 500 }
      }
    ]
  });
  assert.equal(res3.success, true);
  assert.equal(res3.run.reference_key, 'SALES-01');
  assert.equal(res3.run.metadata.extracted_reference_key, 'SINV-101');
});

test('auditData: 80% quota alert, top-up pack ceiling, internal alerts read, and decision validation', async () => {
  const orgId = '66666666-6666-6666-6666-666666666666';
  const period = new Date().toISOString().slice(0, 7);
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Zeta', currency: 'INR', settings: { org_slug: 'zeta' } }],
    audit_legal_entities: [{ id: 'le-z', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Zeta', is_default: true }],
    audit_stock_books: [{ id: 'sb-z', organisation_id: orgId, legal_entity_id: 'le-z', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      {
        id: 'prof-z',
        organisation_id: orgId,
        legal_entity_id: 'le-z',
        stock_book_id: 'sb-z',
        plan_tier: 'growth',
        enabled_flows: { purchase: true, sales: false },
        settings: { topup_ceiling_pages: 1000 }
      }
    ],
    audit_document_types: [],
    audit_master_parties: [],
    audit_master_items: [],
    audit_usage_ledger: [
      {
        id: 'led-z1',
        organisation_id: orgId,
        product_code: 'P3',
        entry_type: 'page_consumption',
        billing_period: period,
        pages_delta: -420,
        pool_limit: 500,
        is_topup: false
      }
    ],
    org_zeta_audit_runs: [],
    org_zeta_audit_documents: [],
    org_zeta_audit_checks: [],
    org_zeta_audit_exceptions: [],
    org_zeta_audit_approvals: []
  });
  setAuditSupabaseClient(fakeDb);

  // Dashboard reflects 80%+ alert (420/500 = 84%)
  const dash1 = await runAuditDashboard({ orgId, orgSlug: 'zeta' });
  assert.equal(dash1.success, true);
  assert.equal(dash1.quota.alert_80_pct, true);
  assert.equal(dash1.quota.usage_pct, 84);
  assert.equal(dash1.quota.topup_ceiling_pages, 1000);

  // Unpaid top-up request without payment proof or billing secret is rejected cleanly
  const topUnpaid = await runAuditAddTopup({ orgId, orgSlug: 'zeta', pages: 500 });
  assert.equal(topUnpaid.success, false);
  assert.match(topUnpaid.error, /Payment verification required/i);

  // Add +500 top-up pack with verified payment proof succeeds and queues top-up alert
  const top1 = await runAuditAddTopup({
    orgId,
    orgSlug: 'zeta',
    pages: 500,
    paymentVerified: true,
    paymentReference: 'pay_test_1234'
  });
  assert.equal(top1.success, true);
  assert.equal(top1.quota.topup_remaining, 500);
  assert.equal(top1.quota.remaining, 580);
  assert.equal(top1.alerts.some((a) => a.alert_type === 'topup' && !a.read), true);

  // Exceeding admin top-up ceiling (500 + 600 > 1000) is blocked cleanly
  const topFail = await runAuditAddTopup({
    orgId,
    orgSlug: 'zeta',
    pages: 600,
    paymentVerified: true,
    paymentReference: 'pay_test_5678'
  });
  assert.equal(topFail.success, false);
  assert.match(topFail.error, /ceiling exceeded/i);

  // Mark alerts read
  const readRes = await runAuditAlertsRead({ orgId, orgSlug: 'zeta', markAll: true });
  assert.equal(readRes.success, true);
  assert.equal(readRes.alerts.every((a) => a.read === true), true);

  // request_correction is no longer accepted by runAuditDecide
  const decFail = await runAuditDecide({
    orgId,
    orgSlug: 'zeta',
    runId: 'missing-run',
    decision: 'request_correction'
  });
  assert.equal(decFail.success, false);
  assert.match(decFail.error, /approve or reject/i);
});

test('runAuditGstDirectPull validates permissions/GSP config and reconciles live GSP payload', async () => {
  const orgId = '77777777-7777-7777-7777-777777777777';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Eta', currency: 'INR', settings: { org_slug: 'eta' } }],
    audit_legal_entities: [{ id: 'le-eta', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Eta', is_default: true }],
    audit_stock_books: [{ id: 'sb-eta', organisation_id: orgId, legal_entity_id: 'le-eta', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      {
        id: 'prof-eta',
        organisation_id: orgId,
        legal_entity_id: 'le-eta',
        stock_book_id: 'sb-eta',
        plan_tier: 'enterprise',
        enabled_flows: { purchase: true, sales: true },
        gst_config: { enabled: true, gstin: '27ABCDE1234F1Z5', direct_pull_permitted: false, gsp_endpoint_url: '' }
      }
    ],
    org_eta_audit_documents: [
      {
        id: 'doc-eta-1',
        organisation_id: orgId,
        audit_run_id: 'run-eta-1',
        doc_type: 'invoice',
        doc_number: 'GSP-INV-77',
        party_tax_id: '27AAA0000A1Z9',
        total_amount: 11800,
        version: 1
      }
    ],
    org_eta_audit_gst: []
  });
  setAuditSupabaseClient(fakeDb);

  // Disabled direct_pull_permitted fails cleanly
  const blocked = await runAuditGstDirectPull({ orgId, orgSlug: 'eta', returnType: 'GSTR-2B', filingPeriod: '2026-11' });
  assert.equal(blocked.success, false);
  assert.match(blocked.error, /not enabled/i);

  // Enable direct pull without platform server env URL -> honest config error
  fakeDb.tables.audit_profiles[0].gst_config.direct_pull_permitted = true;
  const prevGspUrl = process.env.GST_GSP_API_URL;
  delete process.env.GST_GSP_API_URL;
  try {
    const noUrl = await runAuditGstDirectPull({ orgId, orgSlug: 'eta', returnType: 'GSTR-2B', filingPeriod: '2026-11' });
    assert.equal(noUrl.success, false);
    assert.match(noUrl.error, /GST_GSP_API_URL not configured/i);

    // Server-side GSP endpoint + mocked GSP response succeeds & matches run-eta-1
    process.env.GST_GSP_API_URL = 'https://gsp.example.test/pull';
    const pulled = await runAuditGstDirectPull({
      orgId,
      orgSlug: 'eta',
      returnType: 'GSTR-2B',
      filingPeriod: '2026-11',
      fetchFn: async () => ({
        ok: true,
        json: async () => ({
          data: {
            rtnprd: '112026',
            gstin: '27ABCDE1234F1Z5',
            docdata: {
              b2b: [
                {
                  ctin: '27AAA0000A1Z9',
                  inv: [{ inum: 'GSP-INV-77', dt: '15-11-2026', val: 11800, itms: [{ txval: 10000, igst: 1800 }] }]
                }
              ]
            }
          }
        })
      })
    });
    assert.equal(pulled.success, true);
    assert.equal(pulled.summary.total, 1);
    assert.equal(pulled.summary.matched, 1);
    assert.equal(pulled.records[0].source_method, 'direct_pull');
  } finally {
    if (prevGspUrl === undefined) delete process.env.GST_GSP_API_URL;
    else process.env.GST_GSP_API_URL = prevGspUrl;
  }
});

test('runAuditExecute returns structured failure message when document extraction fails', async () => {
  const orgId = '88888888-8888-8888-8888-888888888888';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Theta', currency: 'INR', settings: { org_slug: 'theta' } }],
    audit_legal_entities: [{ id: 'le-t', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Theta', is_default: true }],
    audit_stock_books: [{ id: 'sb-t', organisation_id: orgId, legal_entity_id: 'le-t', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      { id: 'prof-t', organisation_id: orgId, legal_entity_id: 'le-t', stock_book_id: 'sb-t', plan_tier: 'enterprise', enabled_flows: { purchase: true, sales: true } }
    ],
    audit_document_types: [],
    audit_master_parties: [],
    audit_master_items: [],
    audit_usage_ledger: [],
    org_theta_audit_documents: []
  });
  setAuditSupabaseClient(fakeDb);

  const res = await runAuditExecute({
    orgId,
    orgSlug: 'theta',
    auditType: 'purchase',
    sourceMode: 'ocr',
    anthropicKey: '',
    documents: [{ doc_type: 'invoice', source_mode: 'ocr', rawText: 'Sample unreadable scan without key' }]
  });
  assert.equal(res.success, false);
  assert.match(res.error, /invoice/i);
});

test('runAuditExecute and callAnthropicOcr honor AbortSignal to cancel mid-extraction without consuming quota or saving runs', async () => {
  const orgId = '99999999-9999-9999-9999-999999999999';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Iota', currency: 'INR', settings: { org_slug: 'iota' } }],
    audit_legal_entities: [{ id: 'le-i', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Iota', is_default: true }],
    audit_stock_books: [{ id: 'sb-i', organisation_id: orgId, legal_entity_id: 'le-i', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      { id: 'prof-i', organisation_id: orgId, legal_entity_id: 'le-i', stock_book_id: 'sb-i', plan_tier: 'enterprise', enabled_flows: { purchase: true, sales: true } }
    ],
    audit_document_types: [],
    audit_master_parties: [],
    audit_master_items: [],
    audit_usage_ledger: [],
    org_iota_audit_runs: [],
    org_iota_audit_documents: []
  });
  setAuditSupabaseClient(fakeDb);

  const ac = new AbortController();
  ac.abort();
  const res = await runAuditExecute(
    {
      orgId,
      orgSlug: 'iota',
      auditType: 'purchase',
      sourceMode: 'manual',
      documents: [{ doc_type: 'invoice', source_mode: 'manual', extracted_header: { doc_number: 'INV-CANCEL-1' } }]
    },
    { signal: ac.signal }
  );

  assert.equal(res.success, false);
  assert.equal(res.cancelled, true);
  assert.equal(fakeDb.tables.org_iota_audit_runs.length, 0);
  assert.equal(fakeDb.tables.audit_usage_ledger.length, 0);
});

test('concurrent runAuditExecute calls serialize persist lock to catch duplicate keys, bump serial refs, and preserve all internal alerts', async () => {
  const orgId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const fakeDb = createFakeAuditSupabase({
    crr_organizations: [{ id: orgId, organization_name: 'Tenant Kappa', currency: 'INR', settings: { org_slug: 'kappa' } }],
    audit_legal_entities: [{ id: 'le-k', organisation_id: orgId, entity_code: 'PRIMARY', legal_name: 'Tenant Kappa', is_default: true }],
    audit_stock_books: [{ id: 'sb-k', organisation_id: orgId, legal_entity_id: 'le-k', book_code: 'MAIN', is_default: true }],
    audit_profiles: [
      { id: 'prof-k', organisation_id: orgId, legal_entity_id: 'le-k', stock_book_id: 'sb-k', plan_tier: 'enterprise', enabled_flows: { purchase: true, sales: true }, settings: {} }
    ],
    audit_document_types: [],
    audit_master_parties: [],
    audit_master_items: [],
    audit_usage_ledger: [],
    org_kappa_audit_runs: [],
    org_kappa_audit_documents: [],
    org_kappa_audit_checks: [],
    org_kappa_audit_exceptions: [],
    org_kappa_audit_approvals: []
  });
  setAuditSupabaseClient(fakeDb);

  const [r1, r2] = await Promise.all([
    runAuditExecute({
      orgId,
      orgSlug: 'kappa',
      auditType: 'purchase',
      sourceMode: 'manual',
      referenceKey: 'PUR-01',
      documents: [{ doc_type: 'invoice', source_mode: 'manual', extracted_header: { doc_number: 'INV-RACE-500', party_name: 'Vendor K', quantity: 10, total_amount: 600000 } }]
    }),
    runAuditExecute({
      orgId,
      orgSlug: 'kappa',
      auditType: 'purchase',
      sourceMode: 'manual',
      referenceKey: 'PUR-01',
      documents: [{ doc_type: 'invoice', source_mode: 'manual', extracted_header: { doc_number: 'INV-RACE-500', party_name: 'Vendor K', quantity: 10, total_amount: 600000 } }]
    })
  ]);

  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  const refs = [r1.run.reference_key, r2.run.reference_key].sort();
  assert.deepEqual(refs, ['PUR-01', 'PUR-02']);

  // Exactly one of the two simultaneous runs catches the duplicate extracted key INV-RACE-500
  const dupFlags = [r1.run.metadata.is_duplicate_extracted_key, r2.run.metadata.is_duplicate_extracted_key].sort();
  assert.deepEqual(dupFlags, [false, true]);

  // Internal alerts from both concurrent runs are preserved in profile settings without overwrite
  const savedAlerts = fakeDb.tables.audit_profiles[0].settings.internal_alerts || [];
  assert.equal(savedAlerts.some((a) => a.title.includes('PUR-01')), true);
  assert.equal(savedAlerts.some((a) => a.title.includes('PUR-02')), true);
});
