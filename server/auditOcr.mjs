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

function extractJsonObject(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Could not parse JSON from extraction output.');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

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

async function callAnthropicOcr({ anthropicKey, docType, fileBase64, mimeType, rawText, fieldSchema = [], itemSchema = [] }) {
  const model = process.env.ANTHROPIC_OCR_MODEL || 'claude-sonnet-4-20250514';
  const expectedFields = [
    'doc_number',
    'doc_date',
    'invoice_number',
    'so_number',
    'wo_number',
    'party_name',
    'party_tax_id',
    'bill_to',
    'ship_to',
    'vehicle_number',
    'classification_code',
    'traceability_key',
    'product_description',
    'quantity',
    'uom',
    'weight',
    'unit_rate',
    'taxable_amount',
    'tax_amount',
    'total_amount',
    'currency',
    ...(fieldSchema || []).map((f) => f.key),
    ...(itemSchema || []).map((f) => f.key)
  ];

  const systemPrompt =
    'You are a strict B2B document OCR extraction engine. Extract only what is visible on the document; never invent values. Return strictly valid JSON with keys: "ocr_confidence" (number 0..1), "header" (object), "line_items" (array of objects), "custom_fields" (object).';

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

  contentBlocks.push({
    type: 'text',
    text: `Document type: ${docType}\nTarget header/spec fields: ${[...new Set(expectedFields)].join(', ')}\n${rawText ? `\nDocument text:\n${rawText}` : ''}\nReturn JSON only.`
  });

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': anthropicKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: systemPrompt,
      messages: [{ role: 'user', content: contentBlocks }]
    })
  });

  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`OCR extraction failed (${res.status}): ${msg}`);
  }

  const data = await res.json();
  const text = data?.content?.find((b) => b.type === 'text')?.text || '{}';
  return extractJsonObject(text);
}

/**
 * Extract structured fields from an uploaded file, manual payload, or n8n payload.
 */
export async function extractAuditDocument({ doc = {}, fieldSchema = [], itemSchema = [], anthropicKey = '' } = {}) {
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

  const parsed = await callAnthropicOcr({
    anthropicKey: key,
    docType: doc.doc_type || 'invoice',
    fileBase64: doc.fileBase64,
    mimeType: doc.mimeType,
    rawText: doc.rawText,
    fieldSchema,
    itemSchema
  });

  const header = normalizeExtractedRow(parsed.header || {});
  return {
    source_mode: sourceMode,
    doc_type: String(doc.doc_type || 'invoice').toLowerCase(),
    page_count: pageCount,
    ocr_confidence: Number(parsed.ocr_confidence ?? 0.85),
    extracted_header: header,
    line_items: Array.isArray(parsed.line_items) ? parsed.line_items : [],
    custom_fields: parsed.custom_fields || {},
    source_data: parsed
  };
}
