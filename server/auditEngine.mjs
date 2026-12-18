/**
 * P3 Document Verification & Audit Control Engine (pure, deterministic, industry-agnostic).
 *
 * Evaluates Purchase and Sales audit runs across arbitrary document chains configured per tenant:
 * - Growth: PO, Invoice, Packing List, Quality/Test Cert, GRN, ERP Record (single-level / batch approval)
 * - Enterprise: + E-Way Bill, LR, Sales Order, Work Order, Sales Invoice, Tax math, 3 risk tiers, GST
 */
import { normalizeDate, toNumber } from './ingestUtils.mjs';

const DAY_MS = 86400000;

export const DEFAULT_TOLERANCES = {
  quantity_abs: 300,
  quantity_unit: 'KG',
  quantity_pct: 2.0,
  weight_abs: 300,
  weight_pct: 2.0,
  date_days: 1,
  rate_variance_pct: 0,
  hsn_prefix_digits: 4,
  min_ocr_confidence: 0.75
};

export const DEFAULT_UNIT_CONVERSIONS = {
  KG: { base: 'KG', factor: 1 },
  KGS: { base: 'KG', factor: 1 },
  MT: { base: 'KG', factor: 1000 },
  TON: { base: 'KG', factor: 1000 },
  TONS: { base: 'KG', factor: 1000 },
  GM: { base: 'KG', factor: 0.001 },
  G: { base: 'KG', factor: 0.001 },
  PCS: { base: 'PCS', factor: 1 },
  NOS: { base: 'PCS', factor: 1 },
  UNIT: { base: 'PCS', factor: 1 },
  UNITS: { base: 'PCS', factor: 1 },
  L: { base: 'L', factor: 1 },
  LTR: { base: 'L', factor: 1 },
  ML: { base: 'L', factor: 0.001 },
  M: { base: 'M', factor: 1 },
  MM: { base: 'M', factor: 0.001 }
};

export const PLAN_CAPABILITIES = {
  free: {
    allowed: false,
    monthlyPages: 0,
    flows: [],
    docTypes: [],
    multiLevelApproval: false,
    batchCleanApproval: false,
    gstEnabled: false,
    taxMathCheck: false
  },
  basic: {
    allowed: false,
    monthlyPages: 0,
    flows: [],
    docTypes: [],
    multiLevelApproval: false,
    batchCleanApproval: false,
    gstEnabled: false,
    taxMathCheck: false
  },
  growth: {
    allowed: true,
    monthlyPages: 500,
    flows: ['purchase'],
    docTypes: ['po', 'invoice', 'packing_list', 'quality_cert', 'grn', 'erp_record'],
    multiLevelApproval: false,
    batchCleanApproval: true,
    gstEnabled: false,
    taxMathCheck: false
  },
  enterprise: {
    allowed: true,
    monthlyPages: 5000,
    flows: ['purchase', 'sales'],
    docTypes: [
      'po',
      'invoice',
      'packing_list',
      'quality_cert',
      'grn',
      'eway_bill',
      'lr',
      'sales_order',
      'work_order',
      'sales_invoice',
      'gate_pass',
      'weight_slip',
      'erp_record'
    ],
    multiLevelApproval: true,
    batchCleanApproval: true,
    gstEnabled: true,
    taxMathCheck: true
  }
};

export function getPlanCapabilities(planTier = 'growth') {
  return PLAN_CAPABILITIES[String(planTier || 'growth').toLowerCase()] || PLAN_CAPABILITIES.free;
}

/** Validate whether the requested audit flow and document types are allowed on the tenant's plan. */
export function validatePlanAccess(planTier, auditType, documents = []) {
  const caps = getPlanCapabilities(planTier);
  if (!caps.allowed) {
    return { allowed: false, error: 'Document Verification & Audit Control (P3) requires a Growth or Enterprise plan.' };
  }
  if (!caps.flows.includes(auditType)) {
    return {
      allowed: false,
      error: `${auditType === 'sales' ? 'Sales Audit' : 'This audit flow'} requires an Enterprise plan.`
    };
  }
  const blockedDocs = documents
    .map((d) => String(d.doc_type || '').toLowerCase())
    .filter((dt) => dt && !dt.startsWith('custom_') && !caps.docTypes.includes(dt));
  if (blockedDocs.length > 0) {
    return {
      allowed: false,
      error: `Document type(s) [${[...new Set(blockedDocs)].join(', ')}] require an Enterprise plan.`
    };
  }
  return { allowed: true, caps };
}

export function normalizeIdentifier(val) {
  return String(val ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-_/.]+/g, '');
}

const COMPANY_REPLACEMENTS = [
  [/\bpvt\.?\b/gi, 'private'],
  [/\bltd\.?\b/gi, 'limited'],
  [/\bco\.?\b/gi, 'company'],
  [/\binc\.?\b/gi, 'incorporated'],
  [/\bcorp\.?\b/gi, 'corporation'],
  [/\bllp\b/gi, 'llp'],
  [/\bmfg\.?\b/gi, 'manufacturing'],
  [/\bind\.?\b/gi, 'industries'],
  [/\bms\b/gi, 'mild steel']
];

export function normalizeTextForFuzzy(val) {
  let s = String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [pattern, replacement] of COMPANY_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }
  return s.replace(/\s+/g, ' ').trim();
}

