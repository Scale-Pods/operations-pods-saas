/**
 * Modular AI Prompt Architecture for P3 Document Extraction (Layer 1).
 *
 * Strictly separates document extraction from downstream audit judgment:
 * - Core system instructions (document intelligence, strict grounding, GST/financial literacy, line items, multi-page, JSON-only)
 * - Document-type-specific extraction instructions
 * - Organization-specific dynamic schema & field instructions
 * - Dynamic user prompt construction & JSON repair prompt
 */

export const EXTRACTION_STATUSES = ['extracted', 'missing', 'unreadable', 'ambiguous'];

export const DOC_TYPE_GUIDANCE = {
  invoice: {
    label: 'Purchase / Supplier Tax Invoice',
    instructions: [
      'Identify the Supplier (Issuer) vs Recipient (Bill-To / Ship-To). Set supplier_* from the issuer header and buyer/recipient details from Bill-To.',
      'Capture Invoice Number (document_number), Invoice Date, IRN, Acknowledgement Number, PO Number, E-Way Bill / LR reference if printed.',
      'Extract both Supplier GSTIN/PAN and Recipient GSTIN, Place of Supply, State Code, and Reverse Charge indicator.',
      'Separate line-item taxes (CGST/SGST/IGST/Cess) from invoice-level summary totals in financial_summary.'
    ]
  },
  sales_invoice: {
    label: 'Sales / Outbound Tax Invoice',
    instructions: [
      'Issuer is the selling company; Buyer/Customer is the billed party. Capture Customer Name (buyer_name) and Recipient GSTIN.',
      'Look closely for Sales Order Number (sales_order_number), Customer PO / Party Order Number (purchase_order_number), Work Order reference, and dispatch/vehicle details.',
      'Extract itemized rates, discounts, taxable value, tax breakup (CGST/SGST/IGST/Cess), round-off, and grand total.'
    ]
  },
  tax_invoice: {
    label: 'Tax Invoice (General B2B)',
    instructions: [
      'Treat as a formal GST/VAT Tax Invoice: extract supplier and buyer GSTIN/PAN, place of supply, HSN/SAC per item, tax rates, CGST/SGST/IGST/Cess, and amount in words.',
      'Flag if taxable value + taxes + round-off visibly conflict with printed grand total without altering any printed number.'
    ]
  },
  credit_note: {
    label: 'Credit Note',
    instructions: [
      'Extract Credit Note Number (document_number), Credit Note Date, and Original Invoice Reference (invoice_number).',
      'Preserve negative signs or credit-note values faithfully rather than forcing positive totals; record printed reason/remarks in warnings if relevant.'
    ]
  },
  debit_note: {
    label: 'Debit Note',
    instructions: [
      'Extract Debit Note Number (document_number), Debit Note Date, Original Invoice Reference (invoice_number), supplier/buyer GSTIN, and GST breakup.',
      'Preserve negative or adjustment signage exactly as printed.'
    ]
  },
  po: {
    label: 'Purchase Order (PO)',
    instructions: [
      'Buyer is the issuing company; Supplier/Vendor is the addressed party. Capture Vendor Name and GSTIN carefully.',
      'Extract PO Number (document_number), PO Date, Delivery Terms, Payment Terms, approved item descriptions, quantities, UOM, and contracted unit rates.'
    ]
  },
  sales_order: {
    label: 'Sales Order (SO)',
    instructions: [
      'Extract SO Number (document_number), SO Date, Customer PO / Party Order Number (purchase_order_number), Customer Name, broker details if any, payment/delivery terms.',
      'Preserve technical/product spec columns (dimensions, grade, composition, custom tolerances) as line-item attributes or custom_fields.'
    ]
  },
  work_order: {
    label: 'Work / Production Order (WO)',
    instructions: [
      'Extract WO Number (document_number), Linked Sales Order Number (sales_order_number), batch/lot/heat numbers (traceability_key), planned/produced quantities, and specs.'
    ]
  },
  grn: {
    label: 'Goods Received Note (GRN)',
    instructions: [
      'Extract GRN Number (document_number), Receiving Date, Referenced Supplier Invoice Number (invoice_number), PO Number, Supplier Name, and received quantities/weights.',
      'Capture batch, lot, coil, or heat numbers printed against received stock in traceability_key and per line item.'
    ]
  },
  eway_bill: {
    label: 'E-Way Bill',
    instructions: [
      'Extract the 12-digit E-Way Bill Number (document_number & eway_bill_number), EWB Date / Valid Upto, Linked Document/Invoice Number (invoice_number).',
      'Capture Consignor/Recipient GSTIN, Vehicle Number (Part-B transport details), Transporter Name/ID, HSN Code, Distance, Taxable Value, and Total Invoice Value.'
    ]
  },
  lr: {
    label: 'Lorry Receipt (LR / Consignment Note)',
    instructions: [
      'Extract LR Number (document_number & lr_number), LR Date, Linked Invoice Number(s) (invoice_number), EWB Number, Vehicle Number, Transporter Name.',
      'Capture Consignor, Consignee, Origin, Destination, Number of Packages, Net/Gross/Charged Weight, and Freight Value.'
    ]
  },
  delivery_challan: {
    label: 'Delivery Challan / Gate Pass',
    instructions: [
      'Extract Challan / Gate Pass Number (document_number), Date, Consignor/Consignee, Vehicle Number, Order/Invoice Reference, Material Description, Quantity, and Gross/Net Weight.'
    ]
  },
  gate_pass: {
    label: 'Gate Pass',
    instructions: [
      'Extract Gate Pass Number, Date, Vehicle Number, Driver Name, SO/PO Reference, Product/Grade, Batch/Coil Number, Quantity, and Gross/Net Weight.'
    ]
  },
  weight_slip: {
    label: 'Weighbridge / Weight Slip',
    instructions: [
      'Extract Slip Number, Date/Time, Vehicle Number, Party Name, Gross Weight, Tare Weight, Net Weight, and Weight Unit.'
    ]
  },
  packing_list: {
    label: 'Packing List',
    instructions: [
      'Extract Packing List Number, Linked Invoice/Order Number, total packages/bundles, net weight, gross weight, batch/lot/coil numbers, and itemized quantities.'
    ]
  },
  quality_cert: {
    label: 'Quality / Test Certificate (MTC / CoA)',
    instructions: [
      'Extract Certificate Number (document_number), Issue Date, Batch/Lot/Heat/Coil Number (traceability_key), Material Grade/Standard, Chemical/Mechanical/Lab test values, and Certified Quantity.'
    ]
  },
  gst_return: {
    label: 'GST Return / GSTR Summary',
    instructions: [
      'Extract Filing Period, GSTIN, Invoice entries in line_items (invoice_number, date, counterparty_gstin, taxable_value, igst, cgst, sgst, cess, total_amount).'
    ]
  },
  erp_record: {
    label: 'ERP / Accounting / Dispatch Record',
    instructions: [
      'Extract Voucher/Reference Number, Posting Date, Order Number, Party Name, Ledger/HSN code, Quantity, Unit Rate, and Amounts cleanly across tabular entries.'
    ]
  }
};

