/** P4 Inventory, Traceability & Stock Intelligence — API handlers. */
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import { parseWorkbook } from '../shared/sheetParse.mjs';
import { supabaseConfig } from './supabaseServer.mjs';
import { normalizeDate, toNumber } from './ingestUtils.mjs';
import { allocateDispatch, dispatchFromRows, expandSerials, keyText, linesFromAuditDocs, openingFromRows, receiptLineProblems, skuFromName } from './p4Stock.mjs';
import { convertQty, currencyCode, INDUSTRIES, KEY_TYPES, normalizeUnit, UNIT_CHOICES } from './p4Industry.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9_]{2,32}$/;
const BUCKET = 'p4-certificates';
const SETUP_HINT = 'The database needs the latest P4 script. Run supabase_p4_inventory_setup.sql in the Supabase SQL Editor.';
const MAX_FILE_BYTES = 3 * 1024 * 1024;

let overrideClient = null;
let defaultClient = null;
export function setP4SupabaseClient(client) {
  overrideClient = client;
}
function db() {
  if (overrideClient) return overrideClient;
  if (!defaultClient) {
    const { url, key } = supabaseConfig();
    defaultClient = createClient(url, key);
  }
  return defaultClient;
}

class UserError extends Error {}
const need = (condition, message) => {
  if (!condition) throw new UserError(message);
};

/** Database messages -> something a person can act on. */
function dbError(error) {
  const message = error?.message || 'Database error';
  if (/p4_[a-z_]+.*(does not exist|schema cache)|could not find .*p4_/i.test(message)) return new UserError(SETUP_HINT);
  if (error?.code === '23505' || /duplicate key/i.test(message)) {
    return new UserError('This has already been entered. Check the Approvals inbox.');
  }
  return new UserError(message);
}
const unwrap = ({ data, error }) => {
  if (error) throw dbError(error);
  return data;
};

/** Every handler: find the organisation and check it may use P4. */
function handler(fn, { gated = true } = {}) {
  return async (params = {}) => {
    try {
      need(UUID_RE.test(String(params.orgId || '')), 'Choose an organization.');
      const org = unwrap(await db().from('crr_organizations').select('id, organization_name, currency, settings').eq('id', params.orgId).limit(1))?.[0];
      need(org, 'Organization not found.');
      const slug = String(org.settings?.org_slug || '');
      need(SLUG_RE.test(slug), 'This organization has no valid slug.');
      const profiles = unwrap(await db().from('audit_profiles').select('plan_tier').eq('organisation_id', org.id)) || [];
      const plan = profiles[0]?.plan_tier || 'none';
      const p3Ready = Boolean(org.settings?.tables?.audit_runs);
      const ctx = { org, orgId: org.id, slug, plan, p3Ready, currency: currencyCode(org.currency), actor: String(params.actor || '').trim().slice(0, 80) || 'user' };
      if (gated) {
        need(p3Ready, 'P4 needs P3 (Audit Checker) set up for this organization first.');
        need(plan === 'enterprise', 'P4 is part of the Enterprise plan. Change the plan in P3 to use it.');
      }
      return { success: true, ...(await fn(ctx, params)) };
    } catch (err) {
      if (err instanceof UserError) return { success: false, error: err.message };
      console.error('P4 error:', err);
      return { success: false, error: err?.message || 'Something went wrong.' };
    }
  };
}

