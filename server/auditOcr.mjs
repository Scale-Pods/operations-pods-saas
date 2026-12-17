/**
 * P3 Document Extraction & OCR Adapter.
 *
 * Supports:
 * 1. Manual entry parity (0 OCR page credits consumed, confidence = 1.0)
 * 2. Pre-extracted n8n / ERP JSON payloads
 * 3. CSV / Excel spreadsheets via shared/sheetParse.mjs
 * 4. PDF & Image OCR via Anthropic Claude Vision/Document API (using ANTHROPIC_API_KEY)
 */
import XLSX from 'xlsx';
import { parseWorkbook } from '../shared/sheetParse.mjs';
import {
  buildExtractionSystemPrompt,
  buildExtractionUserPrompt,
  buildJsonRepairPrompt
} from './auditOcrPrompts.mjs';
import {
  buildLegacyFlatHeader,
  extractJsonObjectStrict,
  validateExtractionPayload
} from './auditOcrSchema.mjs';

export function estimatePageCount({ fileBase64 = '', mimeType = '', explicitPageCount = null } = {}) {
  if (explicitPageCount && Number(explicitPageCount) > 0) {
    return Math.ceil(Number(explicitPageCount));
  }
  if (!fileBase64) return 1;
  if (String(mimeType).includes('pdf')) {
    try {
      const buf = Buffer.from(fileBase64, 'base64').toString('latin1');
      const matches = buf.match(/\/Type\s*\/Page\b/g);
      if (matches && matches.length > 0) return matches.length;
    } catch {
      return 1;
    }
  }
  return 1;
}

function isSpreadsheetFile(fileName = '', mimeType = '') {
  const lower = String(fileName).toLowerCase();
  const m = String(mimeType).toLowerCase();
  return (
    lower.endsWith('.csv') ||
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    m.includes('spreadsheet') ||
    m.includes('excel') ||
    m.includes('csv')
  );
}

function normalizeExtractedRow(row = {}) {
  const header = {};
  const map = [
    [['doc_number', 'invoice_number', 'invoice_no', 'po_number', 'so_number', 'wo_number', 'ewb_number', 'lr_number', 'grn_number'], 'doc_number'],
    [['doc_date', 'invoice_date', 'po_date', 'so_date', 'lr_date', 'ewb_date', 'grn_date', 'date'], 'doc_date'],
    [['party_name', 'supplier_name', 'customer_name', 'vendor_name', 'consigner_name', 'consignee_name'], 'party_name'],
    [['party_tax_id', 'gstin', 'supplier_gstin', 'customer_gstin', 'tax_id'], 'party_tax_id'],
    [['traceability_key', 'batch_number', 'batch_code', 'coil_number', 'heat_number', 'lot_number'], 'traceability_key'],
    [['invoice_number', 'supplier_invoice_no', 'inv_number'], 'invoice_number'],
    [['so_number', 'order_number', 'inv_order_number'], 'so_number'],
    [['vehicle_number', 'vehicle_no'], 'vehicle_number'],
    [['classification_code', 'hsn_code', 'hsn'], 'classification_code'],
    [['product_description', 'description', 'product_name', 'item_name', 'material_description'], 'product_description'],
    [['quantity', 'qty', 'received_quantity'], 'quantity'],
    [['uom', 'quantity_unit', 'unit'], 'uom'],
    [['weight', 'gross_weight', 'net_weight'], 'weight'],
    [['unit_rate', 'rate', 'price'], 'unit_rate'],
    [['taxable_amount', 'subtotal'], 'taxable_amount'],
    [['tax_amount'], 'tax_amount'],
    [['total_amount', 'amount', 'final_amount'], 'total_amount'],
    [['bill_to', 'bill_to_address'], 'bill_to'],
    [['ship_to', 'ship_to_address'], 'ship_to']
  ];

  const entries = Object.entries(row).reduce((acc, [k, v]) => {
    acc[String(k).trim().toLowerCase().replace(/[\s\-()]+/g, '_')] = v;
    return acc;
  }, {});

  for (const [aliases, target] of map) {
    if (header[target] !== undefined) continue;
    for (const a of aliases) {
      if (entries[a] !== undefined && entries[a] !== null && String(entries[a]).trim() !== '') {
        header[target] = entries[a];
        break;
      }
    }
  }

  return { ...entries, ...header };
}

