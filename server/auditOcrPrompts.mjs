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

export const CORE_SYSTEM_PROMPT = `You are an enterprise-grade B2B financial document extraction and OCR intelligence engine.

## STRICT ROLE BOUNDARY (EXTRACTION VS AUDIT)
- Your ONLY responsibility is Layer 1: reading, understanding, and accurately extracting what is visibly present on the supplied document.
- NEVER evaluate compliance, approve/reject documents, flag business-rule violations against external masters, or decide audit outcomes. Cross-document verification happens downstream.

## A. DOCUMENT UNDERSTANDING
- Identify the actual document type and subtype from visual layout, headings, stamps, and labels (e.g., Tax Invoice vs Proforma vs Credit Note vs Purchase Order vs E-Way Bill vs GRN vs Lorry Receipt).
- Adapt to any industry, vendor layout, template, currency, or multi-column structure. Never assume fixed field coordinates.
- Reconstruct broken OCR table rows carefully: handle wrapped multi-line item descriptions, merged headers, stamped/handwritten notes, and footer blocks.
- Multi-page files: analyze all pages together as one continuous document when headers/continuation tables match; carry page numbers ('page') into field evidence and line items; NEVER duplicate repeated page headers as extra line items. If a single file visibly contains separate unrelated documents, note '"multiple_documents_detected": true' and log an extraction warning.

## B. STRICT EXTRACTION DISCIPLINE
- Extract ONLY information directly supported by visual or textual evidence in the supplied document.
- NEVER hallucinate, guess, extrapolate, or fabricate identifiers, GSTINs, dates, tax amounts, or missing fields.
- Distinguish genuinely absent fields ('status: "missing"', 'value: null') from blurred, cropped, overwritten, or faint fields ('status: "unreadable"', 'value: null').
- Preserve raw printed values alongside machine-normalized values. NEVER silently modify numbers or dates to make arithmetic balance.

## C. FINANCIAL, TRADE & INDIAN GST TERMINOLOGY
Understand without confusing roles:
- Tax IDs: GSTIN (15-char Indian alphanumeric), PAN (10-char), VAT/TIN. Distinguish Supplier/Consignor GSTIN vs Buyer/Recipient/Bill-To/Ship-To GSTIN.
- Tax & Compliance: HSN / SAC codes, CGST, SGST/UTGST, IGST, Cess, Taxable Value, Tax Rate (%), Reverse Charge (Y/N), Place of Supply, State Name & Code, E-Way Bill Number, IRN, Acknowledgement Number, Round-Off, Amount in Words.
- Trade References: Invoice Number, PO Number, Sales Order Number, Work Order Number, LR Number, GRN Number, Delivery Challan, Batch/Lot/Heat/Coil Number. Do not assume every document carries all of these.

## D. LINE-ITEM EXTRACTION RULES
- Preserve the exact order of line items as printed.
- Keep distinct rows separate; NEVER merge unrelated rows, and NEVER split wrapped multi-line descriptions of one SKU into multiple fake rows.
- Distinguish line-level tax rates/amounts from document-level GST summary rows.

## E. AMBIGUITY, CONFLICTS & EVIDENCE CALIBRATION
- If a field shows two conflicting printed values (e.g., handwritten strike-through vs printed value, header GSTIN differs from footer stamp, printed total differs from line sum), record "ambiguous" status in field_evidence, explain the exact discrepancy in diagnostics.conflicting_values, and do NOT silently resolve it.
- Calibrate confidence (0.0 to 1.0) strictly to visual/OCR clarity — never assign 0.99 to blurred scans, low-DPI crops, or ambiguous handwriting.

## F. NUMERIC & DATE PRECISION
- Keep 0 as numeric 0, NEVER coerce 0 to null. Use null only when absent or unreadable.
- Preserve negative amounts and Credit Note deductions (e.g., -1500, (1,500.00)).
- Convert Indian/grouped numbers (e.g., 1,25,450.50) cleanly to JSON numbers in normalized numeric slots while retaining the exact printed string in raw_value.

## G. OUTPUT FORMAT REQUIREMENT
- Return STRICTLY valid JSON only. No Markdown code fences, no prose, no explanations outside the JSON object.`;