export async function runP4Tenants() {
  try {
    const orgs = unwrap(await db().from('crr_organizations').select('id, organization_name, currency, settings').order('created_at', { ascending: false }));
    return {
      success: true,
      organizations: (orgs || []).map((o) => ({ id: o.id, name: o.organization_name, slug: o.settings?.org_slug || '', currency: currencyCode(o.currency) }))
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

const list = (value, max) => [...new Set((Array.isArray(value) ? value : []).map((v) => String(v || '').trim().slice(0, 40)).filter(Boolean))].slice(0, max);

async function loadSettings(orgId) {
  const row = unwrap(await db().from('p4_settings').select('*').eq('organisation_id', orgId).limit(1))?.[0];
  const base = INDUSTRIES[row?.industry] || INDUSTRIES.general;
  return {
    configured: Boolean(row),
    industry: row?.industry || 'general',
    carrying_rate_pct: Number(row?.carrying_rate_pct ?? 14),
    qty_basis: row?.qty_basis || 'measured',
    default_key_type: row?.default_key_type || base.default_key_type,
    default_unit: row?.default_unit || base.default_unit,
    expiry_mode: row?.expiry_mode || base.expiry_mode,
    expiry_alert_days: Number(row?.expiry_alert_days ?? 30),
    splitting: row?.splitting ?? base.splitting,
    cert_types: row?.cert_types || base.cert_types,
    custom_fields: row?.custom_fields || base.custom_fields,
    absorb_waste_cost: row?.absorb_waste_cost ?? true,
    ageing_days: row?.ageing_days || [30, 60, 90, 180],
    opening_closed_at: row?.opening_closed_at || null
  };
}
const vendorKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
const keyTypeFor = (rules, settings, vendor) => rules.find((r) => r.vendor_key === vendorKey(vendor))?.key_type || settings.default_key_type;

/** An item is always stocked in one unit: convert each line into it. */
async function toStockUnits(ctx, lines, settings) {
  const codes = [...new Set(lines.map((l) => String(l.sku_code).trim().toUpperCase()))];
  // Asked for in groups: thousands of codes would not fit in one request
  const items = [];
  for (let i = 0; i < codes.length; i += 150) {
    items.push(...(unwrap(await db().from('p4_items').select('sku_code, unit').eq('organisation_id', ctx.orgId).in('sku_code', codes.slice(i, i + 150))) || []));
  }
  const stockUnit = new Map(items.map((i) => [i.sku_code, i.unit]));
  return lines.map((line, i) => {
    const sku = String(line.sku_code).trim().toUpperCase();
    const written = normalizeUnit(line.unit) || settings.default_unit;
    if (!stockUnit.has(sku)) stockUnit.set(sku, written);
    const unit = stockUnit.get(sku);
    const converted = { ...line, sku_code: sku, unit, expiry_date: normalizeDate(line.expiry_date) || '' };
    for (const field of ['invoice_qty', 'theoretical_qty', 'measured_qty']) {
      const value = toNumber(line[field]);
      converted[field] = value === null ? null : convertQty(value, written, unit);
      need(value === null || converted[field] !== null, `Line ${i + 1}: ${sku} is stocked in ${unit}. ${written} cannot be converted to it.`);
    }
    return converted;
  });
}

const loadVendorRules = async (orgId) => unwrap(await db().from('p4_vendor_rules').select('vendor_name, vendor_key, key_type').eq('organisation_id', orgId).order('vendor_name')) || [];

export const runP4Overview = handler(
  async (ctx) => {
    const base = { plan: ctx.plan, p3Ready: ctx.p3Ready, eligible: ctx.p3Ready && ctx.plan === 'enterprise', currency: ctx.currency };
    if (!base.eligible) return { ...base, setupNeeded: false };
    // This column is missing until the latest database script has been run
    const probe = await db().from('p4_settings').select('opening_closed_at').limit(1);
    if (probe.error) return { ...base, setupNeeded: true, setupMessage: SETUP_HINT };
    const summary = unwrap(await db().rpc('p4_summary', { p_org: ctx.orgId }));
    return {
      ...base,
      setupNeeded: false,
      summary,
      settings: await loadSettings(ctx.orgId),
      vendorRules: await loadVendorRules(ctx.orgId),
      aiReady: Boolean(process.env.ANTHROPIC_API_KEY),
      industries: INDUSTRIES,
      keyTypes: KEY_TYPES,
      units: UNIT_CHOICES
    };
  },
  { gated: false }
);

const safeSearch = (v) => String(v || '').replace(/[^\p{L}\p{N}\s/_.-]/gu, '').trim().slice(0, 60);

export const runP4Lots = handler(async (ctx, p) => {
  const pageSize = Math.min(Math.max(Number(p.pageSize) || 50, 1), 200);
  const page = Math.max(Number(p.page) || 1, 1);
  let q = db().from('p4_lot_view').select('*', { count: 'exact' }).eq('organisation_id', ctx.orgId);
  if (p.status) q = q.eq('status', p.status);
  // Held lots stay out of sight unless asked for
  else if (!p.includeHeld) q = q.neq('status', 'hold');
  if (p.inStockOnly !== false) q = q.gt('balance_qty', 0);
  if (p.expiry === 'expired') q = q.eq('expired', true);
  if (p.expiry === 'soon') q = q.eq('expired', false).lte('expires_in_days', (await loadSettings(ctx.orgId)).expiry_alert_days);
  const s = safeSearch(p.search);
  if (s) q = q.or(['lot_no', 'tracking_no', 'sub_no', 'sku_code', 'item_name', 'vendor_name'].map((c) => `${c}.ilike.%${s}%`).join(','));
  const sort = { oldest: ['received_date', true], value: ['stock_value', false], expiry: ['expiry_date', true] }[p.sort] || ['lot_no', false];
  const { data, error, count } = await q.order(sort[0], { ascending: sort[1] }).range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw dbError(error);
  return { lots: data || [], total: count || 0, page, pageSize };
});

async function findLot(ctx, lotId) {
  need(UUID_RE.test(String(lotId || '')), 'Choose a lot.');
  const lot = unwrap(await db().from('p4_lot_view').select('*').eq('organisation_id', ctx.orgId).eq('id', lotId).limit(1))?.[0];
  need(lot, 'Lot not found.');
  return lot;
}

export const runP4LotDetail = handler(async (ctx, p) => {
  const lot = await findLot(ctx, p.lotId);
  const [ledger, children, certs, events, parent] = await Promise.all([
    db().from('p4_ledger').select('*').eq('lot_id', lot.id).order('id'),
    db().from('p4_lot_view').select('id, lot_no, balance_qty, unit, attributes, status').eq('parent_lot_id', lot.id).order('lot_no'),
    db().from('p4_certificates').select('*').eq('lot_id', lot.id).order('created_at'),
    db().from('p4_events').select('*').eq('lot_id', lot.id).order('id'),
    lot.parent_lot_id ? db().from('p4_lot_view').select('id, lot_no').eq('id', lot.parent_lot_id).limit(1) : Promise.resolve({ data: [] })
  ]);
  const certificates = [];
  for (const c of unwrap(certs) || []) {
    const signed = await db().storage.from(BUCKET).createSignedUrl(c.storage_path, 3600);
    certificates.push({ ...c, url: signed.data?.signedUrl || null });
  }
  return { lot, ledger: unwrap(ledger), children: unwrap(children), certificates, events: unwrap(events), parent: unwrap(parent)?.[0] || null };
});

export const runP4LotStatus = handler(async (ctx, p) => {
  const lot = await findLot(ctx, p.lotId);
  const status = String(p.status || '');
  need(['available', 'hold', 'reserved'].includes(status), 'Choose available, hold or reserved.');
  const note = String(p.note || '').trim().slice(0, 300);
  need(status === 'available' || note, 'Give a reason for holding or reserving this lot.');
  need(Number(lot.balance_qty) > 0, 'This lot has no stock left.');
  unwrap(await db().from('p4_lots').update({ status, status_note: note }).eq('id', lot.id).eq('organisation_id', ctx.orgId));
  unwrap(await db().from('p4_events').insert({ organisation_id: ctx.orgId, lot_id: lot.id, action: `status:${status}`, detail: note, actor: ctx.actor }));
  return {};
});

function decodeFile(p) {
  need(p.fileBase64 && p.fileName, 'Choose a file.');
  const bytes = Buffer.from(p.fileBase64, 'base64');
  need(bytes.length > 0, 'The file is empty.');
  need(bytes.length <= MAX_FILE_BYTES, 'The file is larger than 3 MB. Compress it or upload a smaller scan.');
  const ext = String(p.fileName).split('.').pop().toLowerCase();
  const mime = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[ext];
  return { bytes, ext, mime };
}

export const runP4Certificate = handler(async (ctx, p) => {
  const lot = await findLot(ctx, p.lotId);
  need((await loadSettings(ctx.orgId)).cert_types.includes(p.certType), 'Choose the certificate type.');
  const { bytes, mime } = decodeFile(p);
  need(mime, 'Certificates must be PDF or image files.');
  const name = String(p.fileName).replace(/[^\w.-]+/g, '_').slice(-80);
  const path = `${ctx.orgId}/${lot.id}/${Date.now()}_${name}`;
  const up = await db().storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (up.error) throw new UserError(`Could not store the file: ${up.error.message}`);
  unwrap(await db().from('p4_certificates').insert({ organisation_id: ctx.orgId, lot_id: lot.id, cert_type: p.certType, file_name: name, storage_path: path, uploaded_by: ctx.actor }));
  unwrap(await db().from('p4_events').insert({ organisation_id: ctx.orgId, lot_id: lot.id, action: 'certificate', detail: `${p.certType}: ${name}`, actor: ctx.actor }));
  return {};
});

/** Approved P3 purchase audits that have not been received into stock yet. */
export const runP4ReceiptSources = handler(async (ctx) => {
  const runs = unwrap(
    await db()
      .from(`org_${ctx.slug}_audit_runs`)
      .select('id, reference_key, p4_handoff_ready, overall_status, updated_at')
      .eq('organisation_id', ctx.orgId)
      .eq('audit_type', 'purchase')
      .eq('approval_status', 'approved')
      .order('updated_at', { ascending: false })
      .limit(500)
  ) || [];
  const used = new Set(
    (unwrap(await db().from('p4_entries').select('source_ref').eq('organisation_id', ctx.orgId).eq('entry_type', 'receipt').in('status', ['pending', 'approved'])) || []).map((e) => e.source_ref)
  );
  const rules = await loadVendorRules(ctx.orgId);
  const settings = await loadSettings(ctx.orgId);
  const candidates = runs.filter((r) => !used.has(r.id) && r.overall_status !== 'critical').slice(0, 200);
  const docs = candidates.length
    ? unwrap(await db().from(`org_${ctx.slug}_audit_documents`).select('*').in('audit_run_id', candidates.map((r) => r.id))) || []
    : [];
  const sources = candidates.map((run) => {
    const mine = docs.filter((d) => d.audit_run_id === run.id);
    const replaced = new Set(mine.map((d) => d.supersedes_document_id).filter(Boolean));
    const draft = linesFromAuditDocs(mine.filter((d) => !replaced.has(d.id)), { defaultUnit: settings.default_unit, fields: settings.custom_fields });
    const keyType = keyTypeFor(rules, settings, draft.vendorName);
    return { runId: run.id, reference: run.reference_key, keyType, ready: run.p4_handoff_ready, ...draft };
  });
  // Without a tracking number P3 cannot mark a purchase ready, and only untracked goods may skip that
  return { sources: sources.filter((s) => s.ready || s.keyType === 'none').slice(0, 50) };
});

export const runP4ReceiptCreate = handler(async (ctx, p) => {
  need(UUID_RE.test(String(p.runId || '')), 'Choose an approved purchase.');
  const run = unwrap(await db().from(`org_${ctx.slug}_audit_runs`).select('id, reference_key, audit_type, approval_status, overall_status, p4_handoff_ready').eq('id', p.runId).eq('organisation_id', ctx.orgId).limit(1))?.[0];
  const vendor = String(p.vendorName || '').trim();
  const rules = await loadVendorRules(ctx.orgId);
  const settings = await loadSettings(ctx.orgId);
  const keyType = keyTypeFor(rules, settings, vendor);
  need(
    run && run.audit_type === 'purchase' && run.approval_status === 'approved' && run.overall_status !== 'critical' && (run.p4_handoff_ready || keyType === 'none'),
    'Blocked: lots can only be created from an approved purchase audit (with a tracking number where one is used).'
  );

  let lines = Array.isArray(p.lines) ? p.lines.slice(0, 500) : [];
  need(lines.length, 'Add at least one lot line.');
  if (keyType === 'serial') lines = expandSerials(lines);
  need(lines.length <= 500, 'Receive at most 500 lots at a time.');
  const problems = lines.flatMap((line, i) => receiptLineProblems(line, { keyType, expiryMode: settings.expiry_mode }).map((m) => `Line ${i + 1}: ${m}.`));
  need(!problems.length, `Cannot submit yet. ${problems.slice(0, 5).join(' ')}`);

  lines = await toStockUnits(ctx, lines, settings);
  unwrap(await db().from('p4_entries').insert({
    organisation_id: ctx.orgId,
    entry_type: 'receipt',
    title: `Receipt ${run.reference_key}${vendor ? ` from ${vendor}` : ''} (${lines.length} lot${lines.length === 1 ? '' : 's'})`,
    source_type: 'p3_run',
    source_ref: run.id,
    source_document: { audit_reference: run.reference_key },
    payload: { vendor_name: vendor, key_type: keyType, received_date: normalizeDate(p.receivedDate) || new Date().toISOString().slice(0, 10), lines },
    created_by: ctx.actor
  }));
  return {};
});

// ---------------------------------------------------------------- opening stock

const MAX_OPENING_LINES = 2000;

/** Checks every line and turns serial lists into one unit each. Returns the lines and what is wrong with them. */
function checkOpening(rawLines, settings, rules) {
  const problems = [];
  const lines = [];
  const today = new Date().toISOString().slice(0, 10);
  rawLines.forEach((line, i) => {
    const row = `Row ${i + 2}`; // row 1 of the file is the headings
    const keyType = keyTypeFor(rules, settings, line.vendor_name);
    let units = [line];
    if (keyType === 'serial') {
      units = expandSerials([line]);
      const quantity = toNumber(line.measured_qty);
      if (quantity !== null && quantity !== units.length) problems.push(`${row}: ${quantity} units but ${units.length} serial number(s).`);
    }
    for (const unit of units) {
      const found = receiptLineProblems(unit, { keyType, expiryMode: settings.expiry_mode });
      const received = String(unit.received_date || '').trim();
      if (received && !normalizeDate(received)) found.push('the received date is not a date (use DD/MM/YYYY)');
      else if (received && normalizeDate(received) > today) found.push('the received date is in the future');
      problems.push(...found.map((m) => `${row}: ${m}.`));
      lines.push({ ...unit, received_date: normalizeDate(received) || today });
    }
  });
  return { lines, problems };
}

async function openingSettings(ctx) {
  const settings = await loadSettings(ctx.orgId);
  need(!settings.opening_closed_at, 'Opening stock is closed. New stock comes in through approved purchases.');
  return settings;
}

/** Reads a stock list and reports problems. Nothing is saved. */
export const runP4OpeningRead = handler(async (ctx, p) => {
  const settings = await openingSettings(ctx);
  const { bytes, ext } = decodeFile(p);
  need(['csv', 'xlsx', 'xls'].includes(ext), 'Upload an Excel or CSV file.');
  const isCsv = ext === 'csv';
  const tab = parseWorkbook(XLSX, isCsv ? bytes.toString('utf8') : new Uint8Array(bytes), { isText: isCsv })[0];
  need(tab, 'No rows found in that file.');
  const raw = openingFromRows(tab.headers, tab.rows, { defaultUnit: settings.default_unit, fields: settings.custom_fields });
  need(raw.length, 'No stock rows found. The file needs at least an item and a quantity column.');
  need(raw.length <= MAX_OPENING_LINES, `The file has ${raw.length} rows. Upload at most ${MAX_OPENING_LINES} at a time.`);
  const { lines, problems } = checkOpening(raw, settings, await loadVendorRules(ctx.orgId));
  return {
    rows: raw,
    lotCount: lines.length,
    problems: problems.slice(0, 50),
    problemCount: problems.length,
    noCost: lines.filter((l) => !(toNumber(l.purchase_value) > 0)).length
  };
});

export const runP4OpeningCreate = handler(async (ctx, p) => {
  const settings = await openingSettings(ctx);
  const rows = Array.isArray(p.rows) ? p.rows : [];
  need(rows.length, 'Upload a stock list first.');
  need(rows.length <= MAX_OPENING_LINES, `Upload at most ${MAX_OPENING_LINES} rows at a time.`);
  const checked = checkOpening(rows, settings, await loadVendorRules(ctx.orgId));
  need(!checked.problems.length, `Cannot submit yet. ${checked.problems.slice(0, 5).join(' ')}`);
  need(checked.lines.length <= MAX_OPENING_LINES, `This makes ${checked.lines.length} lots. Upload at most ${MAX_OPENING_LINES} at a time.`);
  const lines = await toStockUnits(ctx, checked.lines, settings);
  const fileName = String(p.fileName || '').slice(0, 120);
  unwrap(await db().from('p4_entries').insert({
    organisation_id: ctx.orgId,
    entry_type: 'opening',
    title: `Opening stock: ${lines.length} lot${lines.length === 1 ? '' : 's'}${fileName ? ` from ${fileName}` : ''}`,
    source_type: 'opening',
    // Fingerprint of the contents, so the same list cannot be loaded twice
    source_ref: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    source_document: { file_name: fileName },
    payload: { lines },
    created_by: ctx.actor
  }));
  return { lots: lines.length };
});

export const runP4OpeningClose = handler(async (ctx) => {
  need(ctx.actor !== 'user', 'Enter your name so this can be recorded.');
  await openingSettings(ctx);
  const waiting = unwrap(await db().from('p4_entries').select('id').eq('organisation_id', ctx.orgId).eq('entry_type', 'opening').eq('status', 'pending').limit(1)) || [];
  need(!waiting.length, 'Approve or reject the waiting opening stock first.');
  unwrap(await db().from('p4_settings').upsert({ organisation_id: ctx.orgId, opening_closed_at: new Date().toISOString() }, { onConflict: 'organisation_id' }));
  unwrap(await db().from('p4_events').insert({ organisation_id: ctx.orgId, action: 'opening_closed', detail: 'Opening stock closed', actor: ctx.actor }));
  return {};
});

// ---------------------------------------------------------------- dispatch

async function readWithAi(bytes, mime) {
  const key = String(process.env.ANTHROPIC_API_KEY || '').trim();
  need(key, 'Reading scans needs the AI key (ANTHROPIC_API_KEY). Upload Excel or CSV, or type the lines in.');
  const source = { type: 'base64', media_type: mime, data: bytes.toString('base64') };
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_OCR_MODEL || 'claude-sonnet-5-5',
      max_tokens: 8000,
      system: 'You read outward slips, delivery notes and sales invoices from any industry. Return ONLY JSON. Use null for anything not written on the document; never guess a batch, serial, heat or plate number.',
      messages: [{
        role: 'user',
        content: [
          { type: mime === 'application/pdf' ? 'document' : 'image', source },
          { type: 'text', text: 'Return {"invoice_no":"","invoice_date":"YYYY-MM-DD","customer":"","lines":[{"sku_code":null,"description":"","tracking_no":null,"sub_no":null,"qty":0,"unit":"","pieces":null}]}. tracking_no is the batch, lot, serial or heat number; sub_no is a plate number if there is one; unit is as written (pcs, kg, m, l, box...). Use one line per serial number.' }
        ]
      }]
    })
  });
  need(res.ok, `The AI reader did not respond (${res.status}). Try again, or type the lines in.`);
  const reply = (await res.json())?.content?.find((b) => b.type === 'text')?.text || '';
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new UserError('The AI could not read this document. Try a clearer scan, or type the lines in.');
  }
  return {
    invoice_no: String(parsed.invoice_no || ''),
    invoice_date: normalizeDate(parsed.invoice_date),
    customer: String(parsed.customer || ''),
    lines: (parsed.lines || []).map((l) => ({
      sku_code: String(l.sku_code || ''),
      description: String(l.description || ''),
      tracking_no: keyText(l.tracking_no),
      sub_no: keyText(l.sub_no),
      qty: toNumber(l.qty),
      unit: normalizeUnit(l.unit),
      pieces: toNumber(l.pieces)
    }))
  };
}

