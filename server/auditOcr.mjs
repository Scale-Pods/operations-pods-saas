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

export function estimateDocumentPages(doc = {}) {
  const sourceMode = String(doc.source_mode || 'ocr').toLowerCase();
  const preHeader = doc.extracted_header || doc.header || doc.fields || null;
  const hasBinaryUpload = Boolean(doc.fileBase64 || doc.storage_path);
  const hasRawText = Boolean(doc.rawText && String(doc.rawText).trim());

  if (sourceMode === 'manual') return 0;
  if (preHeader && !hasBinaryUpload && !hasRawText) {
    return doc.page_count ? Math.max(0, Math.ceil(Number(doc.page_count))) : 1;
  }
  if (hasBinaryUpload && isSpreadsheetFile(doc.fileName, doc.mimeType)) return 1;
  return estimatePageCount({
    fileBase64: doc.fileBase64,
    mimeType: doc.mimeType,
    explicitPageCount: doc.page_count
  });
}

export async function mapWithConcurrency(items = [], limit = 3, worker) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const cap = Math.max(1, Math.min(Number(limit) || 1, list.length));
  const results = new Array(list.length);
  let cursor = 0;

  async function next() {
    while (cursor < list.length) {
      const idx = cursor++;
      results[idx] = await worker(list[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: cap }, () => next()));
  return results;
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

let activeOcrRequests = 0;
const ocrWaitQueue = [];

function acquireOcrSlot(signal) {
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('Extraction cancelled by user.'), { name: 'AbortError' }));
  }
  const limit = Math.max(1, Number(process.env.ANTHROPIC_OCR_CONCURRENCY || 4));
  if (activeOcrRequests < limit) {
    activeOcrRequests += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const entry = {
      resolve: () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        activeOcrRequests += 1;
        resolve();
      },
      reject
    };
    const onAbort = () => {
      const idx = ocrWaitQueue.indexOf(entry);
      if (idx >= 0) ocrWaitQueue.splice(idx, 1);
      reject(Object.assign(new Error('Extraction cancelled by user.'), { name: 'AbortError' }));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    ocrWaitQueue.push(entry);
  });
}

function releaseOcrSlot() {
  activeOcrRequests = Math.max(0, activeOcrRequests - 1);
  const next = ocrWaitQueue.shift();
  if (next) next.resolve();
}

function createTimedSignal(callerSignal, timeoutMs) {
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
      return { signal: controller.signal, cleanup: () => {} };
    }
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(new Error(`Anthropic OCR request timed out after ${timeoutMs}ms`)), timeoutMs) : null;
  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
    }
  };
}

function abortableDelay(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('Extraction cancelled by user.'), { name: 'AbortError' }));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Extraction cancelled by user.'), { name: 'AbortError' }));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfterMs(res, attempt) {
  const raw = res?.headers?.get?.('retry-after');
  const sec = raw ? Number(raw) : NaN;
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(sec * 1000, 15000);
  }
  const base = Number(process.env.ANTHROPIC_OCR_RETRY_BASE_MS || 800);
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(base * 2 ** attempt + jitter, 12000);
}

async function postAnthropicMessages({ anthropicKey, model, maxTokens, systemPrompt, contentBlocks, fetchFn = fetch, signal }) {
  const timeoutMs = Number(process.env.ANTHROPIC_OCR_TIMEOUT_MS || 90000);
  const maxRetries = Math.max(0, Number(process.env.ANTHROPIC_OCR_MAX_RETRIES || 2));
  const systemPayload =
    typeof systemPrompt === 'string' && systemPrompt.trim()
      ? [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }]
      : systemPrompt;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    await acquireOcrSlot(signal);
    const timed = createTimedSignal(signal, timeoutMs);
    let res;
    try {
      res = await fetchFn('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: timed.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          system: systemPayload,
          messages: [{ role: 'user', content: contentBlocks }]
        })
      });
    } catch (err) {
      timed.cleanup();
      releaseOcrSlot();
      if (signal?.aborted) throw err;
      if (attempt < maxRetries && !signal?.aborted) {
        await abortableDelay(parseRetryAfterMs(null, attempt), signal);
        continue;
      }
      throw err;
    }
    timed.cleanup();
    releaseOcrSlot();

    if ([429, 503, 529].includes(res.status) && attempt < maxRetries) {
      await abortableDelay(parseRetryAfterMs(res, attempt), signal);
      continue;
    }
    return res;
  }
}

function isHaikuModel(modelId) {
  return /haiku/i.test(String(modelId || ''));
}