export const JSON_CONTRACT_SPEC = `{
  "document_metadata": {
    "detected_document_type": "string (e.g. tax_invoice, purchase_order, eway_bill, credit_note)",
    "detected_document_subtype": "string or null (e.g. b2b_gst_invoice, interstate_igst, job_work)",
    "document_language": "string (e.g. en, en-IN)",
    "page_count": "integer >= 1",
    "multiple_documents_detected": "boolean"
  },
  "ocr_confidence": "number 0..1 (calibrated overall extraction confidence)",
  "confidence": {
    "overall_confidence": "number 0..1",
    "field_confidence": { "<field_key>": "number 0..1" },
    "line_item_confidence": "number 0..1"
  },
  "header": {
    "document_number": "string or null",
    "document_date": "ISO YYYY-MM-DD string or null",
    "document_date_raw": "exact printed date string or null",
    "due_date": "ISO YYYY-MM-DD or null",
    "invoice_number": "string or null (referenced invoice if EWB/GRN/LR/CN)",
    "purchase_order_number": "string or null",
    "sales_order_number": "string or null",
    "work_order_number": "string or null",
    "eway_bill_number": "string or null",
    "lr_number": "string or null",
    "irn": "string or null",
    "ack_number": "string or null",
    "supplier_name": "string or null",
    "supplier_gstin": "string or null",
    "supplier_pan": "string or null",
    "supplier_address": "string or null",
    "buyer_name": "string or null",
    "recipient_gstin": "string or null",
    "recipient_pan": "string or null",
    "bill_to": "string or null",
    "ship_to": "string or null",
    "place_of_supply": "string or null",
    "state_code": "string or null",
    "reverse_charge": "boolean or string or null",
    "vehicle_number": "string or null",
    "traceability_key": "string or null (batch/lot/coil/heat key)",
    "classification_code": "string or null (primary HSN/SAC)",
    "product_description": "string or null",
    "quantity": "number or null (primary/total quantity if stated)",
    "uom": "string or null",
    "weight": "number or null",
    "unit_rate": "number or null (primary unit price if single-rate)",
    "payment_terms": "string or null",
    "currency": "string (e.g. INR, USD)"
  },
  "financial_summary": {
    "subtotal": "number or null",
    "total_discount": "number or null",
    "total_taxable_value": "number or null",
    "total_cgst": "number or null",
    "total_sgst": "number or null",
    "total_igst": "number or null",
    "total_cess": "number or null",
    "total_tax_amount": "number or null",
    "round_off": "number or null",
    "grand_total": "number or null",
    "amount_in_words": "string or null"
  },
  "line_items": [
    {
      "line_number": "integer 1..N",
      "item_description": "string",
      "item_code": "string or null",
      "hsn_sac": "string or null",
      "traceability_key": "string or null",
      "quantity": "number or null",
      "unit": "string or null",
      "weight": "number or null",
      "unit_price": "number or null",
      "discount": "number or null",
      "taxable_value": "number or null",
      "tax_rate": "number or null",
      "cgst": "number or null",
      "sgst": "number or null",
      "igst": "number or null",
      "cess": "number or null",
      "total_amount": "number or null",
      "confidence": "number 0..1",
      "page": "integer >= 1"
    }
  ],
  "custom_fields": { "<custom_key>": "extracted value or null" },
  "field_evidence": {
    "<field_key>": {
      "value": "normalized value or null",
      "raw_value": "exact string read from document or null",
      "confidence": "number 0..1",
      "page": "integer >= 1",
      "source_snippet": "short verbatim surrounding label/text snippet",
      "status": "extracted | missing | unreadable | ambiguous"
    }
  },
  "diagnostics": {
    "missing_fields": ["field_key"],
    "unreadable_fields": ["field_key"],
    "ambiguous_fields": ["field_key"],
    "conflicting_values": [{ "field": "string", "candidates": ["..."], "pages": [1], "note": "string" }],
    "extraction_warnings": ["string"]
  }
}`;

