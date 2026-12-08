import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://tldeojytpamsdwbgnzjc.supabase.co';
const SUPABASE_SERVICE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRsZGVvanl0cGFtc2R3YmduempjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NTgzNzg2MCwiZXhwIjoyMTExNDEzODYwfQ.jljOCH-AvYMfwUnruZVS5th8iPLwJBEVjTeoOtL-oJA';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

function extractCurrencyCode(val) {
  if (!val || typeof val !== 'string') return '';
  const match = val.trim().match(/\b([A-Za-z]{3})\b/);
  return match ? match[1].toUpperCase() : '';
}

function extractSpreadsheetId(url) {
  if (!url) return '';
  const match = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : '';
}

function parseNumeric(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val).replace(/[^0-9.-]+/g, '');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeDateToIso(val) {
  if (val === null || val === undefined || val === '') return null;

  // Excel serial number (e.g. 46123)
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
  }

  const str = String(val).trim();
  if (!str) return null;

  // Pure numeric string as Excel serial
  if (/^\d{5}$/.test(str)) {
    const serial = Number(str);
    if (serial > 20000 && serial < 80000) {
      const utcDays = Math.floor(serial - 25569);
      const d = new Date(utcDays * 86400 * 1000);
      if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
    }
  }

  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }

  // YYYY-MM
  if (/^\d{4}-\d{2}$/.test(str)) {
    return `${str}-01`;
  }

  // MMM-YY or MMM YY (e.g. Apr-26 -> 2026-04-01)
  const mmmYy = str.match(/^([A-Za-z]{3,9})[\s\-/](\d{2,4})$/);
  if (mmmYy) {
    const yr = mmmYy[2].length === 2 ? `20${mmmYy[2]}` : mmmYy[2];
    const parsedM = new Date(`${mmmYy[1]} 1, ${yr}`);
    if (!isNaN(parsedM.getTime())) {
      return parsedM.toISOString().split('T')[0];
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    let day = Number(dmy[1]);
    let month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    // If month > 12, it was MM/DD/YYYY
    if (month > 12 && day <= 12) {
      const tmp = day;
      day = month;
      month = tmp;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Fallback JS Date parse (handles "26-Apr-2026", "Apr 26, 2026", ISO, etc.)
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && parsed.getFullYear() >= 1990 && parsed.getFullYear() <= 2100) {
    return parsed.toISOString().split('T')[0];
  }

  return null;
}

function extractJsonObject(rawText) {
  if (!rawText) return {};
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(cleaned);
}

function parseCsv(csvText) {
  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentVal += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentVal.trim());
        currentVal = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && next === '\n') i++;
        currentRow.push(currentVal.trim());
        if (currentRow.some((cell) => cell !== '')) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentVal = '';
      } else {
        currentVal += ch;
      }
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((cell) => cell !== '')) {
      rows.push(currentRow);
    }
  }

  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0];
  const records = rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h || `col_${idx}`] = r[idx] ?? '';
    });
    return obj;
  });

  return { headers, records };
}