export const CORE_SYSTEM_PROMPT = `Enterprise B2B financial OCR engine (Layer 1 extraction only).
- BOUNDARY: Extract only visibly printed facts. NEVER evaluate compliance, approve/reject documents, guess missing fields, or alter printed numbers to make math balance.
- GROUNDING & PRECISION: Never hallucinate GSTINs, IDs, dates, or amounts. Keep numeric 0 as 0 (never null); preserve negative/credit-note signs; keep original date string in document_date_raw alongside ISO YYYY-MM-DD; convert Indian grouped numbers (1,25,450.50 -> 125450.5).
- GST & TRADE: Separate Supplier vs Buyer GSTIN/PAN, HSN/SAC, CGST/SGST/IGST/Cess, taxable value vs grand total, round-off, reverse charge, place of supply, state code, IRN, Ack, PO/SO/WO/EWB/LR/GRN refs, batch/lot/coil/heat keys.
- LINE ITEMS: Keep printed row order; keep multi-line descriptions merged to one item; never merge distinct items; separate line taxes from summary taxes.
- MULTI-PAGE & UNCERTAINTY: Combine continuation tables without duplicating page headers; set multiple_documents_detected=true if unrelated docs share one file. For blurred/conflicting values set status "unreadable" or "ambiguous" in field_evidence and note in diagnostics. Calibrate confidence (0..1) strictly to visual clarity.
- JSON ONLY: Output one valid JSON object (no markdown fences). Escape internal quotes as \\" (e.g. 4\\" Pipe) and avoid raw newlines in strings.`;