/** Reads an uploaded outward slip or invoice into editable lines. Nothing is saved or deducted. */
export const runP4DispatchRead = handler(async (ctx, p) => {
  const { bytes, ext, mime } = decodeFile(p);
  if (['csv', 'xlsx', 'xls'].includes(ext)) {
    const isCsv = ext === 'csv';
    const tab = parseWorkbook(XLSX, isCsv ? bytes.toString('utf8') : new Uint8Array(bytes), { isText: isCsv })[0];
    need(tab, 'No rows found in that file.');
    return { document: dispatchFromRows(tab.headers, tab.rows), sourceType: 'manual_upload' };
  }
  need(mime, 'Upload a PDF, image, Excel or CSV file.');
  // One AI-read document counts against the shared P3/P4 page allowance
  const credit = await db().rpc('consume_audit_page_credits', { p_org_id: ctx.orgId, p_pages: 1, p_plan_tier: ctx.plan, p_product_code: 'P4', p_run_id: null, p_doc_id: null });
  need(!(credit.data && credit.data.allowed === false), 'The monthly document-page allowance is used up. Top up in P3, or type the lines in.');
  return { document: await readWithAi(bytes, mime), sourceType: 'outward_slip' };
});

const LOT_FIELDS = 'id, lot_no, sku_code, item_name, key_type, tracking_no, sub_no, unit, balance_qty, status, received_date, expiry_date';