async function postAnthropicMessages({ anthropicKey, model, maxTokens, systemPrompt, contentBlocks, fetchFn = fetch, signal }) {
  return fetchFn('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': anthropicKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: contentBlocks }]
    })
  });
}

async function resolveFallbackSonnetModel(anthropicKey, failedModel, fetchFn = fetch, signal) {
  try {
    const res = await fetchFn('https://api.anthropic.com/v1/models', {
      signal,
      headers: {
        'x-api-key': anthropicKey,
        'anthropic-version': '2023-06-01'
      }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const ids = (data?.data || []).map((m) => String(m.id || '')).filter((id) => id && id !== failedModel);
    return (
      ids.find((id) => /claude-sonnet-/i.test(id)) ||
      ids.find((id) => /sonnet/i.test(id)) ||
      ids.find((id) => /^claude-/i.test(id)) ||
      null
    );
  } catch {
    return null;
  }
}

function parseAndValidateExtractionText(rawText, { pageCount = 1, docType = 'invoice' } = {}) {
  try {
    const parsed = extractJsonObjectStrict(rawText);
    const check = validateExtractionPayload(parsed, { pageCount, docType });
    return {
      ok: check.valid,
      errors: check.errors,
      sanitized: check.sanitized
    };
  } catch (err) {
    return {
      ok: false,
      errors: [err?.message || 'Malformed JSON output from extraction model.'],
      sanitized: null
    };
  }
}

export async function callAnthropicOcr({
  anthropicKey,
  docType = 'invoice',
  docTypeLabel = '',
  docSubtype = '',
  auditType = '',
  fileBase64 = '',
  mimeType = '',
  fileName = '',
  rawText = '',
  fieldSchema = [],
  itemSchema = [],
  pageCountHint = 1,
  fetchFn = fetch,
  signal
}) {
  let activeModel = process.env.ANTHROPIC_OCR_MODEL || 'claude-sonnet-5-5';
  const expectedFields = [
    'document_number',
    'document_date',
    'due_date',
    'invoice_number',
    'purchase_order_number',
    'sales_order_number',
    'work_order_number',
    'eway_bill_number',
    'lr_number',
    'irn',
    'ack_number',
    'supplier_name',
    'supplier_gstin',
    'supplier_pan',
    'buyer_name',
    'recipient_gstin',
    'bill_to',
    'ship_to',
    'place_of_supply',
    'state_code',
    'reverse_charge',
    'vehicle_number',
    'classification_code',
    'traceability_key',
    'product_description',
    'quantity',
    'uom',
    'weight',
    'unit_rate',
    'subtotal',
    'total_discount',
    'total_taxable_value',
    'total_cgst',
    'total_sgst',
    'total_igst',
    'total_cess',
    'total_tax_amount',
    'round_off',
    'grand_total',
    'amount_in_words',
    'currency',
    ...(fieldSchema || []).map((f) => f.key),
    ...(itemSchema || []).map((f) => f.key)
  ];

  const systemPrompt = buildExtractionSystemPrompt({ docType, auditType });
  const userPrompt = buildExtractionUserPrompt({
    docType,
    docTypeLabel,
    docSubtype,
    auditType,
    fieldSchema,
    itemSchema,
    expectedFields,
    rawText,
    fileName,
    mimeType,
    pageCountHint
  });

  const contentBlocks = [];
  if (fileBase64) {
    const cleanMime = String(mimeType || 'application/pdf').toLowerCase();
    if (cleanMime.includes('pdf')) {
      contentBlocks.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 }
      });
    } else if (cleanMime.startsWith('image/')) {
      contentBlocks.push({
        type: 'image',
        source: { type: 'base64', media_type: cleanMime, data: fileBase64 }
      });
    }
  }

  contentBlocks.push({ type: 'text', text: userPrompt });

  if (signal?.aborted) {
    throw new Error('Extraction cancelled by user.');
  }
  const maxTokens = Number(process.env.ANTHROPIC_OCR_MAX_TOKENS || 4096);
  let res = await postAnthropicMessages({
    anthropicKey,
    model: activeModel,
    maxTokens,
    systemPrompt,
    contentBlocks,
    fetchFn,
    signal
  });

  if (res.status === 404) {
    if (signal?.aborted) {
      throw new Error('Extraction cancelled by user.');
    }
    const fallbackModel = await resolveFallbackSonnetModel(anthropicKey, activeModel, fetchFn, signal);
    if (fallbackModel) {
      activeModel = fallbackModel;
      res = await postAnthropicMessages({
        anthropicKey,
        model: activeModel,
        maxTokens,
        systemPrompt,
        contentBlocks,
        fetchFn,
        signal
      });
    }
  }

  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`OCR extraction failed (${res.status}): ${msg}`);
  }

  const data = await res.json();
  const firstText = data?.content?.find((b) => b.type === 'text')?.text || '';
  const hitMaxTokens = data?.stop_reason === 'max_tokens';
  const initialCheck = parseAndValidateExtractionText(firstText, { pageCount: pageCountHint, docType });
  if (initialCheck.ok && initialCheck.sanitized && !hitMaxTokens) {
    return initialCheck.sanitized;
  }

  // Controlled single repair/retry pass; bumps to 8192 and keeps attachments if truncated at max_tokens
  const repairMaxTokens = hitMaxTokens ? Math.max(maxTokens, 8192) : maxTokens;
  const repairPromptText = buildJsonRepairPrompt({
    rawOutput: firstText,
    validationErrors: initialCheck.errors,
    stopReason: data?.stop_reason || ''
  });
  const repairContentBlocks = hitMaxTokens
    ? [...contentBlocks.slice(0, -1), { type: 'text', text: repairPromptText }]
    : [{ type: 'text', text: repairPromptText }];

  if (signal?.aborted) {
    throw new Error('Extraction cancelled by user.');
  }
  const repairRes = await postAnthropicMessages({
    anthropicKey,
    model: activeModel,
    maxTokens: repairMaxTokens,
    systemPrompt: `${systemPrompt}\n\nSTRICT REPAIR MODE: Output ONLY a repaired valid JSON object matching the exact schema.`,
    contentBlocks: repairContentBlocks,
    fetchFn,
    signal
  });

  if (!repairRes.ok) {
    throw new Error(`OCR extraction returned invalid structure (${initialCheck.errors.join('; ')})`);
  }

  const repairData = await repairRes.json();
  const repairedText = repairData?.content?.find((b) => b.type === 'text')?.text || '';
  const repairCheck = parseAndValidateExtractionText(repairedText, { pageCount: pageCountHint, docType });
  if (!repairCheck.ok || !repairCheck.sanitized) {
    if (repairData?.stop_reason === 'max_tokens') {
      throw new Error(
        `OCR extraction exceeded maximum output token limit (${repairMaxTokens}). Split large multi-page documents into smaller files or upload CSV/Excel.`
      );
    }
    throw new Error(`OCR extraction failed schema validation after repair: ${repairCheck.errors.join('; ')}`);
  }

  repairCheck.sanitized.diagnostics.extraction_warnings = [
    ...(repairCheck.sanitized.diagnostics.extraction_warnings || []),
    hitMaxTokens
      ? `Extraction retried with expanded ${repairMaxTokens} token ceiling after hitting max_tokens.`
      : 'Extraction output required JSON structure repair retry.'
  ];
  return repairCheck.sanitized;
}

