import { createClient } from '@supabase/supabase-js';
import XLSX from 'xlsx';
import { parseWorkbook } from '../shared/sheetParse.mjs';
import {
  coerceValue,
  customerKey,
  detectDayFirst,
  isSummaryName,
  mergeMapping,
  normalizeDate,
  parseNumeric,
  planColumns,
  sheetConfigFields,
  shortHash,
  toNumber
} from './ingestUtils.mjs';
import { predictCustomer } from './predictionEngine.mjs';
import { inspectSource, missingColumnIssues } from './ingestIssues.mjs';
import { explainError, makeIssue } from '../shared/uploadIssues.mjs';
import { findDataEnd, isMonthlyData, trainReorderModel } from './reorderModel.mjs';
import { supabaseConfig } from './supabaseServer.mjs';

// Created on first use so that .env values loaded by Vite are picked up
let client = null;
export function db() {
  if (!client) {
    const { url, key } = supabaseConfig();
    client = createClient(url, key);
  }
  return client;
}

/** Test hook: swap in a fake Supabase client. */
export function setSupabaseClient(fake) {
  client = fake;
}

const UPGRADE_HINT = 'Run supabase_crr_upgrade.sql once in the Supabase SQL Editor';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractCurrencyCode(val) {
  if (!val || typeof val !== 'string') return '';
  const match = val.trim().match(/\b([A-Za-z]{3})\b/);
  return match ? match[1].toUpperCase() : '';
}