async function openLots(ctx, lines) {
  const found = new Map();
  const base = () => db().from('p4_lot_view').select(LOT_FIELDS).eq('organisation_id', ctx.orgId).gt('balance_qty', 0);
  const add = async (query) => (unwrap(await query.limit(2000)) || []).forEach((r) => found.set(r.id, r));
  const unique = (values) => [...new Set(values.filter(Boolean))];

  const ids = unique(lines.map((l) => (UUID_RE.test(String(l.lot_id || '')) ? l.lot_id : '')));
  const numbers = unique(lines.flatMap((l) => [keyText(l.tracking_no), keyText(l.sub_no)]));
  if (ids.length) await add(base().in('id', ids));
  if (numbers.length) {
    await add(base().in('tracking_no', numbers));
    await add(base().in('sub_no', numbers));
  }
  // Goods stocked without tracking numbers are matched by item code or name
  const loose = lines.filter((l) => !l.lot_id && !keyText(l.tracking_no) && !keyText(l.sub_no));
  const codes = unique(loose.flatMap((l) => [keyText(l.sku_code), skuFromName(l.description)]));
  if (codes.length) await add(base().eq('key_type', 'none').in('sku_code', codes));
  for (const name of unique(loose.filter((l) => !l.sku_code).map((l) => safeSearch(l.description)))) {
    await add(base().eq('key_type', 'none').ilike('item_name', name));
  }
  return [...found.values()];
}