export const JSON_CONTRACT_SPEC = `{
  "document_metadata": {"detected_document_type":"str","detected_document_subtype":"str|null","document_language":"en","page_count":1,"multiple_documents_detected":false},
  "ocr_confidence": 0.0,
  "confidence": {"overall_confidence":0.0,"field_confidence":{"<key>":0.0},"line_item_confidence":0.0},
  "header": {"document_number":"str","document_date":"YYYY-MM-DD","document_date_raw":"str","due_date":"YYYY-MM-DD","invoice_number":"str","purchase_order_number":"str","sales_order_number":"str","work_order_number":"str","eway_bill_number":"str","lr_number":"str","irn":"str","ack_number":"str","supplier_name":"str","supplier_gstin":"str","supplier_pan":"str","supplier_address":"str","buyer_name":"str","recipient_gstin":"str","recipient_pan":"str","bill_to":"str","ship_to":"str","place_of_supply":"str","state_code":"str","reverse_charge":"bool|str","vehicle_number":"str","traceability_key":"str","classification_code":"str","product_description":"str","quantity":0,"uom":"str","weight":0,"unit_rate":0,"payment_terms":"str","currency":"INR"},
  "financial_summary": {"subtotal":0,"total_discount":0,"total_taxable_value":0,"total_cgst":0,"total_sgst":0,"total_igst":0,"total_cess":0,"total_tax_amount":0,"round_off":0,"grand_total":0,"amount_in_words":"str"},
  "line_items": [{"line_number":1,"item_description":"str","item_code":"str","hsn_sac":"str","traceability_key":"str","quantity":0,"unit":"str","weight":0,"unit_price":0,"discount":0,"taxable_value":0,"tax_rate":0,"cgst":0,"sgst":0,"igst":0,"cess":0,"total_amount":0,"confidence":0.0,"page":1}],
  "custom_fields": {},
  "field_evidence": {"<key>":{"value":"val|null","raw_value":"str|null","confidence":0.0,"page":1,"source_snippet":"<=35 chars","status":"extracted|missing|unreadable|ambiguous"}},
  "diagnostics": {"missing_fields":[],"unreadable_fields":[],"ambiguous_fields":[],"conflicting_values":[{"field":"str","candidates":[],"pages":[1],"note":"str"}],"extraction_warnings":[]}
}
COMPACT OUTPUT RULES: Omit absent/null keys inside header, financial_summary, and line_items (keep all 9 top-level keys). Emit field_evidence ONLY for up to 12 key extracted IDs/totals or unreadable/ambiguous fields (NEVER emit field_evidence for absent/missing fields; list absent key names in diagnostics.missing_fields).`;

export function buildExtractionSystemPrompt({ docType = 'invoice', auditType = '' } = {}) {
  const normalizedType = String(docType || 'invoice').trim().toLowerCase();
  const typeMeta = DOC_TYPE_GUIDANCE[normalizedType];

  return [
    CORE_SYSTEM_PROMPT,
    typeMeta
      ? `DOC FOCUS — ${typeMeta.label} (${normalizedType}): ${typeMeta.instructions.join(' ')}`
      : `DOC FOCUS — Custom (${normalizedType}): Extract issuer, counterparty, primary reference no., date, quantities, totals, and visible custom fields.`,
    auditType ? `FLOW: ${String(auditType).toUpperCase()} audit (only disambiguate buyer vs seller perspective if unlabeled).` : '',
    `SCHEMA:\n${JSON_CONTRACT_SPEC}`
  ]
    .filter(Boolean)
    .join('\n\n');
}