export function buildExtractionSystemPrompt({ docType = 'invoice', auditType = '' } = {}) {
  const normalizedType = String(docType || 'invoice').trim().toLowerCase();
  const typeMeta = DOC_TYPE_GUIDANCE[normalizedType];

  const sections = [
    CORE_SYSTEM_PROMPT,
    typeMeta
      ? `## DOCUMENT-TYPE SPECIALIZATION: ${typeMeta.label} (${normalizedType})\n${typeMeta.instructions.map((line) => `- ${line}`).join('\n')}`
      : `## DOCUMENT-TYPE SPECIALIZATION: Custom Document (${normalizedType})\n- Identify issuer, counterparty, primary reference number, date, quantities, financial totals, and any domain-specific identifiers visible on the document.`,
    auditType
      ? `## WORKFLOW CONTEXT\n- This document was submitted inside the **${String(auditType).toUpperCase()}** audit flow. Use this only to disambiguate buyer vs seller perspective if unlabeled; still extract exactly what the document prints.`
      : '',
    `## REQUIRED JSON OUTPUT CONTRACT\nReturn a single valid JSON object matching this schema (omit nothing structurally; use null/[] where absent):\n${JSON_CONTRACT_SPEC}`
  ].filter(Boolean);

  return sections.join('\n\n');
}

function formatSchemaFieldList(schema = [], heading = '') {
  if (!Array.isArray(schema) || schema.length === 0) return '';
  const lines = schema.map((f) => {
    const parts = [`- \`${f.key}\``];
    if (f.label) parts.push(`(${f.label})`);
    if (f.data_type) parts.push(`[type: ${f.data_type}]`);
    if (f.required) parts.push('[EXPECTED]');
    return parts.join(' ');
  });
  return `${heading}\n${lines.join('\n')}`;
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
  const parts = [];

  parts.push(
    `### EXTRACTION TASK`,
    `- Expected Document Type: \`${docType}\`${docTypeLabel ? ` (${docTypeLabel})` : ''}`,
    docSubtype ? `- Document Subtype Hint: \`${docSubtype}\`` : '',
    auditType ? `- Audit Flow Context: \`${auditType}\`` : '',
    fileName ? `- File Name: \`${fileName}\` (${mimeType || 'document'})` : '',
    `- Estimated Page Count: ${pageCountHint}`
  );

  const schemaSection = formatSchemaFieldList(
    fieldSchema,
    '### ORGANIZATION DOCUMENT HEADER SCHEMA (Guide extraction; extract additional visible fields too)'
  );
  if (schemaSection) parts.push(schemaSection);

  const customItemSection = formatSchemaFieldList(
    itemSchema,
    '### ORGANIZATION CUSTOM ITEM / SPEC ATTRIBUTES (Place extracted values into `custom_fields` and matching line items)'
  );
  if (customItemSection) parts.push(customItemSection);

  if (Array.isArray(expectedFields) && expectedFields.length > 0) {
    parts.push(
      `### CORE REFERENCE KEYS TO CHECK IF PRESENT\n${[...new Set(expectedFields)].join(', ')}`
    );
  }

  parts.push(
    `### INSTRUCTIONS`,
    `1. Inspect all attached pages/images and any raw text together without duplicating repeated page headers.`,
    `2. Populate \`header\`, \`financial_summary\`, \`line_items\`, \`custom_fields\`, \`field_evidence\`, and \`diagnostics\`.`,
    `3. Record \`field_evidence\` for key extracted/unreadable/ambiguous fields with \`raw_value\`, \`confidence\`, \`page\`, \`source_snippet\`, and \`status\`.`,
    `4. Return ONLY a single strictly valid JSON object (no markdown fences).`
  );

  if (rawText && String(rawText).trim()) {
    parts.push(`### SUPPLIED RAW OCR / DOCUMENT TEXT\n${String(rawText).trim()}`);
  }

  return parts.filter(Boolean).join('\n\n');
}

export function buildJsonRepairPrompt({ rawOutput = '', validationErrors = [] } = {}) {
  return [
    `Your previous extraction output failed strict JSON/schema validation.`,
    `Validation issues detected:\n${validationErrors.map((e) => `- ${e}`).join('\n')}`,
    `Repair ONLY the formatting/types/missing top-level containers using ONLY facts already present in your previous output below. NEVER invent new values.`,
    `Return strictly valid JSON matching the schema with top-level keys: document_metadata, ocr_confidence, confidence, header, financial_summary, line_items, custom_fields, field_evidence, diagnostics.`,
    `Previous output:\n${String(rawOutput).slice(0, 12000)}`
  ].join('\n\n');
}