async function createDispatch(ctx, p, sourceType) {
  const invoiceNo = String(p.invoiceNo || '').trim();
  need(invoiceNo, 'Enter the invoice or slip number.');
  const lines = Array.isArray(p.lines) ? p.lines.slice(0, 500) : [];
  need(lines.length, 'Add at least one line.');
  const { stockLines, supplyLines, problems } = allocateDispatch(lines, await openLots(ctx, lines));
  need(!problems.length, problems.slice(0, 5).join(' '));

  const needsOverride = stockLines.filter((l) => l.lot_status !== 'available');
  const override = String(p.overrideReason || '').trim();
  need(!needsOverride.length || override, `${[...new Set(needsOverride.map((l) => l.lot_no))].join(', ')} is held, reserved or expired. Give an override reason to include it.`);

  const flags = [];
  if (supplyLines.length) flags.push(stockLines.length ? 'part_supply' : 'supply');
  if (needsOverride.length) flags.push('override');
  unwrap(await db().from('p4_entries').insert({
    organisation_id: ctx.orgId,
    entry_type: 'dispatch',
    title: `Dispatch ${invoiceNo}${p.customer ? ` to ${String(p.customer).slice(0, 80)}` : ''}`,
    source_type: sourceType,
    source_ref: invoiceNo,
    source_document: { invoice_no: invoiceNo, invoice_date: normalizeDate(p.invoiceDate), customer: String(p.customer || ''), file_name: String(p.fileName || '') },
    payload: { lines: stockLines, supply_lines: supplyLines },
    flags,
    override_reason: needsOverride.length ? override : '',
    created_by: ctx.actor
  }));
  return { stockLines: stockLines.length, supplyLines: supplyLines.length };
}