async function resolveFallbackModel(anthropicKey, failedModel, fetchFn = fetch, signal, { preferSameFamily = true } = {}) {
  const timed = createTimedSignal(signal, 15000);
  try {
    const res = await fetchFn('https://api.anthropic.com/v1/models', {
      signal: timed.signal,
      headers: {
        'x-api-key': anthropicKey,
        'anthropic-version': '2023-06-01'
      }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const ids = (data?.data || []).map((m) => String(m.id || '')).filter((id) => id && id !== failedModel);
    if (preferSameFamily && isHaikuModel(failedModel)) {
      return (
        ids.find((id) => /claude-haiku-/i.test(id)) ||
        ids.find((id) => /haiku/i.test(id)) ||
        ids.find((id) => /claude-sonnet-/i.test(id)) ||
        ids.find((id) => /sonnet/i.test(id)) ||
        ids.find((id) => /^claude-/i.test(id)) ||
        null
      );
    }
    return (
      ids.find((id) => /claude-sonnet-/i.test(id)) ||
      ids.find((id) => /sonnet/i.test(id)) ||
      ids.find((id) => /^claude-/i.test(id)) ||
      null
    );
  } catch {
    return null;
  } finally {
    timed.cleanup();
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

async function sendModelWith404Fallback({
  anthropicKey,
  model,
  maxTokens,
  systemPrompt,
  contentBlocks,
  fetchFn,
  signal,
  preferSameFamily = true
}) {
  let activeModel = model;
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
    const fallbackModel = await resolveFallbackModel(anthropicKey, activeModel, fetchFn, signal, { preferSameFamily });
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
  return { res, activeModel };
}

function getHaikuEscalationReason(sanitized, confidenceThreshold) {
  if (!sanitized) return 'invalid JSON or schema validation failure';
  const conf = Number(sanitized.ocr_confidence ?? sanitized.confidence?.overall_confidence ?? 0);
  if (conf < confidenceThreshold) {
    return `low OCR confidence (${conf.toFixed(2)} < ${confidenceThreshold.toFixed(2)})`;
  }
  const unreadable = sanitized.diagnostics?.unreadable_fields || [];
  if (unreadable.length > 0) {
    return `unreadable field(s): ${unreadable.join(', ')}`;
  }
  const conflicts = sanitized.diagnostics?.conflicting_values || [];
  if (conflicts.length > 0) {
    return 'conflicting document values detected';
  }
  const detectedPages = Number(sanitized.document_metadata?.page_count || 1);
  if (detectedPages > 2) {
    return `multi-page document (${detectedPages} pages)`;
  }
  return '';
}

async function runSingleOrRepairExtraction({
  anthropicKey,
  model,
  maxTokens,
  systemPrompt,
  contentBlocks,
  pageCountHint,
  docType,
  fetchFn,
  signal,
  allowRepair = true
}) {
  const { res, activeModel } = await sendModelWith404Fallback({
    anthropicKey,
    model,
    maxTokens,
    systemPrompt,
    contentBlocks,
    fetchFn,
    signal
  });

  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`OCR extraction failed (${res.status}): ${msg}`);
  }

  const data = await res.json();
  const firstText = data?.content?.find((b) => b.type === 'text')?.text || '';
  const hitMaxTokens = data?.stop_reason === 'max_tokens';
  const initialCheck = parseAndValidateExtractionText(firstText, { pageCount: pageCountHint, docType });
  if (initialCheck.ok && initialCheck.sanitized && !hitMaxTokens) {
    return { sanitized: initialCheck.sanitized, activeModel, escalatedReason: '' };
  }

  if (!allowRepair) {
    return {
      sanitized: null,
      activeModel,
      escalatedReason: hitMaxTokens ? 'truncated at max_tokens' : `invalid structure (${initialCheck.errors.join('; ')})`
    };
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
  return { sanitized: repairCheck.sanitized, activeModel, escalatedReason: '' };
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
  const primaryModel = process.env.ANTHROPIC_OCR_MODEL || 'claude-sonnet-5-5';
  const sonnetModel = process.env.ANTHROPIC_OCR_SONNET_MODEL || 'claude-sonnet-5-5';
  const escalationConfidence = Number(process.env.ANTHROPIC_OCR_ESCALATION_CONFIDENCE || 0.8);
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
  const hybridHaikuMode = isHaikuModel(primaryModel);

  // Skip Haiku upfront for multi-page documents (> 2 pages) and route straight to Sonnet
  if (hybridHaikuMode && pageCountHint > 2) {
    const directSonnet = await runSingleOrRepairExtraction({
      anthropicKey,
      model: sonnetModel,
      maxTokens,
      systemPrompt,
      contentBlocks,
      pageCountHint,
      docType,
      fetchFn,
      signal,
      allowRepair: true
    });
    directSonnet.sanitized.diagnostics.extraction_warnings = [
      ...(directSonnet.sanitized.diagnostics.extraction_warnings || []),
      `Routed directly to ${directSonnet.activeModel} (${pageCountHint} pages > 2).`
    ];
    return directSonnet.sanitized;
  }

  if (hybridHaikuMode) {
    const fastPass = await runSingleOrRepairExtraction({
      anthropicKey,
      model: primaryModel,
      maxTokens,
      systemPrompt,
      contentBlocks,
      pageCountHint,
      docType,
      fetchFn,
      signal,
      allowRepair: false
    });

    const reason = fastPass.escalatedReason || getHaikuEscalationReason(fastPass.sanitized, escalationConfidence);
    if (!reason) {
      return fastPass.sanitized;
    }

    // Escalate cleanly to Sonnet only when Haiku produced invalid/low-confidence/multi-page output
    if (!isHaikuModel(fastPass.activeModel) && fastPass.sanitized) {
      // 404 fallback already landed on a Sonnet model during the first call
      return fastPass.sanitized;
    }
    const targetSonnet = isHaikuModel(sonnetModel) ? 'claude-sonnet-5-5' : sonnetModel;
    const escalated = await runSingleOrRepairExtraction({
      anthropicKey,
      model: targetSonnet,
      maxTokens,
      systemPrompt,
      contentBlocks,
      pageCountHint,
      docType,
      fetchFn,
      signal,
      allowRepair: true
    });
    escalated.sanitized.diagnostics.extraction_warnings = [
      ...(escalated.sanitized.diagnostics.extraction_warnings || []),
      `Escalated from ${fastPass.activeModel} to ${escalated.activeModel} (${reason}).`
    ];
    return escalated.sanitized;
  }

  const standard = await runSingleOrRepairExtraction({
    anthropicKey,
    model: primaryModel,
    maxTokens,
    systemPrompt,
    contentBlocks,
    pageCountHint,
    docType,
    fetchFn,
    signal,
    allowRepair: true
  });
  return standard.sanitized;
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