function extractSpreadsheetId(url) {
  const match = String(url || '').match(/\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : '';
}

function extractJsonObject(rawText) {
  if (!rawText) return {};
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(cleaned);
}

/** Supabase returns at most 1000 rows per request; read every page. */
export async function fetchAll(buildQuery, cap = Infinity) {
  const rows = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await buildQuery().range(from, from + 999);
    if (error) return { data: rows, error };
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { data: rows, error: null };
}

async function fetchGoogleSheetData(sheet) {
  const fail = (error) => ({ error });
  const spreadsheetId = extractSpreadsheetId(sheet.url);
  if (!spreadsheetId) return fail('Invalid Google Sheet URL');

  const base = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export`;
  const wantedTab = String(sheet.tabName || '').trim();
  const gid = String(sheet.url).match(/[#&?]gid=(\d+)/)?.[1];
  // A link to a specific tab (gid) wins when no tab name was typed
  const byGid = gid && (!wantedTab || wantedTab === 'Sheet1');

  const res = await fetch(byGid ? `${base}?format=csv&gid=${gid}` : `${base}?format=xlsx`);
  const type = res.headers.get('content-type') || '';
  if (!res.ok || type.includes('text/html')) {
    return fail('Could not read the Google Sheet. Set sharing to "Anyone with the link can view".');
  }

  const tabs = byGid
    ? parseWorkbook(XLSX, await res.text(), { isText: true })
    : parseWorkbook(XLSX, new Uint8Array(await res.arrayBuffer()));
  if (tabs.length === 0) return fail('The Google Sheet has no data rows.');

  let tab = tabs.find((t) => t.name.toLowerCase() === wantedTab.toLowerCase());
  if (!tab) {
    if (byGid || !wantedTab || wantedTab === 'Sheet1' || tabs.length === 1) tab = tabs[0];
    else return fail(`Tab "${wantedTab}" not found. Available tabs: ${tabs.map((t) => t.name).join(', ')}`);
  }

  return {
    name: sheet.name,
    type: sheet.type,
    description: sheet.description || '',
    columnDetails: sheet.columnDetails || '',
    tabName: tab.name,
    headers: tab.headers,
    records: tab.rows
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
  const rawText = data?.content?.find((b) => b.type === 'text')?.text || '{}';
  return extractJsonObject(rawText);
}

async function resolveOrgId(orgId, orgSlug) {
  if (orgId && String(orgId).match(/^[0-9a-f-]{36}$/i)) return orgId;
  const { data: orgRow } = await db()
    .from('crr_organizations')
    .select('id')
    .eq('settings->>org_slug', orgSlug)
    .limit(1)
    .single();
  return orgRow?.id || null;
}

async function loadOrgSettings(orgId) {
  try {
    const { data } = await db()
      .from('crr_organizations')
      .select('currency, prediction_window_days')
      .eq('id', orgId)
      .limit(1)
      .single();
    return {
      currency: extractCurrencyCode(data?.currency) || 'INR',
      windowDays: Number(data?.prediction_window_days) || 0
    };
  } catch {
    return { currency: 'INR', windowDays: 0 };
  }
}

/** Ask Claude for the column mapping; rules fill any gap and take over if the call fails. */
async function inferColumnMapping({ anthropicKey, orgName, industry, source, warnings }) {
  if (!anthropicKey) return mergeMapping(null, source.headers, source.records);

  const systemPrompt = `You are a universal data schema mapper for Operations Pod SaaS (any industry).
Given spreadsheet column headers, user description, and sample rows, detect whether the sheet is:
1. "transactional": each row is a single order with an order date column.
2. "monthly_pivot": each row is a customer/party and multiple columns represent months/periods (e.g. Apr-26, May-26, Jun-26) with quantities or amounts in each month cell.
Only map a money field (unit_price_col, total_amount_col) when the column really contains money, never a quantity.
Return ONLY valid JSON with exact column header names (or null if not present).`;

  const userPrompt = `Organization: ${orgName}
Industry: ${industry || 'General Business'}
Source Name: ${source.name}
Source Type: ${source.type}
User Description: ${source.description || ''}
Column Details: ${source.columnDetails || ''}
Headers: ${JSON.stringify(source.headers)}
Sample Rows: ${JSON.stringify(source.records.slice(0, 8), null, 2)}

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
  "currency": "USD or INR or EUR etc., or null",
  "pivot_periods": [
    { "col": "exact month/period header name (exclude Total column)", "date": "YYYY-MM-01" }
  ],
  "pivot_value_type": "quantity | amount",
  "contact_person_col": "exact header name or null",
  "phone_col": "exact header name or null",
  "email_col": "exact header name or null",
  "salesperson_col": "exact header name or null"
}`;

  try {
    const ai = await callClaudeJson({
      anthropicKey,
      systemPrompt,
      contentBlocks: [{ type: 'text', text: userPrompt }]
    });
    return mergeMapping(ai, source.headers, source.records);
  } catch (err) {
    warnings.push(`${source.name}: AI column mapping unavailable, used automatic rules (${String(err?.message || err).slice(0, 120)}).`);
    return mergeMapping(null, source.headers, source.records);
  }
}

/** Column names and types that already exist on a table (from the PostgREST schema). */
async function getExistingColumns(table) {
  try {
    const { url, key } = supabaseConfig();
    const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!res.ok) return {};
    const spec = await res.json();
    const props = spec?.definitions?.[table]?.properties || {};
    const out = {};
    for (const [name, info] of Object.entries(props)) {
      const format = String(info.format || '');
      out[name] = format === 'numeric' ? 'NUMERIC' : format === 'date' ? 'DATE' : 'TEXT';
    }
    return out;
  } catch {
    return {};
  }
}

/** Insert in chunks; waits for Supabase to notice newly added columns. */
async function upsertRows(table, rows, warnings) {
  let droppedColumns = false;
  for (let i = 0; i < rows.length; i += 200) {
    let chunk = rows.slice(i, i + 200);
    if (droppedColumns) chunk = chunk.map(stripSheetColumns);
    let error;
    for (let attempt = 0; attempt < 5; attempt++) {
      ({ error } = await db().from(table).upsert(chunk, { onConflict: 'source_record_id' }));
      if (!error || !isUnknownColumn(error)) break;
      await sleep(1500);
    }
    if (error && isUnknownColumn(error)) {
      droppedColumns = true;
      warnings.push(`New sheet columns are not visible in ${table} yet; their values were saved in source_data. Re-sync in a minute.`);
      ({ error } = await db().from(table).upsert(chunk.map(stripSheetColumns), { onConflict: 'source_record_id' }));
    }
    if (error) return error;
  }
  return null;
}

const isUnknownColumn = (error) => error.code === 'PGRST204' || /could not find the .* column/i.test(error.message || '');
const stripSheetColumns = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith('col_')));

/**
 * Give every spreadsheet column its own database column on `table`.
 * Returns the column plan, or [] (values still kept in source_data) if columns cannot be added.
 */
async function prepareSheetColumns(table, source, tableState, warnings) {
  if (!tableState.existing) tableState.existing = await getExistingColumns(table);
  const plan = planColumns(source.headers, source.records, tableState.existing);
  const missing = plan.filter((c) => !tableState.existing[c.name]);
  for (let i = 0; i < missing.length; i += 50) {
    const { error } = await db().rpc('ensure_org_columns', {
      p_table_name: table,
      p_columns: missing.slice(i, i + 50).map(({ name, type }) => ({ name, type }))
    });
    if (error) {
      warnings.push(`Could not add columns to ${table} (${error.message}). All values are kept in source_data. ${UPGRADE_HINT}.`);
      return [];
    }
  }
  for (const c of plan) tableState.existing[c.name] = c.type;
  tableState.added += missing.length;
  return plan;
}

const sheetValues = (row, plan) => Object.fromEntries(plan.map((c) => [c.name, coerceValue(row[c.header], c)]));

/** Remove rows from an earlier import of the same source, only after the new rows are safely stored. */
async function removeStaleRows(table, orgId, prefix, importId) {
  await db()
    .from(table)
    .delete()
    .eq('organisation_id', orgId)
    .like('source_record_id', `${prefix.replace(/[\\%_]/g, '\\$&')}%`)
    .neq('custom_fields->>import_id', importId);
}

/** Rows written by the previous importer used `<slug>_<source>_<row>_...` ids. */
async function removeLegacyRows(table, orgId, orgSlug, sourceName, allSourceNames) {
  const prefix = `${orgSlug}_${sourceName}_`;
  const longer = allSourceNames.filter((n) => n !== sourceName && n.startsWith(`${sourceName}_`)).map((n) => `${orgSlug}_${n}_`);
  const { data } = await fetchAll(() =>
    db().from(table).select('id, source_record_id').eq('organisation_id', orgId).like('source_record_id', `${prefix.replace(/[\\%_]/g, '\\$&')}%`)
  );
  const ids = (data || [])
    .filter((r) => /^\d+_/.test(String(r.source_record_id).slice(prefix.length)))
    .filter((r) => !longer.some((p) => String(r.source_record_id).startsWith(p)))
    .map((r) => r.id);
  for (let i = 0; i < ids.length; i += 100) {
    await db().from(table).delete().in('id', ids.slice(i, i + 100));
  }
}

/**
 * STEP 1: Universal Data Ingestion & Normalization
 * Maps Google Sheets, CSV, Excel, JSON or PDF into crr_customers, crr_contacts and org_<slug>_orders.
 * Every spreadsheet column becomes a `col_*` column; the untouched row is also kept in source_data.
 * Sheets without orders (contact lists, catalogues, ...) are stored in org_<slug>_records.
 */
export async function runCrrIngest({ orgId, orgSlug, orgName, industry, sheets, force = false }) {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  const resolvedOrgId = await resolveOrgId(orgId, orgSlug);
  if (!resolvedOrgId) {
    return {
      success: false,
      error: `Organization "${orgSlug}" not found in crr_organizations. Complete onboarding or provision the org in Organizations first.`
    };
  }

  const { currency: orgCurrency } = await loadOrgSettings(resolvedOrgId);
  const ordersTable = `org_${orgSlug}_orders`;
  const recordsTable = `org_${orgSlug}_records`;
  const tabularSources = [];
  const pdfDocuments = [];
  const warnings = [];
  const issues = [];

  for (const sheet of sheets || []) {
    if ((sheet.sourceKind === 'pdf' || sheet.fileName?.toLowerCase().endsWith('.pdf')) && sheet.fileBase64) {
      pdfDocuments.push(sheet);
    } else if (Array.isArray(sheet.parsedRows) && sheet.parsedRows.length > 0) {
      tabularSources.push({
        id: sheet.id,
        name: sheet.name,
        type: sheet.type,
        url: sheet.url || '',
        sourceKind: sheet.sourceKind,
        fileName: sheet.fileName,
        tabName: sheet.tabName,
        description: sheet.description || '',
        columnDetails: sheet.columnDetails || '',
        headers: sheet.parsedHeaders?.length ? sheet.parsedHeaders : Object.keys(sheet.parsedRows[0]),
        records: sheet.parsedRows
      });
    } else if (sheet.url && sheet.url.startsWith('http')) {
      const fetched = await fetchGoogleSheetData(sheet);
      if (fetched.error) issues.push(explainError(sheet.name, fetched.error));
      else tabularSources.push({ ...fetched, id: sheet.id, url: sheet.url });
    }
  }

  if (tabularSources.length === 0 && pdfDocuments.length === 0) {
    return {
      success: false,
      error: issues[0] ? `${issues[0].file}: ${issues[0].title}` : 'No data found. Drop a CSV/Excel/PDF file or connect a shared Google Sheet.',
      issues
    };
  }
  if (pdfDocuments.length > 0 && !anthropicKey) {
    return { success: false, error: 'Reading PDFs needs ANTHROPIC_API_KEY in .env. Add it and restart the server.' };
  }

  // Map every source first so that a mapping question is raised before anything is written
  const mapped = [];
  for (const src of tabularSources) {
    const mapping = await inferColumnMapping({ anthropicKey, orgName: orgName || orgSlug, industry, source: src, warnings });
    const isPivot = mapping.dataset_shape === 'monthly_pivot' && mapping.pivot_periods?.length > 0;
    const hasOrders = isPivot || Boolean(mapping.order_date_col);
    // A sheet declared as orders must be usable as orders; anything else without dates is reference data
    const expectsOrders = src.type === 'previous_orders' || ['orders', 'both'].includes(mapping.dataset_role);
    const missing = [];
    if (expectsOrders) {
      if (!mapping.customer_name_col) missing.push('customer_name_col');
      if (!hasOrders) missing.push(mapping.dataset_shape === 'monthly_pivot' ? 'pivot_periods' : 'order_date_col');
    }
    if (missing.length > 0 && !force) {
      return {
        success: false,
        needsConfirmation: true,
        mappingWarning: { source: src.name, mapping, missing },
        error: `${src.name} is missing required columns.`,
        issues: [...issues, ...missingColumnIssues(src, missing)]
      };
    }
    const kind =
      mapping.dataset_role === 'contacts' && !isPivot ? 'contacts' : hasOrders || expectsOrders ? 'orders' : 'reference';
    mapped.push({ src, mapping, isPivot, kind });
  }

  const { data: existingCustomers, error: custLoadErr } = await fetchAll(() =>
    db().from('crr_customers').select('id, party_name').eq('organisation_id', resolvedOrgId).order('id')
  );
  if (custLoadErr) return { success: false, error: `Supabase crr_customers error: ${custLoadErr.message}` };

  const customerIdMap = new Map();
  for (const c of existingCustomers) {
    if (c.party_name) customerIdMap.set(customerKey(c.party_name), c.id);
  }

  const createCustomers = async (list) => {
    const fresh = new Map();
    for (const { name, salesRep } of list) {
      const key = customerKey(name);
      if (key && !isSummaryName(name) && !customerIdMap.has(key) && !fresh.has(key)) {
        fresh.set(key, {
          organisation_id: resolvedOrgId,
          party_name: name,
          company_name: name,
          salesperson_name: salesRep || '',
          status: 'active'
        });
      }
    }
    const rows = [...fresh.values()];
    for (let i = 0; i < rows.length; i += 100) {
      const { data, error } = await db().from('crr_customers').insert(rows.slice(i, i + 100)).select('id, party_name');
      if (error) warnings.push(`Customer insert failed: ${error.message}`);
      for (const c of data || []) customerIdMap.set(customerKey(c.party_name), c.id);
    }
  };

  const importId = `${Date.now()}`;
  const normalizedOrders = [];
  const referenceRows = [];
  const contactRecords = [];
  const skippedRows = { noCustomer: 0, noDate: 0, zeroQty: 0 };
  const tableState = { orders: { added: 0 }, records: { added: 0 } };
  const sourceSummaries = [];
  let recordsReady = null;

  for (const { src, mapping, isPivot, kind } of mapped) {
    const prefix = `${orgSlug}:${shortHash(src.name)}:`;
    const text = (row, col) => (col ? String(row[col] ?? '').trim() : '');
    const customerNameOf = (row) =>
      text(row, mapping.customer_name_col) ||
      text(row, mapping.contact_person_col) ||
      text(row, mapping.phone_col) ||
      text(row, mapping.email_col) ||
      (kind === 'orders' && !mapping.customer_name_col ? 'General Customer' : '');

    issues.push(...inspectSource({ source: src, mapping, isPivot, kind, knownCustomers: new Set(customerIdMap.keys()) }));

    if (kind !== 'reference') {
      await createCustomers(src.records.map((row) => ({ name: customerNameOf(row), salesRep: text(row, mapping.salesperson_col) })));
    }

    let plan = [];
    let table = null;
    if (kind === 'orders') {
      table = ordersTable;
      plan = await prepareSheetColumns(ordersTable, src, tableState.orders, warnings);
    } else {
      if (recordsReady === null) {
        const { error } = await db().rpc('ensure_org_records_table', { p_org_slug: orgSlug, p_org_id: resolvedOrgId });
        recordsReady = !error;
        if (error) warnings.push(`Non-order sheets need the ${recordsTable} table. ${UPGRADE_HINT} (${error.message}).`);
      }
      if (recordsReady) {
        table = recordsTable;
        plan = await prepareSheetColumns(recordsTable, src, tableState.records, warnings);
      }
    }

    const dayFirst = mapping.order_date_col ? detectDayFirst(src.records.map((r) => r[mapping.order_date_col])) : true;
    const currency = extractCurrencyCode(mapping.currency) || orgCurrency;
    let stored = 0;

    src.records.forEach((row, idx) => {
      const custName = customerNameOf(row);
      const custId = custName && !isSummaryName(custName) ? customerIdMap.get(customerKey(custName)) : null;

      if (kind !== 'reference' && custId) {
        const phone = text(row, mapping.phone_col);
        const email = text(row, mapping.email_col);
        const person = text(row, mapping.contact_person_col);
        if (phone || email || person) {
          contactRecords.push({
            organisation_id: resolvedOrgId,
            customer_id: custId,
            contact_person: person || custName,
            phone,
            email,
            is_primary: true,
            preferred_channel: phone ? 'whatsapp' : 'email'
          });
        }
      }

      if (kind !== 'orders') {
        if (!table) return;
        stored++;
        referenceRows.push({
          organisation_id: resolvedOrgId,
          customer_id: custId || null,
          source_name: src.name,
          row_number: idx + 1,
          source_record_id: `${prefix}${idx + 1}`,
          source_data: row,
          custom_fields: { import_id: importId },
          ...sheetValues(row, plan)
        });
        return;
      }

      if (!custId) {
        skippedRows.noCustomer++;
        return;
      }

      const unit = text(row, mapping.quantity_unit_col) || mapping.default_unit || 'units';
      const base = {
        organisation_id: resolvedOrgId,
        customer_id: custId,
        order_line_number: idx + 1,
        product_name: text(row, mapping.product_name_col) || src.name,
        product_code: text(row, mapping.product_code_col),
        quantity_unit: unit,
        currency,
        order_status: 'completed',
        custom_fields: { import_id: importId, source_name: src.name },
        ...sheetValues(row, plan)
      };

      if (isPivot) {
        // One order per month that has a value; the full original row travels with each
        let any = false;
        mapping.pivot_periods.forEach((period, p) => {
          const value = toNumber(row[period.col]);
          if (value === null || value <= 0) return;
          any = true;
          stored++;
          const isAmount = mapping.pivot_value_type === 'amount';
          normalizedOrders.push({
            ...base,
            order_number: `${src.name.slice(0, 8)}_${period.col}_${idx + 1}`,
            order_date: normalizeDate(period.col) || normalizeDate(period.date),
            quantity: isAmount ? null : value,
            unit_price: null,
            total_amount: isAmount ? value : null,
            source_record_id: `${prefix}${idx + 1}:${p}`,
            source_data: { ...row, _period: period.col }
          });
        });
        if (!any) {
          // Customers with no activity keep their row (and columns), with no quantity or date
          stored++;
          skippedRows.zeroQty++;
          normalizedOrders.push({
            ...base,
            order_number: `${src.name.slice(0, 8)}_${idx + 1}`,
            order_date: null,
            quantity: null,
            unit_price: null,
            total_amount: null,
            source_record_id: `${prefix}${idx + 1}`,
            source_data: row
          });
        }
        return;
      }

      const orderDate = mapping.order_date_col ? normalizeDate(row[mapping.order_date_col], { dayFirst }) : null;
      const quantity = mapping.quantity_col ? toNumber(row[mapping.quantity_col]) : null;
      const unitPrice = mapping.unit_price_col ? toNumber(row[mapping.unit_price_col]) : null;
      let total = mapping.total_amount_col ? toNumber(row[mapping.total_amount_col]) : null;
      if (total === null && quantity !== null && unitPrice !== null) total = Number((quantity * unitPrice).toFixed(2));
      if (!orderDate) skippedRows.noDate++;
      stored++;
      normalizedOrders.push({
        ...base,
        order_number: text(row, mapping.order_number_col) || `${src.name.slice(0, 10)}_${idx + 1}`,
        order_date: orderDate,
        quantity,
        unit_price: unitPrice,
        total_amount: total,
        source_record_id: `${prefix}${idx + 1}`,
        source_data: row
      });
    });

    sourceSummaries.push({
      name: src.name,
      kind,
      table,
      prefix,
      mapping,
      rows: src.records.length,
      stored,
      columns: src.headers.length,
      columnMap: plan.map(({ header, name, type }) => ({ header, column: name, type }))
    });
  }

  // PDF documents are extracted directly by Claude
  const pdfPrefixes = [];
  for (const pdf of pdfDocuments) {
    const pdfRes = await callClaudeJson({
      anthropicKey,
      systemPrompt: 'Extract structured customer and order JSON from the attached PDF. Return ONLY valid JSON. Use null for anything the document does not state; never invent prices.',
      contentBlocks: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.fileBase64 } },
        {
          type: 'text',
          text: `Extract all customers, contacts, and historical orders from this PDF document for ${orgName || orgSlug} (${industry || 'General Business'}).
Return ONLY valid JSON:
{
  "customers": [{ "party_name": "string", "contact_person": "string", "phone": "string", "email": "string", "salesperson_name": "string" }],
  "orders": [{ "customer_name": "string", "order_number": "string", "order_date": "YYYY-MM-DD", "product_name": "string", "quantity": null, "quantity_unit": "units", "unit_price": null, "total_amount": null }]
}`
        }
      ]
    });

    const orders = pdfRes.orders || [];
    if (orders.length === 0 && !pdfRes.customers?.length) {
      issues.push(makeIssue('error', pdf.name, 'We found nothing to import in this PDF', 'No customers or orders could be read from it. It may be a scan that is too blurry, or a different kind of document.', [
        'Check that the PDF shows customer names and orders.',
        'If you can, upload the same data as Excel or CSV instead.'
      ]));
    }
    await createCustomers([
      ...(pdfRes.customers || []).map((c) => ({ name: String(c.party_name || '').trim(), salesRep: c.salesperson_name })),
      ...orders.map((o) => ({ name: String(o.customer_name || '').trim() }))
    ]);
    for (const c of pdfRes.customers || []) {
      const cid = customerIdMap.get(customerKey(c.party_name));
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

    const prefix = `${orgSlug}:${shortHash(`pdf:${pdf.name}`)}:`;
    pdfPrefixes.push(prefix);
    orders.forEach((o, idx) => {
      const cid = customerIdMap.get(customerKey(o.customer_name));
      if (!cid) {
        skippedRows.noCustomer++;
        return;
      }
      normalizedOrders.push({
        organisation_id: resolvedOrgId,
        customer_id: cid,
        order_number: o.order_number || `PDF_${idx + 1}`,
        order_line_number: idx + 1,
        order_date: normalizeDate(o.order_date),
        product_name: o.product_name || 'Order Item',
        quantity: toNumber(o.quantity),
        quantity_unit: o.quantity_unit || 'units',
        unit_price: toNumber(o.unit_price),
        total_amount: toNumber(o.total_amount),
        currency: orgCurrency,
        order_status: 'completed',
        source_record_id: `${prefix}${idx + 1}`,
        source_data: o,
        custom_fields: { import_id: importId, source_name: pdf.name }
      });
    });
  }

  // Contacts: one per customer, skipping customers that already have one
  const uniqueContacts = [...new Map(contactRecords.map((c) => [c.customer_id, c])).values()];
  if (uniqueContacts.length > 0) {
    const { data: existingContacts, error } = await fetchAll(() =>
      db().from('crr_contacts').select('customer_id').eq('organisation_id', resolvedOrgId).order('customer_id')
    );
    const have = new Set((error ? [] : existingContacts).map((c) => c.customer_id));
    const toInsert = uniqueContacts.filter((c) => !have.has(c.customer_id));
    for (let i = 0; i < toInsert.length; i += 100) {
      const { error: insErr } = await db().from('crr_contacts').insert(toInsert.slice(i, i + 100));
      if (insErr) warnings.push(`Contact insert failed: ${insErr.message}`);
    }
  }

  const orderError = await upsertRows(ordersTable, normalizedOrders, warnings);
  if (orderError) {
    return {
      success: false,
      error: `Failed inserting into ${ordersTable}: ${orderError.message}. Make sure ${ordersTable} exists in Supabase.`
    };
  }
  const recordError = await upsertRows(recordsTable, referenceRows, warnings);
  if (recordError) warnings.push(`Could not save rows into ${recordsTable}: ${recordError.message}`);

  const allNames = mapped.map((m) => m.src.name);
  for (const s of sourceSummaries) {
    if (!s.table || (s.table === recordsTable && recordError)) continue;
    await removeStaleRows(s.table, resolvedOrgId, s.prefix, importId);
    if (s.table === ordersTable) await removeLegacyRows(ordersTable, resolvedOrgId, orgSlug, s.name, allNames);
  }
  for (const prefix of pdfPrefixes) await removeStaleRows(ordersTable, resolvedOrgId, prefix, importId);

  // Remember each sheet's mapping, including which database column holds which header
  for (const { src, mapping } of mapped) {
    const summary = sourceSummaries.find((s) => s.name === src.name);
    const payload = {
      organisation_id: resolvedOrgId,
      source_name: src.name,
      ...sheetConfigFields(src, summary?.kind, true),
      sheet_url: String(src.url || '').trim() || src.name,
      tab_name: src.tabName || 'Sheet1',
      description: src.description || '',
      detected_columns: src.headers,
      column_mappings: { ...mapping, database_columns: summary?.columnMap || [] },
      is_active: true,
      last_synced_at: new Date().toISOString()
    };
    const { data: found } = await db()
      .from('crr_sheets_config')
      .select('id')
      .eq('organisation_id', resolvedOrgId)
      .eq('source_name', src.name)
      .limit(1);
    const { error } = found?.[0]?.id
      ? await db().from('crr_sheets_config').update(payload).eq('id', found[0].id)
      : await db().from('crr_sheets_config').insert(payload);
    if (error) warnings.push(`Could not save sheet settings for ${src.name}: ${error.message}`);
  }

  return {
    success: true,
    orgId: resolvedOrgId,
    orgSlug,
    ordersTable,
    customersCount: customerIdMap.size,
    ordersUpserted: normalizedOrders.length,
    recordsUpserted: recordError ? 0 : referenceRows.length,
    columnsAdded: tableState.orders.added + tableState.records.added,
    sources: sourceSummaries.map(({ name, kind, table, rows, stored, columns }) => ({ name, kind, table, rows, stored, columns })),
    warnings: [...new Set(warnings)],
    issues,
    skippedRows
  };
}

/**
 * STEP 2: Reorder prediction.
 * Reads every order for the organisation and runs the backtested forecasting engine per customer.
 */
export async function runCrrPredict({ orgId, orgSlug, predictionWindowDays, customerId }) {
  const resolvedOrgId = await resolveOrgId(orgId, orgSlug);
  if (!resolvedOrgId) {
    return { success: false, error: `Organization "${orgSlug}" not found in crr_organizations.` };
  }

  const ordersTable = `org_${orgSlug}_orders`;
  const predictionsTable = `org_${orgSlug}_predictions`;
  const settings = await loadOrgSettings(resolvedOrgId);
  const windowDays = settings.windowDays || predictionWindowDays || 7;

  const scoped = (query, column) => (customerId ? query.eq(column, customerId) : query);

  const { data: customers } = await fetchAll(() =>
    scoped(db().from('crr_customers').select('*').eq('organisation_id', resolvedOrgId), 'id').order('id')
  );
  // Every order is read even for a single customer: the model learns from all of them
  const { data: orders, error: ordErr } = await fetchAll(() =>
    db()
      .from(ordersTable)
      .select('id, customer_id, order_date, product_name, quantity, quantity_unit, unit_price, total_amount')
      .eq('organisation_id', resolvedOrgId)
      .order('id')
  );

  if (ordErr) {
    return { success: false, error: `Could not read ${ordersTable}: ${ordErr.message}. Sync your data first.` };
  }
  if (orders.length === 0) {
    return { success: false, error: `No orders found in ${ordersTable}. Upload a file or sheet and sync it first.` };
  }

  const { data: existing } = await fetchAll(() =>
    scoped(db().from(predictionsTable).select('*').eq('organisation_id', resolvedOrgId), 'customer_id').order('customer_id')
  );
  const existingByCust = new Map((existing || []).map((p) => [p.customer_id, p]));

  const { error: colErr } = await db().rpc('ensure_org_columns', {
    p_table_name: predictionsTable,
    p_columns: [
      { name: 'active_months_count', type: 'INT' },
      { name: 'total_period_volume', type: 'NUMERIC' },
      { name: 'monthly_consistency_pct', type: 'INT' },
      { name: 'churn_risk', type: 'TEXT' }
    ]
  });

  const custById = new Map(customers.map((c) => [c.id, c]));
  const grouped = new Map();
  for (const o of orders) {
    if (!o.customer_id) continue;
    if (!grouped.has(o.customer_id)) grouped.set(o.customer_id, []);
    grouped.get(o.customer_id).push(o);
  }

  const today = new Date().toISOString().slice(0, 10);
  const dataEnd = findDataEnd(orders, today);
  const monthlyData = isMonthlyData(orders);
  const model = trainReorderModel(grouped, { dataEnd });
  const rows = [];
  let skippedNoHistory = 0;

  for (const [cid, history] of grouped) {
    if (customerId && cid !== customerId) continue;
    const p = predictCustomer(history, {
      today,
      windowDays,
      dataEnd,
      monthlyData: monthlyData || undefined,
      probability: model ? model.probability(history) : null
    });
    if (!p) {
      skippedNoHistory++;
      continue;
    }
    const cust = custById.get(cid);
    const prev = existingByCust.get(cid);
    // Keep the sales stage the team set, unless a newer order has arrived since (a new cycle starts)
    const newOrderArrived = prev?.last_order_date && p.lastOrderDate > prev.last_order_date;
    const stage = prev && !newOrderArrived ? prev.pipeline_stage || 'prediction_due' : 'prediction_due';

    const row = {
      organisation_id: resolvedOrgId,
      customer_id: cid,
      prediction_date: today,
      last_order_date: p.lastOrderDate,
      last_order_quantity: p.lastOrderQuantity,
      average_order_quantity: p.averageOrderQuantity,
      average_order_interval_days: p.intervalDays,
      predicted_next_order_date: p.nextDate,
      predicted_order_quantity: p.quantity,
      quantity_unit: p.quantityUnit,
      cadence: p.cadence,
      trend: p.trend,
      confidence_score: p.confidence,
      alert_type: p.alertType,
      tier: p.totalOrders >= 6 && p.confidence >= 60 ? 'tier_1' : p.totalOrders >= 3 ? 'tier_2' : 'tier_3',
      reasoning: p.reasoning,
      action_message: p.actionMessage,
      pipeline_stage: stage,
      assigned_salesperson: prev?.assigned_salesperson || cust?.salesperson_name || '',
      salesperson_rate: stage !== 'prediction_due' && prev?.salesperson_rate ? prev.salesperson_rate : p.unitPrice,
      rate_currency: settings.currency,
      product_data: { product_name: p.primaryProduct },
      custom_fields: {
        has_money: p.hasMoney,
        predicted_value: p.predictedValue,
        unit_price: p.unitPrice,
        currency: p.hasMoney ? settings.currency : null,
        orders_analyzed: p.totalOrders,
        missed_cycles: p.missedCycles,
        days_since_last_order: p.daysSinceLast,
        timing_error_days: p.timingErrorDays,
        quantity_error_pct: p.quantityErrorPct,
        active_months_count: p.activeMonths,
        total_period_volume: p.totalVolume,
        monthly_consistency_pct: p.consistencyPct,
        churn_risk: p.churnRisk,
        low_confidence: p.totalOrders < 3,
        data_ends_on: dataEnd,
        confidence_basis: model ? 'learned_from_all_customers' : 'own_history'
      },
      processed_at: new Date().toISOString()
    };

    if (!colErr) {
      row.active_months_count = p.activeMonths;
      row.total_period_volume = p.totalVolume;
      row.monthly_consistency_pct = p.consistencyPct;
      row.churn_risk = p.churnRisk;
    }
    rows.push(row);
  }

  if (rows.length === 0) {
    return { success: false, error: 'No customer has a dated order, so nothing can be predicted. Check the order date column.' };
  }

  let predictionsUpserted = 0;
  let lastError = null;
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    let { error } = await db().from(predictionsTable).upsert(chunk, { onConflict: 'customer_id' });
    for (let attempt = 0; error && isUnknownColumn(error) && attempt < 3; attempt++) {
      await sleep(1500);
      ({ error } = await db().from(predictionsTable).upsert(chunk, { onConflict: 'customer_id' }));
    }
    if (error) lastError = error.message;
    else predictionsUpserted += chunk.length;
  }

  if (lastError) {
    return {
      success: false,
      error: `Saved ${predictionsUpserted} of ${rows.length} predictions to ${predictionsTable}: ${lastError}`
    };
  }

  return {
    success: true,
    orgId: resolvedOrgId,
    orgSlug,
    predictionsTable,
    predictionsUpserted,
    skippedNoHistory,
    dataEndsOn: dataEnd,
    // Customers with no dated purchase (for example only on the contact list) cannot be predicted
    customersWithoutPurchases: customerId ? 0 : Math.max(0, customers.length - rows.length)
  };
}

export async function runCrrSyncAndPredict(params) {
  const ingestRes = await runCrrIngest(params);
  if (!ingestRes.success) return ingestRes;

  const predictRes = await runCrrPredict({
    orgId: ingestRes.orgId,
    orgSlug: params.orgSlug,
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