export const runP4DispatchCreate = handler((ctx, p) =>
  createDispatch(ctx, p, ['outward_slip', 'manual_upload'].includes(p.sourceType) ? p.sourceType : 'manual_upload')
);

/** Intake for a Tally connector. Off unless P4_CONNECTOR_KEY is set; entries still need approval. */
export const runP4Tally = handler(async (ctx, p) => {
  const expected = String(process.env.P4_CONNECTOR_KEY || '');
  need(expected && p.connectorKey === expected, 'The Tally connector is not enabled or the key is wrong.');
  const invoices = Array.isArray(p.invoices) ? p.invoices.slice(0, 100) : [];
  need(invoices.length, 'No invoices received.');
  const results = [];
  for (const inv of invoices) {
    try {
      const made = await createDispatch({ ...ctx, actor: 'tally-connector' }, inv, 'tally');
      results.push({ invoiceNo: inv.invoiceNo, queued: true, ...made });
    } catch (err) {
      results.push({ invoiceNo: inv.invoiceNo, queued: false, error: err.message });
    }
  }
  return { results };
});

// ---------------------------------------------------------------- offcuts, approvals, settings

export const runP4SplitCreate = handler(async (ctx, p) => {
  need((await loadSettings(ctx.orgId)).splitting, 'Splitting lots is turned off in Settings.');
  const lot = await findLot(ctx, p.lotId);
  need(lot.key_type !== 'serial', 'A serial-numbered unit cannot be split.');
  const parts = (Array.isArray(p.parts) ? p.parts : [])
    .map((o) => ({ qty: toNumber(o.qty), pieces: toNumber(o.pieces), note: String(o.note || '').slice(0, 80) }))
    .filter((o) => o.qty > 0);
  const consumed = toNumber(p.consumedQty);
  const waste = toNumber(p.wasteQty) || 0;
  need(consumed > 0, 'Enter the quantity being split.');
  need(waste >= 0, 'Waste cannot be negative.');
  const used = parts.reduce((s, o) => s + o.qty, 0);
  need(Math.abs(consumed - used - waste) <= consumed * 0.001 + 0.001, `New lots (${used}) plus waste (${waste}) must equal the quantity split (${consumed}).`);
  need(used + waste <= Number(lot.balance_qty) + 0.001, `Only ${lot.balance_qty} ${lot.unit} is available in ${lot.lot_no}.`);
  const override = String(p.overrideReason || '').trim();
  need(lot.status === 'available' || override, `${lot.lot_no} is not available. Give an override reason.`);
  unwrap(await db().from('p4_entries').insert({
    organisation_id: ctx.orgId,
    entry_type: 'split',
    title: `Split ${consumed} ${lot.unit} from ${lot.lot_no}: ${parts.length} new lot${parts.length === 1 ? '' : 's'}, ${waste} ${lot.unit} waste`,
    source_type: 'split',
    source_ref: lot.lot_no,
    payload: { parent_lot_id: lot.id, unit: lot.unit, consumed_qty: consumed, waste_qty: waste, parts },
    flags: override ? ['override'] : [],
    override_reason: override,
    created_by: ctx.actor
  }));
  return {};
});