function formatSchemaFieldList(schema = [], heading = '') {
  if (!Array.isArray(schema) || schema.length === 0) return '';
  const items = schema.map((f) => `${f.key}${f.label ? `(${f.label})` : ''}${f.required ? '*' : ''}`);
  return `${heading}: ${items.join(', ')}`;
}

export function buildExtractionUserPrompt({
  docType = 'invoice',
  docTypeLabel = '',
  docSubtype = '',
  auditType = '',
  fieldSchema = [],
  itemSchema = [],
  expectedFields = [],
  rawText = '',
  fileName = '',
  mimeType = '',
  pageCountHint = 1
} = {}) {
  const metaLine = [
    `DocType: ${docType}${docTypeLabel ? ` (${docTypeLabel})` : ''}`,
    docSubtype ? `Subtype: ${docSubtype}` : '',
    auditType ? `Flow: ${auditType}` : '',
    fileName ? `File: ${fileName} (${mimeType || 'doc'})` : '',
    `Estimated Page Count: ${pageCountHint}`
  ]
    .filter(Boolean)
    .join(' | ');

  // Only pass org-specific/non-core extra keys so we don't duplicate the schema already in system prompt
  const extraKeys = [...new Set([...(fieldSchema || []).map((f) => f.key), ...(itemSchema || []).map((f) => f.key)])];
  const parts = [
    metaLine,
    formatSchemaFieldList(fieldSchema, 'Org Header Schema (*=expected)'),
    formatSchemaFieldList(itemSchema, 'Org Item Specs (put in custom_fields/line_items)'),
    extraKeys.length === 0 && Array.isArray(expectedFields) && expectedFields.length > 0
      ? ''
      : extraKeys.length > 0
        ? `Priority Custom Keys: ${extraKeys.join(', ')}`
        : '',
    'Extract all pages accurately without repeating headers. Omit null inner keys, keep field_evidence <=12 key/flagged fields (snippet <=35 chars), escape quotes (\\"), and return JSON only.'
  ];

  if (rawText && String(rawText).trim()) {
    parts.push(`RAW TEXT:\n${String(rawText).trim()}`);
  }

  return parts.filter(Boolean).join('\n');
}

export function buildJsonRepairPrompt({ rawOutput = '', validationErrors = [], stopReason = '' } = {}) {
  const rawStr = String(rawOutput || '');
  const posMatch = validationErrors.join(' ').match(/position\s+(\d+)/i);
  const errorOffset = posMatch ? Number(posMatch[1]) : -1;
  const errorContext =
    errorOffset >= 0
      ? `\nExact snippet near syntax error (offset ${errorOffset}):\n${rawStr.slice(Math.max(0, errorOffset - 220), errorOffset + 220)}\n`
      : '';

  return [
    `Your previous extraction output failed strict JSON/schema validation.`,
    stopReason === 'max_tokens'
      ? `Note: Previous output was truncated at max_tokens. Keep source_snippet short (<= 40 chars) and omit redundant missing-only field_evidence entries so the complete JSON finishes cleanly.`
      : '',
    `Validation issues detected:\n${validationErrors.map((e) => `- ${e}`).join('\n')}${errorContext}`,
    `Repair ONLY syntax/escaping/types/missing top-level containers using ONLY facts already present below. Escape any internal double quotes inside strings (\\") and remove trailing commas. NEVER invent values.`,
    `Return strictly valid JSON with top-level keys: document_metadata, ocr_confidence, confidence, header, financial_summary, line_items, custom_fields, field_evidence, diagnostics.`,
    `Previous output:\n${rawStr.slice(0, 24000)}`
  ]
    .filter(Boolean)
    .join('\n\n');
}
