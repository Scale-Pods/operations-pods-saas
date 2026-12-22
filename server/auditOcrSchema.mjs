/**
 * P3 Extraction Output Validation & Precision Normalization (Layer 2).
 *
 * Responsibilities:
 * - Parse & validate LLM JSON extraction payloads cleanly against schema rules
 * - Normalize Indian/grouped numbers & dates while strictly preserving raw values
 * - Distinguish numeric 0 from null, and retain negative/credit-note amounts
 * - Map rich enterprise extraction payloads cleanly onto downstream flat auditEngine keys
 */
import { normalizeDate } from './ingestUtils.mjs';
import { EXTRACTION_STATUSES } from './auditOcrPrompts.mjs';

function isValidPostCommaStart(str, commaIdx) {
  let k = commaIdx + 1;
  while (k < str.length && /\s/.test(str[k])) k++;
  if (k >= str.length) return false;
  const ch = str[k];
  if (ch === '"' || ch === '{' || ch === '[' || ch === '}' || ch === ']' || ch === '-' || (ch >= '0' && ch <= '9')) {
    return true;
  }
  const rest = str.slice(k);
  return /^(?:true|false|null)(?=[\s,}\]])/.test(rest);
}

/**
 * Safely repair common LLM JSON syntax mistakes without fabricating values:
 * - Unescaped double quotes inside string values (e.g. `4" MS Pipe` -> `4\" MS Pipe`)
 * - Raw control characters (newlines/tabs) inside string literals
 * - Trailing commas before `}` or `]`
 */
export function repairMalformedJsonText(jsonSlice) {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < jsonSlice.length; i++) {
    const ch = jsonSlice[i];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        while (j < jsonSlice.length && /\s/.test(jsonSlice[j])) j++;
        const next = j < jsonSlice.length ? jsonSlice[j] : '';
        const looksLikeClosing =
          next === ':' ||
          next === '}' ||
          next === ']' ||
          next === '' ||
          (next === ',' && isValidPostCommaStart(jsonSlice, j));

        if (looksLikeClosing) {
          out += '"';
          inString = false;
        } else {
          out += '\\"';
        }
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') {
        inString = true;
        out += ch;
        continue;
      }
      if (ch === ',') {
        let j = i + 1;
        while (j < jsonSlice.length && /\s/.test(jsonSlice[j])) j++;
        if (jsonSlice[j] === '}' || jsonSlice[j] === ']') {
          continue; // drop trailing comma
        }
      }
      out += ch;
    }
  }

  return out;
}

export function extractJsonObjectStrict(raw) {
  const text = String(raw || '').trim();
  if (!text) throw new Error('Empty extraction output.');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Could not locate a JSON object in extraction output.');
  }
  const slice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch (firstErr) {
    try {
      return JSON.parse(repairMalformedJsonText(slice));
    } catch {
      throw firstErr;
    }
  }
}

/**
 * Parse financial numbers safely:
 * - Preserves numeric 0 (never turns 0 into null)
 * - Handles Indian grouping (e.g., "1,25,450.50") and currency prefixes ("₹", "Rs.", "INR", "$")
 * - Handles accounting negatives "(1,500.00)" or "-1,500.00"
 * - Strips trailing "%" when reading tax rates or percentages
 */
export function parseFinancialNumber(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Number(raw.toFixed(6)) : null;

  let s = String(raw).trim();
  if (!s || /^(-|--|n\/?a|nil|null|none|unreadable|missing)$/i.test(s)) return null;

  let isNegative = false;
  if (/^\(.*\)$/.test(s)) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  }

  s = s
    .replace(/(?:₹|\$|€|£|\bINR\b|\bRs\.?\b|\bUSD\b|\bEUR\b)/gi, '')
    .replace(/%/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  if (!s) return null;
  if (s.startsWith('-')) {
    isNegative = !isNegative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  const signed = isNegative ? -Math.abs(num) : num;
  return Number(signed.toFixed(6));
}

export function normalizeDatePreservingRaw(raw) {
  if (raw === null || raw === undefined) return { normalized: null, raw: null };
  const rawStr = String(raw).trim();
  if (!rawStr) return { normalized: null, raw: null };
  const normalized = normalizeDate(rawStr);
  return { normalized: normalized || null, raw: rawStr };
}

export function clampConfidence(val, fallback = 0.75) {
  if (val === null || val === undefined || val === '') return fallback;
  const num = typeof val === 'number' ? val : Number(String(val).replace('%', '').trim());
  if (!Number.isFinite(num)) return fallback;
  // Support 0..100 percentages if mistakenly returned as 85 instead of 0.85
  const scaled = num > 1 && num <= 100 ? num / 100 : num;
  return Number(Math.max(0, Math.min(1, scaled)).toFixed(3));
}

function cleanStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
}