export const runP4Inbox = handler(async (ctx, p) => {
  let q = db().from('p4_entries').select('*').eq('organisation_id', ctx.orgId);
  q = p.history ? q.neq('status', 'pending') : q.eq('status', 'pending');
  return { entries: unwrap(await q.order('created_at', { ascending: false }).limit(200)) || [] };
});

export const runP4Decide = handler(async (ctx, p) => {
  need(UUID_RE.test(String(p.entryId || '')), 'Choose an entry.');
  need(ctx.actor !== 'user', 'Enter your name so the approval can be recorded.');
  const approve = p.decision === 'approve';
  need(approve || p.decision === 'reject', 'Choose approve or reject.');
  unwrap(await db().rpc('p4_decide_entry', { p_org: ctx.orgId, p_entry: p.entryId, p_approve: approve, p_actor: ctx.actor, p_note: String(p.note || '').slice(0, 300) }));
  return {};
});

export const runP4Reverse = handler(async (ctx, p) => {
  need(UUID_RE.test(String(p.entryId || '')), 'Choose a dispatch.');
  const reason = String(p.reason || '').trim();
  need(reason, 'Give a reason for reversing this dispatch.');
  const entry = unwrap(await db().from('p4_entries').select('*').eq('organisation_id', ctx.orgId).eq('id', p.entryId).limit(1))?.[0];
  need(entry && entry.entry_type === 'dispatch' && entry.status === 'approved', 'Only an approved dispatch can be reversed.');
  unwrap(await db().from('p4_entries').insert({
    organisation_id: ctx.orgId,
    entry_type: 'reversal',
    title: `Reverse ${entry.title}: ${reason.slice(0, 120)}`,
    source_type: 'reversal',
    source_ref: entry.source_ref,
    reverses_entry_id: entry.id,
    created_by: ctx.actor
  }));
  return {};
});