export function tokenSimilarity(a, b) {
  const na = normalizeTextForFuzzy(a);
  const nb = normalizeTextForFuzzy(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.9;
  const setA = new Set(na.split(' '));
  const setB = new Set(nb.split(' '));
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter++;
  return (2 * inter) / (setA.size + setB.size);
}

/** Convert quantity/weight into a canonical base unit so MT and KG compare accurately. */
export function normalizeQuantityUnit(value, unit, customConversions = {}) {
  const num = toNumber(value);
  if (num === null) return { value: null, baseUnit: '' };
  const merged = { ...DEFAULT_UNIT_CONVERSIONS, ...(customConversions || {}) };
  const key = String(unit || '').trim().toUpperCase();
  const conv = merged[key];
  if (!conv) return { value: num, baseUnit: key || 'UNIT' };
  return { value: num * Number(conv.factor || 1), baseUnit: String(conv.base || key).toUpperCase() };
}

/** Read a field from normalized header, top-level doc, or custom_fields. */
export function readDocField(doc, ...keys) {
  const hdr = doc?.extracted_header || {};
  const cf = doc?.custom_fields || {};
  const src = doc?.source_data || {};
  for (const k of keys) {
    for (const container of [doc, hdr, cf, src]) {
      if (container && container[k] !== undefined && container[k] !== null && String(container[k]).trim() !== '') {
        return container[k];
      }
    }
  }
  return null;
}

function resolveMasterParty(name, taxId, masterParties = []) {
  if (!name && !taxId) return null;
  const normTax = normalizeIdentifier(taxId);
  if (normTax) {
    const byTax = masterParties.find((p) => normalizeIdentifier(p.tax_id) === normTax);
    if (byTax) return byTax;
  }
  const normName = normalizeTextForFuzzy(name);
  if (!normName) return null;
  let best = null;
  let bestScore = 0;
  for (const party of masterParties) {
    const candidates = [party.canonical_name, ...(Array.isArray(party.aliases) ? party.aliases : [])];
    for (const c of candidates) {
      const score = tokenSimilarity(normName, c);
      if (score > bestScore) {
        bestScore = score;
        best = party;
      }
    }
  }
  return bestScore >= 0.78 ? best : null;
}

function resolveMasterItem(name, code, masterItems = []) {
  const normCode = normalizeIdentifier(code);
  if (normCode) {
    const byCode = masterItems.find(
      (i) => normalizeIdentifier(i.item_code) === normCode || normalizeIdentifier(i.classification_code) === normCode
    );
    if (byCode) return byCode;
  }
  if (!name) return null;
  let best = null;
  let bestScore = 0;
  for (const item of masterItems) {
    const candidates = [item.canonical_name, ...(Array.isArray(item.aliases) ? item.aliases : [])];
    for (const c of candidates) {
      const score = tokenSimilarity(name, c);
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
  }
  return bestScore >= 0.72 ? best : null;
}

function collectValues(documents, keys) {
  const valuesByDoc = {};
  for (const doc of documents) {
    const val = readDocField(doc, ...keys);
    if (val !== null) {
      valuesByDoc[doc.doc_type] = val;
    }
  }
  return valuesByDoc;
}

function compareStrictIdentifiers({ checkKey, checkLabel, category, valuesByDoc, criticalOnMismatch = false }) {
  const entries = Object.entries(valuesByDoc);
  if (entries.length < 2) return null;
  const normalized = entries.map(([docType, raw]) => ({ docType, raw, norm: normalizeIdentifier(raw) }));
  const unique = [...new Set(normalized.map((e) => e.norm))];
  const matched = unique.length === 1;
  return {
    check_key: checkKey,
    check_label: checkLabel,
    category,
    comparison_mode: 'strict',
    values_by_doc: valuesByDoc,
    expected_rule: { mode: 'exact_identifier' },
    status: matched ? 'match' : criticalOnMismatch ? 'critical' : 'mismatch',
    variance_value: matched ? '' : unique.join(' vs '),
    variance_explanation: matched ? 'All documents match.' : `${checkLabel} differs across documents.`,
    ai_suggested_correction: matched
      ? {}
      : {
          field: checkKey,
          suggested_value: normalized[0].raw,
          reason: `Align ${checkLabel} to ${normalized[0].docType} value (${normalized[0].raw}) or verify source document.`
        }
  };
}

function compareFuzzyText({ checkKey, checkLabel, category, valuesByDoc, masterAliases = [] }) {
  const entries = Object.entries(valuesByDoc);
  if (entries.length < 2) return null;
  const base = String(entries[0][1]);
  let minSim = 1;
  let exactAll = true;
  for (let i = 1; i < entries.length; i++) {
    const cur = String(entries[i][1]);
    if (cur.trim().toLowerCase() !== base.trim().toLowerCase()) exactAll = false;
    let sim = tokenSimilarity(base, cur);
    if (sim < 0.8 && masterAliases.length > 0) {
      const aMatch = masterAliases.find((al) => tokenSimilarity(base, al) >= 0.8);
      const bMatch = masterAliases.find((al) => tokenSimilarity(cur, al) >= 0.8);
      if (aMatch && bMatch) sim = 0.92;
    }
    if (sim < minSim) minSim = sim;
  }
  let status = 'mismatch';
  if (exactAll || minSim >= 0.99) status = 'match';
  else if (minSim >= 0.72) status = 'partial_match';

  return {
    check_key: checkKey,
    check_label: checkLabel,
    category,
    comparison_mode: 'fuzzy',
    values_by_doc: valuesByDoc,
    expected_rule: { min_similarity: 0.72 },
    status,
    variance_value: status === 'match' ? '' : `similarity ${(minSim * 100).toFixed(0)}%`,
    variance_explanation:
      status === 'match'
        ? 'Exact or normalized match.'
        : status === 'partial_match'
          ? 'Minor naming or abbreviation variation detected.'
          : `${checkLabel} does not match across documents.`,
    ai_suggested_correction:
      status === 'match'
        ? {}
        : {
            field: checkKey,
            suggested_value: base,
            reason: `Standardize ${checkLabel} using master record or ${entries[0][0]}.`
          }
  };
}

function compareDates({ checkKey, checkLabel, valuesByDoc, maxDiffDays = 1 }) {
  const entries = Object.entries(valuesByDoc);
  if (entries.length < 2) return null;
  const parsed = entries.map(([docType, raw]) => ({ docType, raw, iso: normalizeDate(raw) }));
  if (parsed.some((p) => !p.iso)) {
    return {
      check_key: checkKey,
      check_label: checkLabel,
      category: 'date',
      comparison_mode: 'tolerance',
      values_by_doc: valuesByDoc,
      expected_rule: { max_diff_days: maxDiffDays },
      status: 'partial_match',
      variance_value: 'unparsed date',
      variance_explanation: 'One or more date values could not be parsed cleanly.',
      ai_suggested_correction: { field: checkKey, suggested_value: parsed.find((p) => p.iso)?.iso || '' }
    };
  }
  const times = parsed.map((p) => Date.parse(`${p.iso}T00:00:00Z`));
  const diffDays = Math.round((Math.max(...times) - Math.min(...times)) / DAY_MS);
  const status = diffDays === 0 ? 'match' : diffDays <= maxDiffDays ? 'partial_match' : 'mismatch';
  return {
    check_key: checkKey,
    check_label: checkLabel,
    category: 'date',
    comparison_mode: 'tolerance',
    values_by_doc: valuesByDoc,
    expected_rule: { max_diff_days: maxDiffDays },
    status,
    variance_value: diffDays === 0 ? '' : `${diffDays} day(s)`,
    variance_explanation:
      diffDays === 0
        ? 'Dates match after format normalization.'
        : `Date variance of ${diffDays} day(s) (tolerance ±${maxDiffDays} day).`,
    ai_suggested_correction:
      status === 'match' ? {} : { field: checkKey, suggested_value: parsed[0].iso, reason: 'Align document dates.' }
  };
}

function compareNumericWithTolerance({
  checkKey,
  checkLabel,
  category,
  valuesByDoc,
  unitByDoc = {},
  absTolerance = 0,
  pctTolerance = 0,
  unitConversions = {},
  criticalOnExcess = false
}) {
  const entries = Object.entries(valuesByDoc);
  if (entries.length < 2) return null;
  const converted = entries.map(([docType, raw]) => {
    const unit = unitByDoc[docType] || '';
    const norm = normalizeQuantityUnit(raw, unit, unitConversions);
    return { docType, raw, num: norm.value, baseUnit: norm.baseUnit };
  });
  if (converted.some((c) => c.num === null)) return null;

  const nums = converted.map((c) => c.num);
  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  const diff = Number((maxVal - minVal).toFixed(4));
  const pct = maxVal === 0 ? 0 : (diff / maxVal) * 100;
  const allowedByAbs = absTolerance > 0 && diff <= absTolerance;
  const allowedByPct = pctTolerance > 0 && pct <= pctTolerance;

  let status = 'mismatch';
  if (diff === 0) status = 'match';
  else if (allowedByAbs || allowedByPct) status = 'partial_match';
  else if (criticalOnExcess) status = 'critical';

  return {
    check_key: checkKey,
    check_label: checkLabel,
    category,
    comparison_mode: 'tolerance',
    values_by_doc: valuesByDoc,
    expected_rule: { abs_tolerance: absTolerance, pct_tolerance: pctTolerance },
    status,
    variance_value: diff === 0 ? '' : `${diff} (${pct.toFixed(2)}%)`,
    variance_explanation:
      diff === 0
        ? 'Values match exactly.'
        : status === 'partial_match'
          ? `Variance ${diff} is within configured tolerance.`
          : `Variance ${diff} exceeds configured tolerance.`,
    ai_suggested_correction:
      status === 'match'
        ? {}
        : {
            field: checkKey,
            suggested_value: converted[0].raw,
            reason: `Verify ${checkLabel} against primary reference (${converted[0].docType}).`
          }
  };
}

/**
 * Evaluate an entire Purchase or Sales audit run against tenant profile, masters, and history.
 */
export function evaluateAuditRun({
  auditType = 'purchase',
  planTier = 'growth',
  profile = {},
  documents = [],
  masterParties = [],
  masterItems = [],
  existingTraceabilityKeys = [],
  existingInvoiceNumbers = []
} = {}) {
  const caps = getPlanCapabilities(planTier);
  const tolerances = { ...DEFAULT_TOLERANCES, ...(profile.tolerances || {}) };
  const unitConversions = { ...DEFAULT_UNIT_CONVERSIONS, ...(profile.unit_conversions || {}) };
  const riskRules = {
    high_amount_threshold: 500000,
    require_note_on_high_risk: true,
    batch_approve_clean_known_vendor: true,
    ...(profile.risk_tier_rules || {})
  };

  const checks = [];
  const exceptions = [];
  const seenExceptions = new Map();
  const missingDocuments = [];

  const pushException = (exc, dedupeKey = '') => {
    const key = String(dedupeKey || '').trim();
    if (!key) {
      exceptions.push(exc);
      return;
    }
    const existing = seenExceptions.get(key);
    if (!existing) {
      const affected = exc.doc_type ? [exc.doc_type] : [];
      const entry = {
        ...exc,
        ai_suggested_action: {
          ...(exc.ai_suggested_action || {}),
          ...(affected.length > 0 ? { affected_doc_types: affected } : {})
        }
      };
      seenExceptions.set(key, entry);
      exceptions.push(entry);
      return;
    }

    // Merge doc_type & severity instead of spawning duplicate exception cards in one audit
    const sevRank = { warning: 1, mismatch: 2, critical: 3 };
    if ((sevRank[exc.severity] || 0) > (sevRank[existing.severity] || 0)) {
      existing.severity = exc.severity;
    }
    const prevList = Array.isArray(existing.ai_suggested_action?.affected_doc_types)
      ? existing.ai_suggested_action.affected_doc_types
      : existing.doc_type
        ? [existing.doc_type]
        : [];
    if (exc.doc_type && !prevList.includes(exc.doc_type)) {
      const nextList = [...prevList, exc.doc_type];
      existing.ai_suggested_action = {
        ...(existing.ai_suggested_action || {}),
        affected_doc_types: nextList
      };
      const baseDesc = String(existing._baseDescription || existing.description || '');
      existing._baseDescription = baseDesc;
      existing.description = `${baseDesc} (Docs: ${nextList.join(', ')})`;
    }
    if (exc.description && exc._mergeText && !String(existing.description || '').includes(exc.description)) {
      existing.description = [existing.description, exc.description].filter(Boolean).join(' · ');
      existing._baseDescription = existing.description;
    }
  };

  // 1. OCR Confidence & Required Reference Checks (merged into at most 1 card per file)
  for (let docIdx = 0; docIdx < documents.length; docIdx += 1) {
    const doc = documents[docIdx];
    const ocrKey = `ocr:${doc.doc_type}:${doc.id || docIdx}`;
    if (
      doc.source_mode === 'ocr' &&
      doc.ocr_confidence !== null &&
      doc.ocr_confidence !== undefined &&
      Number(doc.ocr_confidence) < Number(tolerances.min_ocr_confidence)
    ) {
      pushException(
        {
          document_id: doc.id || null,
          doc_type: doc.doc_type,
          exception_type: 'low_ocr_confidence',
          severity: 'warning',
          title: `Scan / extraction review needed on ${doc.doc_type}`,
          description: `Scan confidence ${(Number(doc.ocr_confidence) * 100).toFixed(0)}% is below threshold ${(Number(tolerances.min_ocr_confidence) * 100).toFixed(0)}%.`,
          ai_suggested_action: { action: 'manual_review_or_rescan', doc_type: doc.doc_type },
          _mergeText: true
        },
        ocrKey
      );
    }

    const diag = doc.source_data?.diagnostics;
    const unreadable = Array.isArray(diag?.unreadable_fields) ? diag.unreadable_fields : [];
    const ambiguous = Array.isArray(diag?.ambiguous_fields) ? diag.ambiguous_fields : [];
    const conflicts = Array.isArray(diag?.conflicting_values) ? diag.conflicting_values : [];
    if (unreadable.length > 0 || ambiguous.length > 0 || conflicts.length > 0) {
      const notes = [
        unreadable.length ? `Unreadable: ${unreadable.join(', ')}` : '',
        ambiguous.length ? `Ambiguous: ${ambiguous.join(', ')}` : '',
        conflicts.length ? `Conflicting print values on ${conflicts.map((c) => c.field || 'field').join(', ')}` : ''
      ]
        .filter(Boolean)
        .join(' · ');
      pushException(
        {
          document_id: doc.id || null,
          doc_type: doc.doc_type,
          exception_type: 'low_ocr_confidence',
          severity: 'warning',
          title: `Scan / extraction review needed on ${doc.doc_type}`,
          description: notes,
          ai_suggested_action: {
            action: 'verify_document_evidence',
            doc_type: doc.doc_type,
            unreadable_fields: unreadable,
            ambiguous_fields: ambiguous
          },
          _mergeText: true
        },
        ocrKey
      );
    }

    if (doc.source_data?.document_metadata?.multiple_documents_detected) {
      pushException(
        {
          document_id: doc.id || null,
          doc_type: doc.doc_type,
          exception_type: 'other',
          severity: 'warning',
          title: `Multiple documents detected inside ${doc.doc_type} file`,
          description: 'The uploaded file appears to contain multiple distinct documents. Split into separate uploads if unintended.',
          ai_suggested_action: { action: 'split_multipage_upload', doc_type: doc.doc_type }
        },
        `multidoc:${doc.doc_type}:${doc.id || docIdx}`
      );
    }

    if (doc.doc_type === 'eway_bill' && !readDocField(doc, 'doc_number', 'ewb_number')) {
      checks.push({
        check_key: 'eway_bill_presence',
        check_label: 'E-Way Bill Number Present',
        category: 'identifier',
        comparison_mode: 'presence',
        values_by_doc: { eway_bill: '' },
        expected_rule: { required: true },
        status: 'critical',
        variance_value: 'missing',
        variance_explanation: 'E-Way Bill number must exist on the E-Way Bill document.',
        ai_suggested_correction: { field: 'doc_number', doc_type: 'eway_bill' }
      });
    }

    if (doc.doc_type === 'lr' && !readDocField(doc, 'doc_number', 'lr_number')) {
      checks.push({
        check_key: 'lr_number_presence',
        check_label: 'LR Number Present',
        category: 'identifier',
        comparison_mode: 'presence',
        values_by_doc: { lr: '' },
        expected_rule: { required: true },
        status: 'critical',
        variance_value: 'missing',
        variance_explanation: 'LR number must exist on the Lorry Receipt document.',
        ai_suggested_correction: { field: 'doc_number', doc_type: 'lr' }
      });
    }
  }

  // 2. Duplicate Traceability Key & Duplicate Invoice Detection
  const existingKeysSet = new Set(existingTraceabilityKeys.map(normalizeIdentifier).filter(Boolean));
  const existingInvSet = new Set(existingInvoiceNumbers.map(normalizeIdentifier).filter(Boolean));
  let primaryTraceabilityKey = '';

  for (const doc of documents) {
    const tKey = readDocField(doc, 'traceability_key', 'batch_number', 'coil_number', 'heat_number', 'lot_number');
    if (tKey) {
      if (!primaryTraceabilityKey) primaryTraceabilityKey = String(tKey);
      if (existingKeysSet.has(normalizeIdentifier(tKey))) {
        pushException(
          {
            document_id: doc.id || null,
            doc_type: doc.doc_type,
            exception_type: 'duplicate_traceability_key',
            severity: 'critical',
            title: `Duplicate traceability key: ${tKey}`,
            description: `Batch/lot/plate/heat key "${tKey}" already exists in a prior audit.`,
            ai_suggested_action: { action: 'verify_duplicate_key', traceability_key: tKey }
          },
          `dup_trace:${normalizeIdentifier(tKey)}`
        );
      }
    }

    if (doc.doc_type === 'invoice' || doc.doc_type === 'sales_invoice') {
      const invNo = readDocField(doc, 'doc_number', 'invoice_number');
      if (invNo && existingInvSet.has(normalizeIdentifier(invNo))) {
        pushException(
          {
            document_id: doc.id || null,
            doc_type: doc.doc_type,
            exception_type: 'missing_reference',
            severity: 'critical',
            title: `Duplicate invoice number: ${invNo}`,
            description: `Invoice "${invNo}" has already been audited previously.`,
            ai_suggested_action: { action: 'block_duplicate_invoice', invoice_number: invNo }
          },
          `dup_inv:${normalizeIdentifier(invNo)}`
        );
      }
    }
  }

  // 3. Party Master Check (Unknown Vendor / Customer) & Approved Locations
  let isKnownApprovedVendor = true;
  const partyDocs = documents.filter((d) => readDocField(d, 'party_name', 'supplier_name', 'customer_name'));
  for (const doc of partyDocs) {
    const partyName = readDocField(doc, 'party_name', 'supplier_name', 'customer_name');
    const partyTax = readDocField(doc, 'party_tax_id', 'gstin', 'tax_id');
    if (masterParties.length > 0) {
      const matchedParty = resolveMasterParty(partyName, partyTax, masterParties);
      if (!matchedParty || !matchedParty.is_approved) {
        isKnownApprovedVendor = false;
        const partyDedupe = `unknown_party:${normalizeIdentifier(partyTax) || normalizeTextForFuzzy(partyName)}`;
        pushException(
          {
            document_id: doc.id || null,
            doc_type: doc.doc_type,
            exception_type: 'unknown_vendor',
            severity: 'mismatch',
            title: `Unknown or unapproved party: ${partyName}`,
            description: `Party "${partyName}" is not registered/approved in master parties.`,
            ai_suggested_action: { action: 'onboard_or_verify_party', party_name: partyName, tax_id: partyTax || '' }
          },
          partyDedupe
        );
      }
    }
  }

  const approvedBillTo = Array.isArray(profile.approved_bill_to_locations) ? profile.approved_bill_to_locations : [];
  const approvedShipTo = Array.isArray(profile.approved_ship_to_locations) ? profile.approved_ship_to_locations : [];
  for (const doc of documents) {
    const billTo = readDocField(doc, 'bill_to', 'bill_to_address');
    if (billTo && approvedBillTo.length > 0) {
      const ok = approvedBillTo.some((loc) => tokenSimilarity(billTo, loc) >= 0.72);
      if (!ok) {
        pushException(
          {
            document_id: doc.id || null,
            doc_type: doc.doc_type,
            exception_type: 'location_unapproved',
            severity: 'warning',
            title: 'Unapproved Bill-To location',
            description: `Bill-To "${billTo}" did not match approved locations.`,
            ai_suggested_action: { action: 'verify_bill_to_location', value: billTo }
          },
          `loc_bill:${normalizeTextForFuzzy(billTo)}`
        );
      }
    }
    const shipTo = readDocField(doc, 'ship_to', 'ship_to_address');
    if (shipTo && approvedShipTo.length > 0) {
      const ok = approvedShipTo.some((loc) => tokenSimilarity(shipTo, loc) >= 0.72);
      if (!ok) {
        pushException(
          {
            document_id: doc.id || null,
            doc_type: doc.doc_type,
            exception_type: 'location_unapproved',
            severity: 'warning',
            title: 'Unapproved Ship-To location',
            description: `Ship-To "${shipTo}" did not match approved delivery sites.`,
            ai_suggested_action: { action: 'verify_ship_to_location', value: shipTo }
          },
          `loc_ship:${normalizeTextForFuzzy(shipTo)}`
        );
      }
    }
  }

  // 4. Cross-Document Core Field Checks
  const invValues = {};
  for (const d of documents) {
    const val =
      d.doc_type === 'invoice' || d.doc_type === 'sales_invoice'
        ? readDocField(d, 'doc_number', 'invoice_number')
        : readDocField(d, 'invoice_number', 'supplier_invoice_no');
    if (val) invValues[d.doc_type] = val;
  }
  const invCheck = compareStrictIdentifiers({
    checkKey: 'invoice_number',
    checkLabel: 'Invoice Number',
    category: 'identifier',
    valuesByDoc: invValues
  });
  if (invCheck) checks.push(invCheck);

  const taxIdCheck = compareStrictIdentifiers({
    checkKey: 'party_tax_id',
    checkLabel: 'GSTIN / Tax ID',
    category: 'tax',
    valuesByDoc: collectValues(documents, ['party_tax_id', 'gstin', 'supplier_gstin', 'tax_id']),
    criticalOnMismatch: true
  });
  if (taxIdCheck) {
    checks.push(taxIdCheck);
    if (taxIdCheck.status === 'critical') {
      pushException({
        exception_type: 'gst_mismatch',
        severity: 'critical',
        title: 'Tax ID / GSTIN mismatch across documents',
        description: taxIdCheck.variance_explanation,
        ai_suggested_action: taxIdCheck.ai_suggested_correction
      });
    }
  }

  const partyCheck = compareFuzzyText({
    checkKey: 'party_name',
    checkLabel: auditType === 'sales' ? 'Customer Name' : 'Supplier Name',
    category: 'party',
    valuesByDoc: collectValues(documents, ['party_name', 'supplier_name', 'customer_name'])
  });
  if (partyCheck) checks.push(partyCheck);

  const dateCheck = compareDates({
    checkKey: 'doc_date',
    checkLabel: 'Document Date',
    valuesByDoc: collectValues(documents, ['doc_date', 'invoice_date']),
    maxDiffDays: Number(tolerances.date_days ?? 1)
  });
  if (dateCheck) checks.push(dateCheck);

  const traceCheck = compareStrictIdentifiers({
    checkKey: 'traceability_key',
    checkLabel: 'Batch / Lot / Heat Key',
    category: 'identifier',
    valuesByDoc: collectValues(documents, ['traceability_key', 'batch_number', 'coil_number', 'heat_number', 'lot_number'])
  });
  if (traceCheck) checks.push(traceCheck);

  // Vehicle check (E-Way Bill <-> LR / Invoice)
  const vehicleCheck = compareStrictIdentifiers({
    checkKey: 'vehicle_number',
    checkLabel: 'Vehicle Number',
    category: 'logistic',
    valuesByDoc: collectValues(documents, ['vehicle_number', 'vehicle_no'])
  });
  if (vehicleCheck) checks.push(vehicleCheck);

  // Classification / HSN prefix check
  const hsnValues = collectValues(documents, ['classification_code', 'hsn_code', 'hsn']);
  if (Object.keys(hsnValues).length >= 2) {
    const prefixLen = Number(tolerances.hsn_prefix_digits || 4);
    const prefixes = Object.values(hsnValues).map((v) => normalizeIdentifier(v).slice(0, prefixLen));
    const ok = new Set(prefixes).size === 1;
    checks.push({
      check_key: 'classification_code',
      check_label: 'HSN / Classification Code',
      category: 'tax',
      comparison_mode: 'strict',
      values_by_doc: hsnValues,
      expected_rule: { prefix_digits: prefixLen },
      status: ok ? 'match' : 'mismatch',
      variance_value: ok ? '' : [...new Set(prefixes)].join(' vs '),
      variance_explanation: ok ? `First ${prefixLen} digits match.` : `First ${prefixLen} digits differ.`,
      ai_suggested_correction: ok ? {} : { field: 'classification_code', suggested_value: Object.values(hsnValues)[0] }
    });
  }

  // Product description fuzzy check
  const descValues = collectValues(documents, ['product_description', 'description', 'product_name', 'item_name']);
  if (Object.keys(descValues).length >= 2) {
    const firstDesc = Object.values(descValues)[0];
    const mItem = resolveMasterItem(firstDesc, Object.values(hsnValues)[0], masterItems);
    const descCheck = compareFuzzyText({
      checkKey: 'product_description',
      checkLabel: 'Product / Material Description',
      category: 'spec',
      valuesByDoc: descValues,
      masterAliases: mItem ? [mItem.canonical_name, ...(mItem.aliases || [])] : []
    });
    if (descCheck) checks.push(descCheck);
  }

  // Quantity & Weight tolerance checks
  const qtyValues = collectValues(documents, ['quantity', 'qty', 'received_quantity']);
  const qtyUnits = {};
  for (const d of documents) {
    const u = readDocField(d, 'uom', 'quantity_unit', 'unit');
    if (u) qtyUnits[d.doc_type] = u;
  }
  const qtyCheck = compareNumericWithTolerance({
    checkKey: 'quantity',
    checkLabel: 'Quantity',
    category: 'quantity',
    valuesByDoc: qtyValues,
    unitByDoc: qtyUnits,
    absTolerance: Number(tolerances.quantity_abs ?? 300),
    pctTolerance: Number(tolerances.quantity_pct ?? 2),
    unitConversions
  });
  if (qtyCheck) checks.push(qtyCheck);

  const weightCheck = compareNumericWithTolerance({
    checkKey: 'weight',
    checkLabel: 'Weight',
    category: 'weight',
    valuesByDoc: collectValues(documents, ['weight', 'gross_weight', 'net_weight']),
    unitByDoc: qtyUnits,
    absTolerance: Number(tolerances.weight_abs ?? 300),
    pctTolerance: Number(tolerances.weight_pct ?? 2),
    unitConversions
  });
  if (weightCheck) checks.push(weightCheck);

  // Amount check
  const amtCheck = compareNumericWithTolerance({
    checkKey: 'total_amount',
    checkLabel: 'Total Amount',
    category: 'calculation',
    valuesByDoc: collectValues(documents, ['total_amount', 'amount', 'final_amount']),
    absTolerance: 1,
    pctTolerance: 0.05
  });
  if (amtCheck) checks.push(amtCheck);

  // Rate comparison (normalized per base unit when uom differs) + Out-of-range rate detection + Arithmetic
  const rateValues = collectValues(documents, ['unit_rate', 'rate', 'price']);
  const normalizedRateValues = {};
  for (const [docType, rawRate] of Object.entries(rateValues)) {
    const numRate = toNumber(rawRate);
    if (numRate === null) continue;
    const unit = qtyUnits[docType];
    const conv = unit ? normalizeQuantityUnit(1, unit, unitConversions) : { value: 1 };
    normalizedRateValues[docType] = conv.value && conv.value > 0 ? Number((numRate / conv.value).toFixed(6)) : numRate;
  }
  const rateCheck = compareNumericWithTolerance({
    checkKey: 'unit_rate',
    checkLabel: 'Unit Rate',
    category: 'rate',
    valuesByDoc: Object.keys(normalizedRateValues).length >= 2 ? normalizedRateValues : rateValues,
    absTolerance: 0,
    pctTolerance: Number(tolerances.rate_variance_pct ?? 0)
  });
  if (rateCheck) {
    rateCheck.values_by_doc = rateValues;
    checks.push(rateCheck);
    if (rateCheck.status === 'mismatch') {
      pushException({
        exception_type: 'out_of_range_rate',
        severity: 'critical',
        title: 'Unit rate mismatch across documents',
        description: rateCheck.variance_explanation,
        ai_suggested_action: rateCheck.ai_suggested_correction
      });
    }
  }

  for (const doc of documents) {
    const qty = toNumber(readDocField(doc, 'quantity', 'qty'));
    const rate = toNumber(readDocField(doc, 'unit_rate', 'rate', 'price'));
    const taxable = toNumber(readDocField(doc, 'taxable_amount', 'subtotal'));
    const taxAmt = toNumber(readDocField(doc, 'tax_amount'));
    const total = toNumber(readDocField(doc, 'total_amount', 'amount', 'final_amount'));

    if (qty !== null && rate !== null && (taxable !== null || total !== null)) {
      const expectedLine = Number((qty * rate).toFixed(2));
      const target = taxable !== null ? taxable : total;
      const diff = Math.abs(expectedLine - target);
      const ok = diff <= Math.max(2, expectedLine * 0.005);
      checks.push({
        check_key: `math_${doc.doc_type}`,
        check_label: `Quantity × Rate Math (${doc.doc_type})`,
        category: 'calculation',
        comparison_mode: 'formula',
        values_by_doc: { [doc.doc_type]: `${qty} × ${rate} = ${expectedLine} (doc: ${target})` },
        expected_rule: { formula: 'quantity * unit_rate == taxable_or_total' },
        status: ok ? 'match' : 'mismatch',
        variance_value: ok ? '' : diff.toFixed(2),
        variance_explanation: ok ? 'Line arithmetic checks out.' : `Expected ${expectedLine}, found ${target}.`,
        ai_suggested_correction: ok ? {} : { field: taxable !== null ? 'taxable_amount' : 'total_amount', suggested_value: expectedLine }
      });
    }

    // Enterprise Tax calculation check
    if (caps.taxMathCheck && taxable !== null && taxAmt !== null && total !== null) {
      const expectedTotal = Number((taxable + taxAmt).toFixed(2));
      const diff = Math.abs(expectedTotal - total);
      checks.push({
        check_key: `tax_math_${doc.doc_type}`,
        check_label: `Tax Total Calculation (${doc.doc_type})`,
        category: 'tax',
        comparison_mode: 'formula',
        values_by_doc: { [doc.doc_type]: `${taxable} + ${taxAmt} = ${expectedTotal} (doc: ${total})` },
        expected_rule: { formula: 'taxable_amount + tax_amount == total_amount' },
        status: diff <= 2 ? 'match' : 'mismatch',
        variance_value: diff <= 2 ? '' : diff.toFixed(2),
        variance_explanation: diff <= 2 ? 'Tax calculation matches.' : `Taxable + Tax (${expectedTotal}) != Total (${total}).`,
        ai_suggested_correction: diff <= 2 ? {} : { field: 'total_amount', suggested_value: expectedTotal }
      });
    }

    // Check unit rate against master item min_rate / max_rate
    if (rate !== null && masterItems.length > 0) {
      const itemDesc = readDocField(doc, 'product_description', 'description', 'product_name', 'item_name');
      const itemCode = readDocField(doc, 'item_code', 'sku', 'classification_code');
      const masterItem = resolveMasterItem(itemDesc, itemCode, masterItems);
      if (masterItem && (masterItem.min_rate !== null || masterItem.max_rate !== null)) {
        const minR = masterItem.min_rate !== null ? Number(masterItem.min_rate) : -Infinity;
        const maxR = masterItem.max_rate !== null ? Number(masterItem.max_rate) : Infinity;
        if (rate < minR || rate > maxR) {
          pushException(
            {
              document_id: doc.id || null,
              doc_type: doc.doc_type,
              exception_type: 'out_of_range_rate',
              severity: 'critical',
              title: `Out-of-range rate (${rate}) for ${masterItem.canonical_name}`,
              description: `Rate ${rate} is outside approved range [${minR} – ${maxR}] for ${masterItem.canonical_name}.`,
              ai_suggested_action: { action: 'verify_rate_override', item_code: masterItem.item_code, min_rate: minR, max_rate: maxR }
            },
            `rate_bounds:${masterItem.item_code}:${rate}`
          );
        }
      }
    }
  }

  // 5. Sales Audit Specific Checks (SO <-> WO <-> Sales Invoice, Over-invoicing, Missing SO/WO)
  if (auditType === 'sales') {
    const soDoc = documents.find((d) => d.doc_type === 'sales_order');
    const woDoc = documents.find((d) => d.doc_type === 'work_order');
    const siDoc = documents.find((d) => d.doc_type === 'sales_invoice' || d.doc_type === 'invoice');

    if (!soDoc) {
      missingDocuments.push('sales_order');
      pushException({
        exception_type: 'missing_reference',
        severity: 'critical',
        title: 'Missing Sales Order (SO) reference',
        description: 'Sales audit cannot verify approved rate or quantity without a Sales Order.',
        ai_suggested_action: { action: 'attach_sales_order' }
      });
    }

    const orderRefCheck = compareStrictIdentifiers({
      checkKey: 'order_reference',
      checkLabel: 'SO / Order Reference Number',
      category: 'cross_doc',
      valuesByDoc: collectValues(documents, ['so_number', 'order_number', 'doc_number']),
      criticalOnMismatch: true
    });
    // Only compare SO number across docs that actually reference an order (avoid mixing invoice doc_number)
    const soRefValues = {};
    for (const d of documents) {
      const ref = d.doc_type === 'sales_order' ? readDocField(d, 'doc_number', 'so_number') : readDocField(d, 'so_number', 'order_number');
      if (ref) soRefValues[d.doc_type] = ref;
    }
    const cleanSoRefCheck = compareStrictIdentifiers({
      checkKey: 'so_reference',
      checkLabel: 'Sales Order Number Reference',
      category: 'cross_doc',
      valuesByDoc: soRefValues,
      criticalOnMismatch: true
    });
    if (cleanSoRefCheck) checks.push(cleanSoRefCheck);
    else if (orderRefCheck && !soDoc && !woDoc) checks.push(orderRefCheck);

    // Over-invoicing check: Sales Invoice qty > SO approved qty (beyond tolerance)
    if (siDoc && soDoc) {
      const siQty = normalizeQuantityUnit(
        readDocField(siDoc, 'quantity', 'qty'),
        readDocField(siDoc, 'uom', 'quantity_unit'),
        unitConversions
      );
      const soQty = normalizeQuantityUnit(
        readDocField(soDoc, 'quantity', 'approved_quantity', 'qty'),
        readDocField(soDoc, 'uom', 'quantity_unit'),
        unitConversions
      );
      if (siQty.value !== null && soQty.value !== null) {
        const excess = siQty.value - soQty.value;
        const allowedTol = Number(tolerances.quantity_abs ?? 250);
        if (excess > allowedTol) {
          checks.push({
            check_key: 'over_invoicing',
            check_label: 'Over-Invoicing Detection (Invoice vs SO Qty)',
            category: 'quantity',
            comparison_mode: 'tolerance',
            values_by_doc: { sales_invoice: siQty.value, sales_order: soQty.value },
            expected_rule: { max_excess: allowedTol },
            status: 'critical',
            variance_value: `+${excess.toFixed(2)} ${siQty.baseUnit}`,
            variance_explanation: `Sales Invoice quantity exceeds approved Sales Order by ${excess.toFixed(2)}.`,
            ai_suggested_correction: { field: 'quantity', suggested_value: soQty.value, doc_type: siDoc.doc_type }
          });
          pushException({
            document_id: siDoc.id || null,
            doc_type: siDoc.doc_type,
            exception_type: 'over_invoicing',
            severity: 'critical',
            title: 'Over-invoicing / excess dispatch quantity detected',
            description: `Invoiced ${siQty.value} ${siQty.baseUnit} vs approved SO ${soQty.value} ${soQty.baseUnit}.`,
            ai_suggested_action: { action: 'cap_quantity_or_amend_so', approved_qty: soQty.value }
          });
        }
      }
    }
  }

  // 6. Dynamic Tenant Item Schema Checks (supports any vertical: dimensions, purity, expiry, serial, etc.)
  const itemSchema = Array.isArray(profile.item_schema) ? profile.item_schema : [];
  for (const fieldDef of itemSchema) {
    if (!fieldDef?.key) continue;
    const specValues = collectValues(documents, [fieldDef.key]);
    if (Object.keys(specValues).length < 2) continue;

    if (fieldDef.data_type === 'numeric') {
      const c = compareNumericWithTolerance({
        checkKey: `spec_${fieldDef.key}`,
        checkLabel: fieldDef.label || fieldDef.key,
        category: 'spec',
        valuesByDoc: specValues,
        absTolerance: Number(fieldDef.tolerance_abs ?? 0),
        pctTolerance: Number(fieldDef.tolerance_pct ?? 0)
      });
      if (c) checks.push(c);
    } else if (fieldDef.comparison_mode === 'fuzzy') {
      const c = compareFuzzyText({
        checkKey: `spec_${fieldDef.key}`,
        checkLabel: fieldDef.label || fieldDef.key,
        category: 'spec',
        valuesByDoc: specValues
      });
      if (c) checks.push(c);
    } else {
      const c = compareStrictIdentifiers({
        checkKey: `spec_${fieldDef.key}`,
        checkLabel: fieldDef.label || fieldDef.key,
        category: 'spec',
        valuesByDoc: specValues
      });
      if (c) checks.push(c);
    }
  }

  // 7. Compute Overall Status, Score, Risk Tier, Approval Levels & P4 Readiness
  const hasCritical =
    checks.some((c) => c.status === 'critical') || exceptions.some((e) => e.severity === 'critical');
  const hasMismatch =
    checks.some((c) => c.status === 'mismatch') || exceptions.some((e) => e.severity === 'mismatch');
  const hasPartial =
    checks.some((c) => c.status === 'partial_match') || exceptions.some((e) => e.severity === 'warning');

  let overallStatus = 'match';
  if (hasCritical) overallStatus = 'critical';
  else if (hasMismatch) overallStatus = 'mismatch';
  else if (hasPartial) overallStatus = 'partial_match';

  // Audit score (0..100)
  const checkWeights = { match: 1, partial_match: 0.75, mismatch: 0.25, critical: 0, missing: 0 };
  let auditScore = 100;
  if (checks.length > 0) {
    const sum = checks.reduce((acc, c) => acc + (checkWeights[c.status] ?? 0.5), 0);
    auditScore = (sum / checks.length) * 100;
  }
  const excPenalty = exceptions.reduce((acc, e) => acc + (e.severity === 'critical' ? 20 : e.severity === 'mismatch' ? 10 : 4), 0);
  auditScore = Number(Math.max(0, Math.min(100, auditScore - excPenalty)).toFixed(2));

  // Risk tier & approval levels
  const maxDocAmount = Math.max(
    0,
    ...documents.map((d) => toNumber(readDocField(d, 'total_amount', 'amount', 'final_amount')) || 0)
  );

  let riskTier = 'low';
  if (hasCritical || maxDocAmount >= Number(riskRules.high_amount_threshold || 500000)) {
    riskTier = 'high';
  } else if (hasMismatch || hasPartial || !isKnownApprovedVendor) {
    riskTier = 'medium';
  }

  let requiredApprovalLevels = 1;
  if (caps.multiLevelApproval) {
    requiredApprovalLevels = riskTier === 'high' ? 3 : riskTier === 'medium' ? 2 : 1;
  }

  const batchApprovable =
    caps.batchCleanApproval &&
    overallStatus === 'match' &&
    isKnownApprovedVendor &&
    exceptions.length === 0 &&
    riskTier === 'low';

  const suggestedCorrections = checks
    .filter((c) => c.status !== 'match' && c.ai_suggested_correction && Object.keys(c.ai_suggested_correction).length > 0)
    .map((c) => ({ check_key: c.check_key, status: c.status, ...c.ai_suggested_correction }));

  const summary =
    overallStatus === 'match'
      ? `All ${checks.length} cross-document checks passed cleanly.`
      : `${checks.filter((c) => c.status !== 'match').length} check variance(s) and ${exceptions.length} exception(s) flagged.`;

  const cleanExceptions = exceptions.map(({ _baseDescription, _mergeText, ...rest }) => rest);

  return {
    overall_status: overallStatus,
    risk_tier: riskTier,
    audit_score: auditScore,
    required_approval_levels: requiredApprovalLevels,
    missing_documents: missingDocuments,
    checks,
    exceptions: cleanExceptions,
    summary,
    p4_traceability_key: primaryTraceabilityKey,
    p4_handoff_candidate: auditType === 'purchase' && !hasCritical && Boolean(primaryTraceabilityKey),
    ai_recommendation: {
      recommendation: overallStatus === 'match' ? 'approve' : overallStatus === 'critical' ? 'reject_or_escalate' : 'review_and_correct',
      batch_approvable: batchApprovable,
      require_reviewer_note: caps.multiLevelApproval && riskTier === 'high' && Boolean(riskRules.require_note_on_high_risk),
      suggested_corrections: suggestedCorrections
    }
  };
}