const VALID_STATUS_SET = new Set(EXTRACTION_STATUSES);

/**
 * Validate raw parsed LLM JSON and produce a sanitized enterprise extraction object.
 * Returns { valid, errors, sanitized }.
 */
export function validateExtractionPayload(rawObj, { pageCount = 1, docType = 'invoice' } = {}) {
  const errors = [];
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    return { valid: false, errors: ['Root response must be a JSON object.'], sanitized: null };
  }

  if (!rawObj.header || typeof rawObj.header !== 'object' || Array.isArray(rawObj.header)) {
    errors.push('Missing or non-object "header" container.');
  }
  if (rawObj.line_items !== undefined && !Array.isArray(rawObj.line_items)) {
    errors.push('"line_items" must be an array.');
  }
  if (rawObj.confidence !== undefined && (typeof rawObj.confidence !== 'object' || Array.isArray(rawObj.confidence))) {
    errors.push('"confidence" must be an object when present.');
  }
  if (
    rawObj.financial_summary !== undefined &&
    (typeof rawObj.financial_summary !== 'object' || Array.isArray(rawObj.financial_summary))
  ) {
    errors.push('"financial_summary" must be an object when present.');
  }

  const rawConf =
    rawObj.confidence?.overall_confidence ?? rawObj.ocr_confidence;
  if (rawConf !== undefined && rawConf !== null) {
    const numConf = Number(rawConf);
    if (!Number.isFinite(numConf) || numConf < 0 || numConf > 100) {
      errors.push(`Invalid confidence value: ${rawConf}`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const hdr = rawObj.header || {};
  const fin = rawObj.financial_summary || {};
  const docMeta = rawObj.document_metadata || {};
  const confObj = rawObj.confidence || {};
  const overallConfidence = clampConfidence(confObj.overall_confidence ?? rawObj.ocr_confidence, 0.8);

  const datePair = normalizeDatePreservingRaw(hdr.document_date_raw ?? hdr.document_date ?? hdr.doc_date);
  const dueDatePair = normalizeDatePreservingRaw(hdr.due_date);

  const sanitizedLineItems = (Array.isArray(rawObj.line_items) ? rawObj.line_items : []).map((item, idx) => {
    const it = item && typeof item === 'object' ? item : {};
    return {
      line_number: Number.isFinite(Number(it.line_number)) ? Number(it.line_number) : idx + 1,
      item_description: cleanStr(it.item_description ?? it.description ?? it.product_description) || '',
      item_code: cleanStr(it.item_code ?? it.sku),
      hsn_sac: cleanStr(it.hsn_sac ?? it.hsn_code ?? it.hsn ?? it.classification_code),
      traceability_key: cleanStr(it.traceability_key ?? it.batch_number ?? it.lot_number ?? it.heat_number),
      quantity: parseFinancialNumber(it.quantity ?? it.qty),
      unit: cleanStr(it.unit ?? it.uom),
      weight: parseFinancialNumber(it.weight),
      unit_price: parseFinancialNumber(it.unit_price ?? it.unit_rate ?? it.rate),
      discount: parseFinancialNumber(it.discount),
      taxable_value: parseFinancialNumber(it.taxable_value ?? it.taxable_amount),
      tax_rate: parseFinancialNumber(it.tax_rate),
      cgst: parseFinancialNumber(it.cgst),
      sgst: parseFinancialNumber(it.sgst),
      igst: parseFinancialNumber(it.igst),
      cess: parseFinancialNumber(it.cess),
      total_amount: parseFinancialNumber(it.total_amount ?? it.line_total ?? it.amount),
      confidence: clampConfidence(it.confidence, overallConfidence),
      page: Number.isFinite(Number(it.page)) && Number(it.page) >= 1 ? Number(it.page) : 1
    };
  });

  const fieldEvidence = {};
  const rawEvidence = rawObj.field_evidence && typeof rawObj.field_evidence === 'object' ? rawObj.field_evidence : {};
  for (const [key, ev] of Object.entries(rawEvidence)) {
    if (!ev || typeof ev !== 'object') continue;
    const status = VALID_STATUS_SET.has(ev.status) ? ev.status : ev.value !== null && ev.value !== undefined ? 'extracted' : 'missing';
    fieldEvidence[key] = {
      value: ev.value ?? null,
      raw_value: ev.raw_value !== undefined ? cleanStr(ev.raw_value) : cleanStr(ev.value),
      confidence: clampConfidence(ev.confidence, status === 'extracted' ? overallConfidence : 0),
      page: Number.isFinite(Number(ev.page)) && Number(ev.page) >= 1 ? Number(ev.page) : 1,
      source_snippet: cleanStr(ev.source_snippet) || '',
      status
    };
  }

  const fieldConfidence = {};
  const rawFieldConf = confObj.field_confidence && typeof confObj.field_confidence === 'object' ? confObj.field_confidence : {};
  for (const [k, v] of Object.entries(rawFieldConf)) {
    fieldConfidence[k] = clampConfidence(v, overallConfidence);
  }
  for (const [k, ev] of Object.entries(fieldEvidence)) {
    if (fieldConfidence[k] === undefined) fieldConfidence[k] = ev.confidence;
  }

  const diag = rawObj.diagnostics && typeof rawObj.diagnostics === 'object' ? rawObj.diagnostics : {};
  const diagnostics = {
    missing_fields: Array.isArray(diag.missing_fields) ? diag.missing_fields.map(String) : [],
    unreadable_fields: Array.isArray(diag.unreadable_fields) ? diag.unreadable_fields.map(String) : [],
    ambiguous_fields: Array.isArray(diag.ambiguous_fields) ? diag.ambiguous_fields.map(String) : [],
    conflicting_values: Array.isArray(diag.conflicting_values) ? diag.conflicting_values : [],
    extraction_warnings: Array.isArray(diag.extraction_warnings) ? diag.extraction_warnings.map(String) : []
  };

  // Auto-populate unreadable/ambiguous lists from field_evidence when omitted
  for (const [k, ev] of Object.entries(fieldEvidence)) {
    if (ev.status === 'unreadable' && !diagnostics.unreadable_fields.includes(k)) {
      diagnostics.unreadable_fields.push(k);
    } else if (ev.status === 'ambiguous' && !diagnostics.ambiguous_fields.includes(k)) {
      diagnostics.ambiguous_fields.push(k);
    }
  }

  const rawCustomFields =
    rawObj.custom_fields && typeof rawObj.custom_fields === 'object' ? rawObj.custom_fields : {};

  const sanitizedHeader = {
    ...hdr,
    document_number: cleanStr(hdr.document_number ?? hdr.doc_number),
    document_date: datePair.normalized,
    document_date_raw: cleanStr(hdr.document_date_raw) ?? datePair.raw,
    due_date: dueDatePair.normalized,
    due_date_raw: cleanStr(hdr.due_date_raw) ?? dueDatePair.raw,
    invoice_number: cleanStr(hdr.invoice_number),
    purchase_order_number: cleanStr(
      hdr.purchase_order_number ??
        hdr.po_number ??
        hdr.party_order_number ??
        rawCustomFields.purchase_order_number ??
        rawCustomFields.po_number ??
        rawCustomFields.party_order_number
    ),
    sales_order_number: cleanStr(
      hdr.sales_order_number ??
        hdr.so_number ??
        rawCustomFields.sales_order_number ??
        rawCustomFields.so_number
    ),
    work_order_number: cleanStr(hdr.work_order_number ?? hdr.wo_number),
    eway_bill_number: cleanStr(
      hdr.eway_bill_number ??
        hdr.ewb_number ??
        rawCustomFields.eway_bill_number ??
        rawCustomFields.ewb_number
    ),
    lr_number: cleanStr(hdr.lr_number),
    irn: cleanStr(hdr.irn),
    ack_number: cleanStr(hdr.ack_number),
    supplier_name: cleanStr(hdr.supplier_name),
    supplier_gstin: cleanStr(hdr.supplier_gstin),
    supplier_pan: cleanStr(hdr.supplier_pan),
    supplier_address: cleanStr(hdr.supplier_address),
    buyer_name: cleanStr(hdr.buyer_name),
    recipient_gstin: cleanStr(hdr.recipient_gstin ?? hdr.buyer_gstin),
    recipient_pan: cleanStr(hdr.recipient_pan),
    bill_to: cleanStr(hdr.bill_to ?? hdr.bill_to_address),
    ship_to: cleanStr(hdr.ship_to ?? hdr.ship_to_address),
    place_of_supply: cleanStr(hdr.place_of_supply),
    state_code: cleanStr(hdr.state_code),
    reverse_charge: hdr.reverse_charge ?? null,
    vehicle_number: cleanStr(hdr.vehicle_number ?? hdr.vehicle_no),
    traceability_key: cleanStr(hdr.traceability_key ?? hdr.batch_number ?? hdr.coil_number ?? hdr.heat_number ?? hdr.lot_number),
    classification_code: cleanStr(hdr.classification_code ?? hdr.hsn_sac ?? hdr.hsn_code ?? hdr.hsn),
    product_description: cleanStr(hdr.product_description ?? hdr.description),
    quantity: parseFinancialNumber(hdr.quantity ?? hdr.qty),
    uom: cleanStr(hdr.uom ?? hdr.unit),
    weight: parseFinancialNumber(hdr.weight),
    unit_rate: parseFinancialNumber(hdr.unit_rate ?? hdr.rate ?? hdr.unit_price),
    payment_terms: cleanStr(hdr.payment_terms),
    currency: cleanStr(hdr.currency) || 'INR'
  };

  const sanitizedSummary = {
    subtotal: parseFinancialNumber(fin.subtotal),
    total_discount: parseFinancialNumber(fin.total_discount),
    total_taxable_value: parseFinancialNumber(fin.total_taxable_value ?? hdr.taxable_amount),
    total_cgst: parseFinancialNumber(fin.total_cgst ?? hdr.cgst),
    total_sgst: parseFinancialNumber(fin.total_sgst ?? hdr.sgst),
    total_igst: parseFinancialNumber(fin.total_igst ?? hdr.igst),
    total_cess: parseFinancialNumber(fin.total_cess ?? hdr.cess),
    total_tax_amount: parseFinancialNumber(fin.total_tax_amount ?? hdr.tax_amount),
    round_off: parseFinancialNumber(fin.round_off),
    grand_total: parseFinancialNumber(fin.grand_total ?? hdr.total_amount),
    amount_in_words: cleanStr(fin.amount_in_words)
  };

  // Compute total_tax_amount from components ONLY when total_tax_amount was absent and at least one tax component exists
  if (sanitizedSummary.total_tax_amount === null) {
    const parts = [sanitizedSummary.total_cgst, sanitizedSummary.total_sgst, sanitizedSummary.total_igst, sanitizedSummary.total_cess]
      .filter((v) => v !== null);
    if (parts.length > 0) {
      sanitizedSummary.total_tax_amount = Number(parts.reduce((a, b) => a + b, 0).toFixed(6));
    }
  }

  return {
    valid: true,
    errors: [],
    sanitized: {
      document_metadata: {
        detected_document_type: cleanStr(docMeta.detected_document_type) || docType,
        detected_document_subtype: cleanStr(docMeta.detected_document_subtype),
        document_language: cleanStr(docMeta.document_language) || 'en',
        page_count: Number.isFinite(Number(docMeta.page_count)) && Number(docMeta.page_count) >= 1
          ? Number(docMeta.page_count)
          : pageCount,
        multiple_documents_detected: Boolean(docMeta.multiple_documents_detected)
      },
      ocr_confidence: overallConfidence,
      confidence: {
        overall_confidence: overallConfidence,
        field_confidence: fieldConfidence,
        line_item_confidence: clampConfidence(confObj.line_item_confidence, overallConfidence)
      },
      header: sanitizedHeader,
      financial_summary: sanitizedSummary,
      line_items: sanitizedLineItems,
      custom_fields: rawObj.custom_fields && typeof rawObj.custom_fields === 'object' ? rawObj.custom_fields : {},
      field_evidence: fieldEvidence,
      diagnostics
    }
  };
}

/**
 * Derive aggregate quantity / unit_rate from line items ONLY when top-level header omitted them,
 * while strictly keeping header values untouched if present.
 */
export function buildLegacyFlatHeader(sanitized, { auditType = 'purchase', docType = 'invoice' } = {}) {
  const h = sanitized.header || {};
  const fin = sanitized.financial_summary || {};
  const items = Array.isArray(sanitized.line_items) ? sanitized.line_items : [];

  const isSalesCounterparty =
    auditType === 'sales' || ['sales_order', 'sales_invoice', 'lr', 'gate_pass', 'delivery_challan'].includes(docType);
  const isPoBuyerSide = docType === 'po';

  // Choose primary party & GSTIN cleanly based on document direction
  const partyName = isSalesCounterparty
    ? h.buyer_name || h.supplier_name || h.party_name || null
    : isPoBuyerSide
      ? h.supplier_name || h.buyer_name || h.party_name || null
      : h.supplier_name || h.buyer_name || h.party_name || null;

  const partyTaxId = isSalesCounterparty
    ? h.recipient_gstin || h.supplier_gstin || h.party_tax_id || null
    : h.supplier_gstin || h.recipient_gstin || h.party_tax_id || null;

  let quantity = h.quantity;
  let uom = h.uom;
  let unitRate = h.unit_rate;
  let classificationCode = h.classification_code;
  let productDescription = h.product_description;
  let traceabilityKey = h.traceability_key;

  if (items.length > 0) {
    if (quantity === null) {
      const qtys = items.map((i) => i.quantity).filter((q) => q !== null);
      if (qtys.length > 0) quantity = Number(qtys.reduce((a, b) => a + b, 0).toFixed(6));
    }
    if (!uom) uom = items.find((i) => i.unit)?.unit || null;
    if (unitRate === null && items.length === 1) unitRate = items[0].unit_price;
    if (!classificationCode) classificationCode = items.find((i) => i.hsn_sac)?.hsn_sac || null;
    if (!productDescription) productDescription = items.map((i) => i.item_description).filter(Boolean).slice(0, 3).join('; ') || null;
    if (!traceabilityKey) traceabilityKey = items.find((i) => i.traceability_key)?.traceability_key || null;
  }

  return {
    ...h,
    doc_number: h.document_number ?? h.doc_number ?? h.invoice_number ?? null,
    doc_date: h.document_date ?? h.doc_date ?? null,
    doc_date_raw: h.document_date_raw ?? null,
    invoice_number: h.invoice_number ?? (docType === 'invoice' || docType === 'sales_invoice' ? h.document_number : null),
    po_number: h.purchase_order_number ?? null,
    so_number: h.sales_order_number ?? null,
    wo_number: h.work_order_number ?? null,
    ewb_number: h.eway_bill_number ?? null,
    lr_number: h.lr_number ?? null,
    party_name: partyName,
    party_tax_id: partyTaxId,
    supplier_gstin: h.supplier_gstin,
    recipient_gstin: h.recipient_gstin,
    bill_to: h.bill_to,
    ship_to: h.ship_to,
    vehicle_number: h.vehicle_number,
    traceability_key: traceabilityKey,
    classification_code: classificationCode,
    product_description: productDescription,
    quantity,
    uom,
    weight: h.weight,
    unit_rate: unitRate,
    taxable_amount: fin.total_taxable_value ?? h.taxable_amount ?? null,
    tax_amount: fin.total_tax_amount ?? h.tax_amount ?? null,
    cgst: fin.total_cgst ?? null,
    sgst: fin.total_sgst ?? null,
    igst: fin.total_igst ?? null,
    cess: fin.total_cess ?? null,
    round_off: fin.round_off ?? null,
    total_amount: fin.grand_total ?? h.total_amount ?? null,
    currency: h.currency || 'INR'
  };
}