export const runP4SettingsSave = handler(async (ctx, p) => {
  const s = p.settings || {};
  const rate = toNumber(s.carrying_rate_pct);
  need(rate !== null && rate >= 0 && rate <= 100, 'Carrying rate must be between 0 and 100.');
  const days = (s.ageing_days || []).map(Number).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  need(days.length >= 1 && days.length <= 8, 'Enter between 1 and 8 ageing limits, for example 30, 60, 90.');
  need(INDUSTRIES[s.industry], 'Choose your type of business.');
  need(['measured', 'invoice', 'theoretical'].includes(s.qty_basis), 'Choose which quantity counts as stock.');
  need(KEY_TYPES[s.default_key_type], 'Choose how goods are tracked.');
  need(['off', 'optional', 'required'].includes(s.expiry_mode), 'Choose whether expiry dates are used.');
  const unit = normalizeUnit(s.default_unit);
  need(unit, 'Enter the usual unit.');
  const alert = toNumber(s.expiry_alert_days);
  need(alert !== null && alert >= 0 && alert <= 3650, 'Expiry warning must be between 0 and 3650 days.');
  unwrap(await db().from('p4_settings').upsert(
    {
      organisation_id: ctx.orgId,
      industry: s.industry,
      carrying_rate_pct: rate,
      ageing_days: [...new Set(days)],
      qty_basis: s.qty_basis,
      default_key_type: s.default_key_type,
      default_unit: unit,
      expiry_mode: s.expiry_mode,
      expiry_alert_days: Math.round(alert),
      splitting: Boolean(s.splitting),
      cert_types: list(s.cert_types, 12),
      custom_fields: list(s.custom_fields, 8),
      absorb_waste_cost: Boolean(s.absorb_waste_cost),
      updated_at: new Date().toISOString()
    },
    { onConflict: 'organisation_id' }
  ));
  const rules = (p.vendorRules || [])
    .map((r) => ({ organisation_id: ctx.orgId, vendor_name: String(r.vendor_name || '').trim(), vendor_key: vendorKey(r.vendor_name), key_type: KEY_TYPES[r.key_type] ? r.key_type : s.default_key_type }))
    .filter((r) => r.vendor_key);
  unwrap(await db().from('p4_vendor_rules').delete().eq('organisation_id', ctx.orgId));
  if (rules.length) unwrap(await db().from('p4_vendor_rules').insert([...new Map(rules.map((r) => [r.vendor_key, r])).values()]));
  return {};
});

export const P4_ROUTES = {
  '/api/p4/tenants': runP4Tenants,
  '/api/p4/overview': runP4Overview,
  '/api/p4/lots': runP4Lots,
  '/api/p4/lot': runP4LotDetail,
  '/api/p4/lot/status': runP4LotStatus,
  '/api/p4/certificate': runP4Certificate,
  '/api/p4/opening/read': runP4OpeningRead,
  '/api/p4/opening/create': runP4OpeningCreate,
  '/api/p4/opening/close': runP4OpeningClose,
  '/api/p4/receipt/sources': runP4ReceiptSources,
  '/api/p4/receipt/create': runP4ReceiptCreate,
  '/api/p4/dispatch/read': runP4DispatchRead,
  '/api/p4/dispatch/create': runP4DispatchCreate,
  '/api/p4/dispatch/tally': runP4Tally,
  '/api/p4/split/create': runP4SplitCreate,
  '/api/p4/inbox': runP4Inbox,
  '/api/p4/decide': runP4Decide,
  '/api/p4/reverse': runP4Reverse,
  '/api/p4/settings': runP4SettingsSave
};