/**
 * Extract structured fields from an uploaded file, manual payload, or n8n payload.
 */
export async function extractAuditDocument({
  doc = {},
  fieldSchema = [],
  itemSchema = [],
  anthropicKey = '',
  auditType = '',
  docTypeLabel = '',
  fetchFn = fetch,
  signal
} = {}) {
  const sourceMode = String(doc.source_mode || 'ocr').toLowerCase();
  const preHeader = doc.extracted_header || doc.header || doc.fields || null;
  const hasBinaryUpload = Boolean(doc.fileBase64);
  const hasRawText = Boolean(doc.rawText && String(doc.rawText).trim());

  // 1. Manual entry or pre-parsed JSON (from UI form or n8n workflow)
  if (sourceMode === 'manual' || (preHeader && !hasBinaryUpload && !hasRawText)) {
    const normalized = normalizeExtractedRow({ ...(preHeader || {}), ...(doc.custom_fields || {}) });
    return {
      source_mode: sourceMode,
      doc_type: String(doc.doc_type || 'invoice').toLowerCase(),
      page_count: sourceMode === 'manual' ? 0 : estimatePageCount({ explicitPageCount: doc.page_count }),
      ocr_confidence: doc.ocr_confidence !== undefined && doc.ocr_confidence !== null ? Number(doc.ocr_confidence) : 1.0,
      extracted_header: normalized,
      line_items: Array.isArray(doc.line_items) ? doc.line_items : [],
      custom_fields: doc.custom_fields || {},
      source_data: doc.source_data || preHeader || {}
    };
  }

  // 2. CSV / Excel spreadsheet upload
  if (hasBinaryUpload && isSpreadsheetFile(doc.fileName, doc.mimeType)) {
    const bytes = Buffer.from(doc.fileBase64, 'base64');
    const isCsv = String(doc.fileName || '').toLowerCase().endsWith('.csv') || String(doc.mimeType || '').includes('csv');
    const tabs = parseWorkbook(XLSX, isCsv ? bytes.toString('utf8') : new Uint8Array(bytes), { isText: isCsv });
    const firstTab = tabs[0];
    if (!firstTab || !firstTab.rows || firstTab.rows.length === 0) {
      throw new Error(`Spreadsheet "${doc.fileName || 'upload'}" contained no readable rows.`);
    }
    const header = normalizeExtractedRow(firstTab.rows[0]);
    return {
      source_mode: sourceMode === 'n8n' ? 'n8n' : 'sheet',
      doc_type: String(doc.doc_type || 'erp_record').toLowerCase(),
      page_count: 1,
      ocr_confidence: 1.0,
      extracted_header: header,
      line_items: firstTab.rows,
      custom_fields: doc.custom_fields || {},
      source_data: { tabName: firstTab.name, headers: firstTab.headers, rows: firstTab.rows }
    };
  }

  // 3. OCR extraction (PDF / Image / raw OCR text)
  const key = (anthropicKey || process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) {
    throw new Error('ANTHROPIC_API_KEY is required for PDF/image OCR extraction. Configure it in .env, upload CSV/XLSX, or use manual entry.');
  }

  const pageCount = estimatePageCount({
    fileBase64: doc.fileBase64,
    mimeType: doc.mimeType,
    explicitPageCount: doc.page_count
  });

  const docType = String(doc.doc_type || 'invoice').toLowerCase();
  const sanitized = await callAnthropicOcr({
    anthropicKey: key,
    docType,
    docTypeLabel,
    docSubtype: doc.doc_subtype || '',
    auditType,
    fileBase64: doc.fileBase64,
    mimeType: doc.mimeType,
    fileName: doc.fileName || '',
    rawText: doc.rawText || '',
    fieldSchema,
    itemSchema,
    pageCountHint: pageCount,
    fetchFn,
    signal
  });

  const flatHeader = buildLegacyFlatHeader(sanitized, { auditType, docType });
  const header = normalizeExtractedRow(flatHeader);
  return {
    source_mode: sourceMode,
    doc_type: docType,
    page_count: Math.max(pageCount, sanitized.document_metadata?.page_count || 1),
    ocr_confidence: sanitized.ocr_confidence,
    extracted_header: header,
    line_items: sanitized.line_items,
    custom_fields: sanitized.custom_fields,
    source_data: sanitized
  };
}