async function fetchGoogleSheetData(sheet) {
  const spreadsheetId = extractSpreadsheetId(sheet.url);
  if (!spreadsheetId) {
    return { name: sheet.name, type: sheet.type, error: 'Invalid Google Sheet URL', headers: [], records: [] };
  }

  const tab = encodeURIComponent(sheet.tabName || 'Sheet1');
  const csvUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${tab}`;

  const res = await fetch(csvUrl);
  if (!res.ok) {
    return {
      name: sheet.name,
      type: sheet.type,
      error: `Failed to fetch sheet (${res.status}). Ensure sharing is set to "Anyone with the link can view".`,
      headers: [],
      records: []
    };
  }

  const csvText = await res.text();
  if (csvText.trim().startsWith('<!DOCTYPE') || csvText.trim().startsWith('<html')) {
    return {
      name: sheet.name,
      type: sheet.type,
      error: 'Google Sheet is private. Set sharing to "Anyone with the link can view".',
      headers: [],
      records: []
    };
  }

  const { headers, records } = parseCsv(csvText);
  return {
    name: sheet.name,
    type: sheet.type,
    description: sheet.description || '',
    columnDetails: sheet.columnDetails || '',
    headers,
    records
  };
}

async function callClaudeJson({ anthropicKey, systemPrompt, contentBlocks }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': anthropicKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-sonnet-5-5',
      max_tokens: 16384,
      system: systemPrompt,
      messages: [{ role: 'user', content: contentBlocks }]
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Claude API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.content?.[0]?.text || '{}';
  return extractJsonObject(rawText);
}

async function resolveOrgId(orgId, orgSlug) {
  if (orgId && String(orgId).match(/^[0-9a-f-]{36}$/i)) {
    return orgId;
  }
  const { data: orgRow } = await supabase
    .from('crr_organizations')
    .select('id')
    .eq('settings->>org_slug', orgSlug)
    .limit(1)
    .single();
  return orgRow?.id || null;
}

/**
 * Ask Claude ONLY for the column mapping of a tabular dataset (using headers + 5 sample rows).
 * This allows us to ingest 1,000+ rows deterministically in milliseconds with zero token truncation!
 */
async function inferColumnMappingWithClaude({ anthropicKey, orgName, industry, source }) {
  const sampleRows = (source.records || []).slice(0, 8);
  const systemPrompt = `You are a universal data schema mapper for Operations Pod SaaS (any industry).
Given spreadsheet column headers, user description, and sample rows, detect whether the sheet is:
1. "transactional": each row is a single order with an order date column.
2. "monthly_pivot": each row is a customer/party and multiple columns represent months/periods (e.g. Apr-26, May-26, Jun-26, Jul-26, Aug-26) with quantities or amounts in each month cell.
Return ONLY valid JSON with exact column header names (or null if not present).`;

  const userPrompt = `Organization: ${orgName}
Industry: ${industry || 'General Business'}
Source Name: ${source.name}
Source Type: ${source.type}
User Description: ${source.description || ''}
Column Details: ${source.columnDetails || ''}
Headers: ${JSON.stringify(source.headers || [])}
Sample Rows: ${JSON.stringify(sampleRows, null, 2)}

Return a single JSON object:
{
  "dataset_role": "orders | contacts | both | other",
  "dataset_shape": "transactional | monthly_pivot",
  "customer_name_col": "exact header name or null",
  "order_date_col": "exact header name or null (for transactional)",
  "order_number_col": "exact header name or null",
  "product_name_col": "exact header name or null",
  "product_code_col": "exact header name or null",
  "quantity_col": "exact header name or null (for transactional)",
  "quantity_unit_col": "exact header name or null",
  "default_unit": "e.g. units, pcs, boxes, MT, kg",
  "unit_price_col": "exact header name or null",
  "total_amount_col": "exact header name or null",
  "currency": "USD or INR or EUR etc.",
  "pivot_periods": [
    { "col": "exact month/period header name (exclude Total column)", "date": "YYYY-MM-01" }
  ],
  "pivot_value_type": "quantity | amount",
  "contact_person_col": "exact header name or null",
  "phone_col": "exact header name or null",
  "email_col": "exact header name or null",
  "salesperson_col": "exact header name or null"
}`;

  return callClaudeJson({
    anthropicKey,
    systemPrompt,
    contentBlocks: [{ type: 'text', text: userPrompt }]
  });
}

/**
 * STEP 1: Universal Data Ingestion & Normalization
 * Maps Google Sheets, CSV, Excel (any size), or PDF into crr_customers, crr_contacts, and org_<slug>_orders.
 */
export async function runCrrIngest({ orgId, orgSlug, orgName, industry, sheets, force = false }) {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!anthropicKey) {
    return {
      success: false,
      error: 'ANTHROPIC_API_KEY is not set in .env. Add ANTHROPIC_API_KEY=sk-ant-... to your .env file and restart npm run dev.'
    };
  }

  const resolvedOrgId = await resolveOrgId(orgId, orgSlug);
  if (!resolvedOrgId) {
    return {
      success: false,
      error: `Organization "${orgSlug}" not found in crr_organizations. Complete onboarding or provision the org in Organizations first.`
    };
  }

  let orgCurrency = 'INR';
  try {
    const { data: orgRow, error: orgCurrErr } = await supabase
      .from('crr_organizations')
      .select('currency')
      .eq('id', resolvedOrgId)
      .limit(1)
      .single();
    if (!orgCurrErr) {
      const parsedOrgCurrency = extractCurrencyCode(orgRow?.currency);
      if (parsedOrgCurrency) orgCurrency = parsedOrgCurrency;
    }
  } catch {
    // Fallback to INR
  }

  const ordersTable = `org_${orgSlug}_orders`;
  const tabularSources = [];
  const pdfDocuments = [];
  const errors = [];

  for (const sheet of sheets || []) {
    if ((sheet.sourceKind === 'pdf' || sheet.fileName?.toLowerCase().endsWith('.pdf')) && sheet.fileBase64) {
      pdfDocuments.push(sheet);
    } else if (Array.isArray(sheet.parsedRows) && sheet.parsedRows.length > 0) {
      tabularSources.push({
        id: sheet.id,
        name: sheet.name,
        type: sheet.type,
        url: sheet.url || '',
        description: sheet.description || '',
        columnDetails: sheet.columnDetails || '',
        headers: sheet.parsedHeaders || (sheet.parsedRows[0] ? Object.keys(sheet.parsedRows[0]) : []),
        records: sheet.parsedRows
      });
    } else if (sheet.url && sheet.url.startsWith('http')) {
      const fetched = await fetchGoogleSheetData(sheet);
      if (fetched.error) {
        errors.push(`${sheet.name}: ${fetched.error}`);
      } else {
        tabularSources.push({ ...fetched, id: sheet.id, url: sheet.url });
      }
    }
  }

  if (tabularSources.length === 0 && pdfDocuments.length === 0) {
    const debugInfo = (sheets || [])
      .map((s) => `${s.name}(kind=${s.sourceKind || 'none'},rows=${s.parsedRows?.length || 0})`)
      .join(', ');
    return {
      success: false,
      error:
        errors[0] ||
        `No valid data sources found (${sheets?.length || 0} queued: ${debugInfo || 'none'}). Drop a CSV/Excel/PDF file or connect a shared Google Sheet.`
    };
  }

  // Load existing customers for this org
  const customerIdMap = new Map();
  const { data: existingCustomers, error: custLoadErr } = await supabase
    .from('crr_customers')
    .select('id, party_name')
    .eq('organisation_id', resolvedOrgId);

  if (custLoadErr) {
    return { success: false, error: `Supabase crr_customers error: ${custLoadErr.message}` };
  }

  for (const c of existingCustomers || []) {
    if (c.party_name) customerIdMap.set(c.party_name.toLowerCase().trim(), c.id);
  }

  const normalizedOrders = [];
  const contactRecords = [];
  const skippedRows = { noCustomer: 0, noDate: 0, zeroQty: 0 };
  const SKIP_NAMES = new Set(['total', 'grand total', 'sub total', 'subtotal', 'particulars', 'party name', 'customer name', 'sr no', 's.no', '-']);

  // Process each tabular source (Excel / CSV / Google Sheet) using Claude Column Mapping
  for (const src of tabularSources) {
    if (!src.records || src.records.length === 0) continue;

    const mapping = await inferColumnMappingWithClaude({
      anthropicKey,
      orgName: orgName || orgSlug,
      industry,
      source: src
    });

    const headers = Array.isArray(src.headers) ? src.headers : [];
    const missing = [];
    if (!mapping?.customer_name_col || !headers.includes(mapping.customer_name_col)) {
      missing.push('customer_name_col');
    }
    if (mapping?.dataset_shape === 'monthly_pivot') {
      if (!Array.isArray(mapping?.pivot_periods) || mapping.pivot_periods.length === 0) {
        missing.push('pivot_periods');
      }
    } else {
      if (!mapping?.order_date_col || !headers.includes(mapping.order_date_col)) {
        missing.push('order_date_col');
      }
    }

    if (missing.length > 0 && !force) {
      return {
        success: false,
        needsConfirmation: true,
        mappingWarning: {
          source: src.name,
          mapping: mapping || {},
          missing
        }
      };
    }

    const defaultCurrency = extractCurrencyCode(mapping?.currency) || orgCurrency || 'INR';

    // Save detected mapping into crr_sheets_config
    const sheetConfigPayload = {
      organisation_id: resolvedOrgId,
      source_name: src.name,
      source_type: src.type || 'custom',
      sheet_purpose: mapping?.dataset_role || 'orders',
      sheet_url: src.url && String(src.url).trim() ? String(src.url).trim() : src.name,
      tab_name: 'Sheet1',
      description: src.description || '',
      detected_columns: src.headers || [],
      column_mappings: mapping,
      mapping_status: 'mapped',
      is_active: true,
      last_synced_at: new Date().toISOString(),
      sync_status: 'connected'
    };

    const { data: existingSheetRows, error: sheetLookupErr } = await supabase
      .from('crr_sheets_config')
      .select('id')
      .eq('organisation_id', resolvedOrgId)
      .eq('source_name', src.name)
      .limit(1);

    if (!sheetLookupErr && Array.isArray(existingSheetRows) && existingSheetRows.length > 0 && existingSheetRows[0]?.id) {
      const { error: sheetUpdateErr } = await supabase
        .from('crr_sheets_config')
        .update(sheetConfigPayload)
        .eq('id', existingSheetRows[0].id);
      if (sheetUpdateErr) {
        await supabase.from('crr_sheets_config').insert(sheetConfigPayload);
      }
    } else {
      await supabase.from('crr_sheets_config').insert(sheetConfigPayload);
    }

    // 1. Collect & batch-insert all new unique customers first (super fast!)
    const newCustomersMap = new Map();
    const resolveRowCustomerName = (row) => {
      const raw =
        (mapping.customer_name_col && row[mapping.customer_name_col]) ||
        (mapping.contact_person_col && row[mapping.contact_person_col]) ||
        (mapping.phone_col && row[mapping.phone_col]) ||
        (mapping.email_col && row[mapping.email_col]) ||
        (mapping.dataset_role === 'orders' ? 'General Customer' : '');
      return String(raw || '').trim();
    };

    for (const row of src.records) {
      const custName = resolveRowCustomerName(row);
      const custKey = custName.toLowerCase();
      if (!custName || SKIP_NAMES.has(custKey) || custKey.startsWith('total ')) continue;
      if (!customerIdMap.has(custKey) && !newCustomersMap.has(custKey)) {
        const salesRep = mapping.salesperson_col ? String(row[mapping.salesperson_col] || '').trim() : '';
        newCustomersMap.set(custKey, {
          organisation_id: resolvedOrgId,
          party_name: custName,
          company_name: custName,
          salesperson_name: salesRep,
          status: 'active'
        });
      }
    }

    const newCustomersList = Array.from(newCustomersMap.values());
    for (let i = 0; i < newCustomersList.length; i += 100) {
      const chunk = newCustomersList.slice(i, i + 100);
      const { data: insertedBatch, error: batchErr } = await supabase
        .from('crr_customers')
        .insert(chunk)
        .select('id, party_name');
      if (batchErr) {
        errors.push(`Customer batch insert: ${batchErr.message}`);
      } else {
        for (const c of insertedBatch || []) {
          if (c.party_name) customerIdMap.set(c.party_name.toLowerCase().trim(), c.id);
        }
      }
    }

    // 2. Map rows (both transactional & monthly_pivot)
    const isPivot = mapping.dataset_shape === 'monthly_pivot' && Array.isArray(mapping.pivot_periods) && mapping.pivot_periods.length > 0;

    for (let idx = 0; idx < src.records.length; idx++) {
      const row = src.records[idx];
      const custName = resolveRowCustomerName(row);
      const custKey = custName.toLowerCase();
      if (!custName || SKIP_NAMES.has(custKey) || custKey.startsWith('total ')) {
        skippedRows.noCustomer += 1;
        continue;
      }

      const custId = customerIdMap.get(custKey);
      if (!custId) {
        skippedRows.noCustomer += 1;
        continue;
      }

      // Collect contact if phone/email/contact_person present
      const phone = mapping?.phone_col ? String(row[mapping.phone_col] || '').trim() : '';
      const email = mapping?.email_col ? String(row[mapping.email_col] || '').trim() : '';
      const contactPerson = mapping?.contact_person_col ? String(row[mapping.contact_person_col] || '').trim() : '';
      if (phone || email || contactPerson) {
        contactRecords.push({
          organisation_id: resolvedOrgId,
          customer_id: custId,
          contact_person: contactPerson || custName,
          phone,
          email,
          is_primary: true,
          preferred_channel: phone ? 'whatsapp' : 'email'
        });
      }

      if (mapping?.dataset_role === 'contacts') continue;

      const productName = mapping?.product_name_col ? String(row[mapping.product_name_col] || '').trim() : '';
      const productCode = mapping?.product_code_col ? String(row[mapping.product_code_col] || '').trim() : '';
      const unit = mapping?.quantity_unit_col
        ? String(row[mapping.quantity_unit_col] || mapping?.default_unit || 'units').trim()
        : mapping?.default_unit || 'units';

      if (isPivot) {
        // Unpivot each month/period column into a chronological order row
        for (const period of mapping.pivot_periods) {
          const rawVal = row[period.col];
          const numVal = parseNumeric(rawVal);
          if (numVal <= 0) {
            skippedRows.zeroQty += 1;
            continue;
          }

          const periodDate = normalizeDateToIso(period.date);
          const isAmount = mapping?.pivot_value_type === 'amount';

          normalizedOrders.push({
            organisation_id: resolvedOrgId,
            customer_id: custId,
            order_number: `${src.name.slice(0, 8)}_${period.col}_${idx + 1}`,
            order_line_number: idx + 1,
            order_date: periodDate,
            product_name: productName || src.name,
            product_code: productCode,
            quantity: isAmount ? 1 : numVal,
            quantity_unit: unit,
            unit_price: isAmount ? numVal : 0,
            total_amount: isAmount ? numVal : 0,
            currency: defaultCurrency,
            order_status: 'completed',
            source_record_id: `${orgSlug}_${src.name}_${idx + 1}_${period.col}_${custKey}`.slice(0, 140),
            source_data: { period: period.col, value: rawVal, row }
          });
        }
      } else {
        // Transactional (1 row = 1 order)
        const orderDate = mapping?.order_date_col ? normalizeDateToIso(row[mapping.order_date_col]) : null;
        const quantity = mapping?.quantity_col ? parseNumeric(row[mapping.quantity_col]) : 0;
        const unitPrice = mapping?.unit_price_col ? parseNumeric(row[mapping.unit_price_col]) : 0;
        const totalAmount = mapping?.total_amount_col
          ? parseNumeric(row[mapping.total_amount_col])
          : quantity * unitPrice;
        const orderNumber = mapping?.order_number_col
          ? String(row[mapping.order_number_col] || '').trim()
          : `${src.name.slice(0, 10)}_${idx + 1}`;

        if (orderDate || productName || quantity > 0 || totalAmount > 0) {
          normalizedOrders.push({
            organisation_id: resolvedOrgId,
            customer_id: custId,
            order_number: orderNumber,
            order_line_number: idx + 1,
            order_date: orderDate,
            product_name: productName || src.name,
            product_code: productCode,
            quantity,
            quantity_unit: unit,
            unit_price: unitPrice,
            total_amount: totalAmount,
            currency: defaultCurrency,
            order_status: 'completed',
            source_record_id: `${orgSlug}_${src.name}_${idx + 1}_${orderNumber}_${custKey}`.slice(0, 140),
            source_data: row
          });
        } else {
          if (!orderDate) skippedRows.noDate += 1;
          else if (quantity <= 0) skippedRows.zeroQty += 1;
        }
      }
    }
  }

  // Process PDF documents directly via Claude
  for (const pdf of pdfDocuments) {
    const pdfPrompt = `Extract all customers, contacts, and historical orders from this PDF document for ${orgName || orgSlug} (${industry || 'General Business'}).
Return ONLY valid JSON:
{
  "customers": [{ "party_name": "string", "contact_person": "string", "phone": "string", "email": "string", "salesperson_name": "string" }],
  "orders": [{ "customer_name": "string", "order_number": "string", "order_date": "YYYY-MM-DD", "product_name": "string", "quantity": 0, "quantity_unit": "units", "unit_price": 0, "total_amount": 0 }]
}`;
    const pdfRes = await callClaudeJson({
      anthropicKey,
      systemPrompt: 'Extract structured customer and order JSON from the attached PDF. Return ONLY valid JSON.',
      contentBlocks: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.fileBase64 } },
        { type: 'text', text: pdfPrompt }
      ]
    });

    for (const c of pdfRes.customers || []) {
      const key = (c.party_name || '').toLowerCase().trim();
      if (!key) continue;
      if (!customerIdMap.has(key)) {
        const { data: insertedCust } = await supabase
          .from('crr_customers')
          .insert({
            organisation_id: resolvedOrgId,
            party_name: c.party_name.trim(),
            company_name: c.party_name.trim(),
            salesperson_name: c.salesperson_name || '',
            status: 'active'
          })
          .select('id')
          .single();
        if (insertedCust?.id) customerIdMap.set(key, insertedCust.id);
      }
      const cid = customerIdMap.get(key);
      if (cid && (c.phone || c.email || c.contact_person)) {
        contactRecords.push({
          organisation_id: resolvedOrgId,
          customer_id: cid,
          contact_person: c.contact_person || c.party_name,
          phone: c.phone || '',
          email: c.email || '',
          is_primary: true,
          preferred_channel: c.phone ? 'whatsapp' : 'email'
        });
      }
    }

    (pdfRes.orders || []).forEach((o, idx) => {
      const key = (o.customer_name || '').toLowerCase().trim();
      const cid = customerIdMap.get(key) || null;
      if (!cid) {
        skippedRows.noCustomer += 1;
        return;
      }
      normalizedOrders.push({
        organisation_id: resolvedOrgId,
        customer_id: cid,
        order_number: o.order_number || `PDF_${idx + 1}`,
        order_line_number: idx + 1,
        order_date: normalizeDateToIso(o.order_date),
        product_name: o.product_name || 'Order Item',
        quantity: parseNumeric(o.quantity),
        quantity_unit: o.quantity_unit || 'units',
        unit_price: parseNumeric(o.unit_price),
        total_amount: parseNumeric(o.total_amount),
        currency: orgCurrency,
        order_status: 'completed',
        source_record_id: `${orgSlug}_pdf_${pdf.name}_${idx + 1}_${key}`.slice(0, 140),
        source_data: o
      });
    });
  }

  // Batch insert contacts (deduplicated by customer_id in memory and against existing DB rows)
  const seenContactCust = new Set();
  const uniqueContacts = contactRecords.filter((c) => {
    if (seenContactCust.has(c.customer_id)) return false;
    seenContactCust.add(c.customer_id);
    return true;
  });
  if (uniqueContacts.length > 0) {
    let contactsToInsert = uniqueContacts;
    const { data: existingContacts, error: contactsFetchErr } = await supabase
      .from('crr_contacts')
      .select('customer_id')
      .eq('organisation_id', resolvedOrgId)
      .range(0, 4999);

    if (!contactsFetchErr && Array.isArray(existingContacts)) {
      const existingCustIds = new Set(existingContacts.map((c) => c?.customer_id).filter(Boolean));
      contactsToInsert = uniqueContacts.filter((c) => !existingCustIds.has(c.customer_id));
    }

    if (contactsToInsert.length > 0) {
      await supabase.from('crr_contacts').insert(contactsToInsert);
    }
  }

  // Clean up any legacy unmapped rows or previous rows from the same uploaded file names
  if (normalizedOrders.length > 0) {
    await supabase
      .from(ordersTable)
      .delete()
      .eq('organisation_id', resolvedOrgId)
      .is('order_date', null)
      .eq('product_name', 'Order Item');

    for (const src of tabularSources) {
      await supabase
        .from(ordersTable)
        .delete()
        .eq('organisation_id', resolvedOrgId)
        .like('source_record_id', `${orgSlug}_${src.name}_%`);
    }
  }

  // Batch upsert orders into org_<slug>_orders (chunks of 200)
  let ordersUpserted = 0;
  for (let i = 0; i < normalizedOrders.length; i += 200) {
    const chunk = normalizedOrders.slice(i, i + 200);
    const { error: upsertErr } = await supabase
      .from(ordersTable)
      .upsert(chunk, { onConflict: 'source_record_id' });
    if (upsertErr) {
      return {
        success: false,
        error: `Failed inserting into ${ordersTable}: ${upsertErr.message}. Make sure ${ordersTable} exists in Supabase.`
      };
    }
    ordersUpserted += chunk.length;
  }

  return {
    success: true,
    orgId: resolvedOrgId,
    orgSlug,
    ordersTable,
    customersCount: customerIdMap.size,
    ordersUpserted,
    warnings: errors,
    skippedRows
  };
}

/**
 * STEP 2: Universal Reorder & Quantity Prediction Engine
 * Reads clean orders from org_<slug>_orders, groups by customer, and runs Claude in batches of 15
 * to predict next order date, predicted quantity, cadence, trend, and reasoning.
 */
export async function runCrrPredict({ orgId, orgSlug, orgName, industry, predictionWindowDays, customerId }) {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!anthropicKey) {
    return {
      success: false,
      error: 'ANTHROPIC_API_KEY is not set in .env. Add ANTHROPIC_API_KEY=sk-ant-... to your .env file and restart npm run dev.'
    };
  }

  const resolvedOrgId = await resolveOrgId(orgId, orgSlug);
  if (!resolvedOrgId) {
    return {
      success: false,
      error: `Organization "${orgSlug}" not found in crr_organizations.`
    };
  }

  const ordersTable = `org_${orgSlug}_orders`;
  const predictionsTable = `org_${orgSlug}_predictions`;

  let custQuery = supabase.from('crr_customers').select('*').eq('organisation_id', resolvedOrgId).range(0, 4999);
  if (customerId) custQuery = custQuery.eq('id', customerId);
  const { data: customers } = await custQuery;

  let ordQuery = supabase
    .from(ordersTable)
    .select('*')
    .eq('organisation_id', resolvedOrgId)
    .order('order_date', { ascending: true })
    .range(0, 4999);
  if (customerId) ordQuery = ordQuery.eq('customer_id', customerId);
  const { data: orders, error: ordErr } = await ordQuery;

  if (ordErr) {
    return {
      success: false,
      error: `Could not read ${ordersTable}: ${ordErr.message}. Run Step 1 (Ingest Data to Supabase) first.`
    };
  }

  if (!orders || orders.length === 0) {
    return {
      success: false,
      error: `0 orders found in ${ordersTable}. Upload your file/sheet and click "1. Ingest Data to Supabase" first.`
    };
  }

  // Group orders by customer_id & summarize history
  const custById = new Map((customers || []).map((c) => [c.id, c]));
  const grouped = new Map();
  for (const o of orders) {
    if (!o.customer_id) continue;
    if (!grouped.has(o.customer_id)) grouped.set(o.customer_id, []);
    grouped.get(o.customer_id).push({
      order_date: o.order_date,
      product_name: o.product_name,
      quantity: Number(o.quantity) || 0,
      quantity_unit: o.quantity_unit || 'units',
      unit_price: Number(o.unit_price) || 0,
      total_amount: Number(o.total_amount) || 0
    });
  }

  const customerSummaries = Array.from(grouped.entries()).map(([cid, hist]) => {
    const cust = custById.get(cid);
    const recent = hist.slice(-12);
    const totalVolume = Number(hist.reduce((s, o) => s + (Number(o.quantity) || 0), 0).toFixed(2));
    return {
      customer_id: cid,
      customer_name: cust?.party_name || 'Customer',
      salesperson_name: cust?.salesperson_name || '',
      total_orders: hist.length,
      total_volume: totalVolume,
      recent_orders: recent
    };
  });

  // Sort by most active / highest volume first so top customers always get rich Claude reasoning
  customerSummaries.sort((a, b) => b.total_orders - a.total_orders || b.total_volume - a.total_volume);

  // Dynamically extend org_<slug>_predictions with extra analytical columns for monthly/pattern tracking
  let extraColumnsReady = false;
  try {
    const { error: colErr } = await supabase.rpc('ensure_org_columns', {
      p_table_name: predictionsTable,
      p_columns: [
        { name: 'active_months_count', type: 'INT' },
        { name: 'total_period_volume', type: 'NUMERIC' },
        { name: 'monthly_consistency_pct', type: 'INT' },
        { name: 'churn_risk', type: 'TEXT' }
      ]
    });
    if (!colErr) extraColumnsReady = true;
  } catch {
    // RPC optional; custom_fields JSONB always stores these too
  }

  const today = new Date().toISOString().split('T')[0];
  const systemPrompt = `You are a universal B2B/B2C Reorder & Quantity Prediction AI for Operations Pod SaaS.
You work across ANY industry (including monthly aggregated trend data and transactional order logs).
Analyze each customer's chronological order history to identify:
1. Purchase interval cadence (e.g., if they order monthly, compute average_order_interval_days = 30). CRITICAL: predicted_next_order_date MUST ALWAYS be strictly in the FUTURE (> Today's date). If last_order_date + average_order_interval_days is on or before Today's date, advance forward by multiples of average_order_interval_days until predicted_next_order_date > Today's date.
2. Order quantity pattern (use weighted recent orders + median consistency so steady customers get accurate quantities and growing/declining customers reflect their trajectory). Preserve the exact quantity_unit from the customer's orders (e.g., MT, kg, g, L, pcs).
3. Churn/dormant risk if they stopped ordering in recent months.
4. Confidence score (0-100) and clear reasoning.
Return ONLY valid JSON with no markdown fences or prose.`;

  let predictionsUpserted = 0;
  let lastUpsertError = null;

  // Send top 60 customers (in batches of 20) to Claude for deep AI reasoning;
  // all customers (including 61+) get full deterministic cadence + quantity + trend predictions.
  const claudeResultsById = new Map();
  const claudeResultsByName = new Map();
  const claudeLimit = Math.min(customerSummaries.length, 60);

  for (let i = 0; i < claudeLimit; i += 20) {
    const batch = customerSummaries.slice(i, i + 20);
    const userPrompt = `Today's date: ${today}
Organization: ${orgName || orgSlug}
Industry: ${industry || 'General Business'}
Outreach Alert Window: ${predictionWindowDays || 7} days

Customer Order Summaries (${batch.length} customers):
${JSON.stringify(batch, null, 2)}

Return a single JSON object with a prediction for EVERY customer in the batch:
{
  "predictions": [
    {
      "customer_id": "exact uuid from input",
      "customer_name": "string",
      "primary_product": "most likely product/SKU they will reorder next",
      "last_order_date": "YYYY-MM-DD",
      "last_order_quantity": 0,
      "average_order_quantity": 0,
      "average_order_interval_days": 30,
      "predicted_next_order_date": "YYYY-MM-DD (MUST be strictly > ${today})",
      "predicted_order_quantity": 0,
      "quantity_unit": "string",
      "cadence": "e.g. Monthly (~30 days)",
      "trend": "growing | stable | declining",
      "confidence_score": 85,
      "alert_type": "reorder_due | upcoming | overdue | dormant_winback",
      "tier": "tier_1 | tier_2 | tier_3",
      "churn_risk": "low | medium | high",
      "reasoning": "1-2 concise sentences explaining the pattern, active months, and quantity prediction",
      "action_message": "Recommended outreach action",
      "pipeline_stage": "prediction_due",
      "assigned_salesperson": "string",
      "suggested_unit_price": 0
    }
  ]
}`;

    try {
      const result = await callClaudeJson({
        anthropicKey,
        systemPrompt,
        contentBlocks: [{ type: 'text', text: userPrompt }]
      });
      for (const p of result.predictions || []) {
        if (p.customer_id) claudeResultsById.set(String(p.customer_id), p);
        if (p.customer_name) claudeResultsByName.set(String(p.customer_name).toLowerCase().trim(), p);
      }
    } catch (claudeErr) {
      lastUpsertError = claudeErr?.message || 'Claude call failed';
    }
  }

  // Build predictions for ALL customers and batch upsert in chunks of 100
  const allRowsToUpsert = customerSummaries.map((custSummary) => {
    const pred =
      claudeResultsById.get(String(custSummary.customer_id)) ||
      claudeResultsByName.get(String(custSummary.customer_name).toLowerCase().trim()) ||
      {};

    const hist = custSummary.recent_orders || [];
    const lastOrd = hist[hist.length - 1] || {};
    const avgQty =
      hist.length > 0
        ? Number((hist.reduce((s, o) => s + (Number(o.quantity) || 0), 0) / hist.length).toFixed(2))
        : 0;

    // Weighted recent quantity + median consistency for better accuracy
    const nonZeroQtys = hist.map((o) => Number(o.quantity) || 0).filter((q) => q > 0);
    const sortedQtys = [...nonZeroQtys].sort((a, b) => a - b);
    const medianQty =
      sortedQtys.length > 0
        ? sortedQtys.length % 2 === 1
          ? sortedQtys[Math.floor(sortedQtys.length / 2)]
          : Number(((sortedQtys[sortedQtys.length / 2 - 1] + sortedQtys[sortedQtys.length / 2]) / 2).toFixed(2))
        : avgQty;

    let weightedQty = avgQty;
    if (nonZeroQtys.length >= 3) {
      const last = nonZeroQtys[nonZeroQtys.length - 1];
      const prev = nonZeroQtys[nonZeroQtys.length - 2];
      const prev2 = nonZeroQtys[nonZeroQtys.length - 3];
      weightedQty = Number((last * 0.45 + prev * 0.3 + prev2 * 0.15 + medianQty * 0.1).toFixed(2));
    } else if (nonZeroQtys.length === 2) {
      const last = nonZeroQtys[1];
      const prev = nonZeroQtys[0];
      weightedQty = Number((last * 0.6 + prev * 0.4).toFixed(2));
    } else if (nonZeroQtys.length === 1) {
      weightedQty = Number(nonZeroQtys[0].toFixed(2));
    }

    // Trend detection
    let calcTrend = 'stable';
    if (hist.length >= 2) {
      const firstHalf = hist.slice(0, Math.floor(hist.length / 2));
      const secondHalf = hist.slice(Math.floor(hist.length / 2));
      const avg1 = firstHalf.reduce((s, o) => s + (Number(o.quantity) || 0), 0) / firstHalf.length;
      const avg2 = secondHalf.reduce((s, o) => s + (Number(o.quantity) || 0), 0) / secondHalf.length;
      if (avg2 > avg1 * 1.15) calcTrend = 'growing';
      else if (avg2 < avg1 * 0.85) calcTrend = 'declining';
    }

    // Deterministic interval calculation from dated orders
    const dated = hist.filter((o) => o.order_date).map((o) => new Date(o.order_date).getTime()).sort((a, b) => a - b);
    let calcInterval = 30;
    if (dated.length >= 2) {
      const diffs = [];
      for (let d = 1; d < dated.length; d++) {
        const days = Math.round((dated[d] - dated[d - 1]) / 86400000);
        if (days > 0) diffs.push(days);
      }
      if (diffs.length > 0) {
        calcInterval = Math.max(1, Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length));
      }
    }

    const intervalDays = Math.max(1, Math.round(parseNumeric(pred.average_order_interval_days) || calcInterval));
    const lastDateIso = normalizeDateToIso(pred.last_order_date) || normalizeDateToIso(lastOrd.order_date);
    const todayStartMs = new Date(`${today}T00:00:00Z`).getTime();
    let nextDateIso = normalizeDateToIso(pred.predicted_next_order_date);
    let nextMs = nextDateIso ? new Date(`${nextDateIso}T00:00:00Z`).getTime() : NaN;
    if (!Number.isFinite(nextMs) && lastDateIso) {
      nextMs = new Date(`${lastDateIso}T00:00:00Z`).getTime() + intervalDays * 86400000;
    }
    if (!Number.isFinite(nextMs)) {
      nextMs = todayStartMs + intervalDays * 86400000;
    }
    // Guarantee predicted_next_order_date is ALWAYS strictly in the future (> today)
    while (nextMs <= todayStartMs) {
      nextMs += intervalDays * 86400000;
    }
    nextDateIso = new Date(nextMs).toISOString().split('T')[0];

    const histUnit =
      [...hist].reverse().find(
        (o) => o.quantity_unit && String(o.quantity_unit).trim() && String(o.quantity_unit).toLowerCase() !== 'units'
      )?.quantity_unit ||
      lastOrd.quantity_unit ||
      'units';
    const resolvedUnit =
      pred.quantity_unit && String(pred.quantity_unit).trim() && String(pred.quantity_unit).toLowerCase() !== 'units'
        ? pred.quantity_unit
        : histUnit;

    const activeMonths = new Set(hist.filter((o) => o.order_date).map((o) => String(o.order_date).slice(0, 7))).size;
    const consistencyPct = Math.min(100, Math.round((activeMonths / Math.max(activeMonths, 5)) * 100));
    const churnRisk = pred.churn_risk || (activeMonths <= 1 ? 'high' : calcTrend === 'declining' ? 'medium' : 'low');

    const row = {
      organisation_id: resolvedOrgId,
      customer_id: custSummary.customer_id,
      prediction_date: today,
      last_order_date: lastDateIso,
      last_order_quantity: parseNumeric(pred.last_order_quantity) || Number(lastOrd.quantity) || 0,
      average_order_quantity: parseNumeric(pred.average_order_quantity) || avgQty,
      average_order_interval_days: intervalDays,
      predicted_next_order_date: nextDateIso,
      predicted_order_quantity: parseNumeric(pred.predicted_order_quantity) || weightedQty,
      quantity_unit: resolvedUnit,
      cadence: pred.cadence || `Every ~${intervalDays} days (${activeMonths} active months)`,
      trend: pred.trend || calcTrend,
      confidence_score: parseNumeric(pred.confidence_score) || Math.min(95, 55 + activeMonths * 8),
      alert_type: pred.alert_type || (churnRisk === 'high' ? 'dormant_winback' : 'upcoming'),
      tier: pred.tier || (custSummary.total_volume > 100 ? 'tier_1' : 'tier_2'),
      reasoning:
        pred.reasoning ||
        `Ordered in ${activeMonths} month(s) totaling ${custSummary.total_volume} ${resolvedUnit} (avg ${avgQty} ${resolvedUnit}/order every ~${intervalDays} days).`,
      action_message: pred.action_message || (churnRisk === 'high' ? 'Win-back outreach' : 'Send reorder check-in'),
      pipeline_stage: pred.pipeline_stage || 'prediction_due',
      assigned_salesperson: pred.assigned_salesperson || custSummary.salesperson_name || '',
      salesperson_rate: parseNumeric(pred.suggested_unit_price) || Number(lastOrd.unit_price) || 0,
      product_data: { product_name: pred.primary_product || lastOrd.product_name || '' },
      custom_fields: {
        active_months_count: activeMonths,
        total_period_volume: custSummary.total_volume,
        monthly_consistency_pct: consistencyPct,
        churn_risk: churnRisk
      },
      processed_at: new Date().toISOString()
    };

    const daysUntilNext = Math.round((nextMs - todayStartMs) / 86400000);
    if (daysUntilNext <= (predictionWindowDays || 7) && row.alert_type !== 'dormant_winback') {
      row.alert_type = 'reorder_due';
    }

    if (custSummary.total_orders < 3) {
      row.confidence_score = Math.min(row.confidence_score, 40);
      row.custom_fields.low_confidence = true;
      row.reasoning = `${row.reasoning} Low confidence: fewer than 3 orders.`;
    }

    if (extraColumnsReady) {
      row.active_months_count = activeMonths;
      row.total_period_volume = custSummary.total_volume;
      row.monthly_consistency_pct = consistencyPct;
      row.churn_risk = churnRisk;
    }

    return row;
  });

  for (let i = 0; i < allRowsToUpsert.length; i += 100) {
    const chunk = allRowsToUpsert.slice(i, i + 100);
    const { error: predErr } = await supabase
      .from(predictionsTable)
      .upsert(chunk, { onConflict: 'customer_id' });
    if (predErr) {
      lastUpsertError = predErr.message;
    } else {
      predictionsUpserted += chunk.length;
    }
  }

  if (predictionsUpserted === 0 && lastUpsertError) {
    return {
      success: false,
      error: `Failed saving predictions to ${predictionsTable}: ${lastUpsertError}`
    };
  }

  return {
    success: true,
    orgId: resolvedOrgId,
    orgSlug,
    predictionsTable,
    predictionsUpserted
  };
}

export async function runCrrSyncAndPredict(params) {
  const ingestRes = await runCrrIngest(params);
  if (!ingestRes.success) return ingestRes;

  const predictRes = await runCrrPredict({
    orgId: ingestRes.orgId,
    orgSlug: params.orgSlug,
    orgName: params.orgName,
    industry: params.industry,
    predictionWindowDays: params.predictionWindowDays
  });
  if (!predictRes.success) return predictRes;

  return {
    success: true,
    orgId: ingestRes.orgId,
    orgSlug: params.orgSlug,
    customersProcessed: ingestRes.customersCount,
    ordersUpserted: ingestRes.ordersUpserted,
    predictionsUpserted: predictRes.predictionsUpserted
  };
}
