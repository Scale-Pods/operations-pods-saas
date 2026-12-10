/** Pure helpers for universal data ingestion (no network, unit-testable). */
import { createHash } from 'node:crypto';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');

export const shortHash = (text) => createHash('sha1').update(String(text)).digest('hex').slice(0, 10);

/**
 * "Rs. 1,200" -> 1200, "₹ 1,20,000/-" -> 120000, "(500)" -> -500, "12.5 MT" -> 12.5.
 * Returns null when there is no number.
 */
export function toNumber(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const str = String(val).trim();
  if (!str) return null;
  const match = str.replace(/(\d),(?=\d)/g, '$1').match(/-?\d+(\.\d+)?|-?\.\d+/);
  if (!match) return null;
  let num = parseFloat(match[0]);
  if (/^\(.*\)$/.test(str)) num = -Math.abs(num);
  return Number.isFinite(num) ? num : null;
}

export const parseNumeric = (val) => toNumber(val) ?? 0;

function isoDate(year, month, day) {
  if (year < 100) year += 2000;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const monthFromName = (name) => MONTHS.indexOf(String(name).slice(0, 3).toLowerCase()) + 1;

/** Decide whether a column writes 03/04/2026 as day-first or month-first by looking at all its values. */
export function detectDayFirst(values, fallback = true) {
  let dayFirst = 0;
  let monthFirst = 0;
  for (const v of values) {
    const m = String(v ?? '').trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.]\d{2,4}\b/);
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst++;
    if (Number(m[2]) > 12) monthFirst++;
  }
  if (dayFirst === monthFirst) return fallback;
  return dayFirst > monthFirst;
}

/** Parse the date formats found in real spreadsheets. Returns YYYY-MM-DD or null. */
export function normalizeDate(val, { dayFirst = true } = {}) {
  if (val === null || val === undefined || val === '') return null;
  const str = String(val).trim();

  // Excel serial number
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const serial = Number(str);
    if (serial > 32874 && serial < 73051) {
      return new Date(Math.floor(serial - 25569) * 86400000).toISOString().slice(0, 10);
    }
  }

  let m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);

  m = str.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m) return isoDate(+m[1], +m[2], 1);

  m = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})\b/);
  if (m) {
    let day = +m[1];
    let month = +m[2];
    if (!dayFirst) [day, month] = [month, day];
    if (month > 12 && day <= 12) [day, month] = [month, day];
    return isoDate(+m[3], month, day);
  }

  // 26-Apr-2026, 26 April 26
  m = str.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]+([A-Za-z]{3,9})[\s\-/.,']+(\d{2}|\d{4})\b/);
  if (m && monthFromName(m[2])) return isoDate(+m[3], monthFromName(m[2]), +m[1]);

  // April 26, 2026
  m = str.match(/^([A-Za-z]{3,9})[\s\-.]+(\d{1,2})(?:st|nd|rd|th)?[\s,]+(\d{4})\b/);
  if (m && monthFromName(m[1])) return isoDate(+m[3], monthFromName(m[1]), +m[2]);

  // Apr-26, April 2026, Apr'26
  m = str.match(/^([A-Za-z]{3,9})[\s\-/.']+(\d{2}|\d{4})$/);
  if (m && monthFromName(m[1])) return isoDate(+m[2], monthFromName(m[1]), 1);

  return null;
}

/**
 * Pick a Postgres type for a column. Deliberately conservative: anything that could lose
 * information as a number or date (codes with leading zeros, phones, mixed text) stays TEXT.
 */
export function inferColumnType(header, values, { dayFirst = true } = {}) {
  const filled = values.map((v) => String(v ?? '').trim()).filter((v) => v !== '' && v !== '-');
  if (filled.length === 0) return 'TEXT';
  if (/phone|mobile|contact|whatsapp|pin|zip|gst|hsn|code|\bid\b|\bno\b|number|invoice|account/i.test(header)) {
    return 'TEXT';
  }
  const plainNumber = (v) => {
    const s = v.replace(/(\d),(?=\d)/g, '$1');
    return /^-?\d+(\.\d+)?$/.test(s) && !/^-?0\d/.test(s) && s.replace(/\D/g, '').length <= 15;
  };
  if (filled.every(plainNumber)) return 'NUMERIC';
  if (filled.every((v) => /\d/.test(v) && !/^\d+(\.\d+)?$/.test(v) && normalizeDate(v, { dayFirst }))) {
    return 'DATE';
  }
  return 'TEXT';
}

/** Spreadsheet header -> safe Postgres column name. The col_ prefix can never clash with system columns. */
export function toColumnName(header, taken = new Set()) {
  let base = String(header)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/%/g, ' pct ')
    .replace(/#/g, ' no ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
  // Non-Latin headers (e.g. Hindi) have no a-z characters; keep them distinct with a hash
  if (!base) base = `h${shortHash(header)}`;
  let name = `col_${base}`;
  for (let n = 2; taken.has(name); n++) name = `col_${base}_${n}`;
  taken.add(name);
  return name;
}

/**
 * Plan one database column per spreadsheet column.
 * `existing` maps column name -> type already in the table; when new data does not fit that
 * type, a parallel _text column is used so nothing is dropped.
 */
export function planColumns(headers, records, existing = {}) {
  const taken = new Set();
  return headers.map((header) => {
    let name = toColumnName(header, taken);
    const values = records.map((r) => r[header]);
    const dayFirst = detectDayFirst(values);
    let type = inferColumnType(header, values, { dayFirst });
    const current = existing[name];
    if (current && current !== 'TEXT' && current !== type) {
      const empty = values.every((v) => String(v ?? '').trim() === '');
      if (empty) type = current;
      else {
        name = `${name}_text`;
        type = 'TEXT';
      }
    } else if (current) {
      type = current;
    }
    return { header, name, type, dayFirst };
  });
}

export function coerceValue(raw, column) {
  const str = String(raw ?? '').trim();
  if (str === '') return null;
  if (column.type === 'NUMERIC') return toNumber(str);
  if (column.type === 'DATE') return normalizeDate(str, { dayFirst: column.dayFirst });
  return str;
}

const PATTERNS = {
  customer_name_col: [/^(party|customer|client|buyer|company|account|firm)([\s_]*name)?$/i, /party|customer|client|buyer|company/i, /^name$/i],
  order_date_col: [/(order|invoice|bill|dispatch|sale|purchase|txn|transaction)[\s_]*date/i, /^date$/i, /date/i],
  order_number_col: [/(order|invoice|bill|po)[\s_]*(no|number|id|#)/i],
  product_name_col: [/product([\s_]*name)?$|item([\s_]*name)?$|description|material|sku[\s_]*name|particular/i, /product|item|sku|grade/i],
  product_code_col: [/(product|item|sku)[\s_]*code|^sku$|hsn/i],
  quantity_col: [/qty|quantity|volume|weight|tonnage|^mt$|^nos$|^pcs$/i],
  quantity_unit_col: [/^(unit|uom)s?$|unit[\s_]*of[\s_]*measure/i],
  unit_price_col: [/unit[\s_]*(price|rate)|^(rate|price)$|price[\s_]*per|rate[\s_]*per/i],
  total_amount_col: [/total[\s_]*(amount|value|price)|net[\s_]*(amount|value)|grand[\s_]*total|^(amount|value|revenue)$/i, /amount|revenue/i],
  contact_person_col: [/contact[\s_]*(person|name)|attention/i],
  phone_col: [/phone|mobile|whatsapp|contact[\s_]*(no|number)/i],
  email_col: [/e-?mail/i],
  salesperson_col: [/sales[\s_]*(person|rep|man|executive)|account[\s_]*manager|^rep$/i]
};

/** Rule-based column mapping. Used to fill gaps in the AI mapping, or alone when AI is unavailable. */
export function heuristicMapping(headers, records) {
  const used = new Set();
  const mapping = {};
  for (const [key, patterns] of Object.entries(PATTERNS)) {
    mapping[key] = null;
    for (const pattern of patterns) {
      const hit = headers.find((h) => !used.has(h) && pattern.test(h));
      if (hit) {
        mapping[key] = hit;
        used.add(hit);
        break;
      }
    }
  }

  const periods = headers
    .filter((h) => /^([A-Za-z]{3,9}[\s\-/']{1,2}\d{2,4}|\d{4}[-/]\d{1,2}([-/]\d{1,2})?)$/.test(h))
    .map((h) => ({ col: h, date: normalizeDate(h) }))
    .filter((p) => p.date);

  const isPivot = periods.length >= 2 && !mapping.order_date_col;
  mapping.dataset_shape = isPivot ? 'monthly_pivot' : 'transactional';
  mapping.pivot_periods = isPivot ? periods : [];
  mapping.pivot_value_type = records.length && /amount|value|revenue|sales/i.test(headers.join(' ')) && !/qty|quantity/i.test(headers.join(' '))
    ? 'amount'
    : 'quantity';

  const hasOrderData = isPivot || (mapping.order_date_col && (mapping.quantity_col || mapping.total_amount_col || mapping.product_name_col));
  const hasContactData = mapping.phone_col || mapping.email_col || mapping.contact_person_col;
  mapping.dataset_role = hasOrderData ? (hasContactData ? 'both' : 'orders') : hasContactData ? 'contacts' : 'other';
  mapping.default_unit = 'units';
  const unitFromHeader = String(mapping.quantity_col || '').match(/\b(MT|KG|kg|pcs|nos|boxes|litres?|L|tons?)\b/i);
  if (unitFromHeader) mapping.default_unit = unitFromHeader[1];
  return mapping;
}

/** Keep AI choices that name real headers; fill everything else from the rules. */
export function mergeMapping(ai, headers, records) {
  const rules = heuristicMapping(headers, records);
  if (!ai || typeof ai !== 'object') return rules;
  const merged = { ...rules, ...ai };
  for (const key of Object.keys(PATTERNS)) {
    merged[key] = headers.includes(ai[key]) ? ai[key] : ai[key] === null ? null : rules[key];
  }
  const periods = (Array.isArray(ai.pivot_periods) ? ai.pivot_periods : []).filter((p) => headers.includes(p?.col));
  merged.pivot_periods = periods.length ? periods : rules.pivot_periods;
  if (!['orders', 'contacts', 'both', 'other'].includes(merged.dataset_role)) merged.dataset_role = rules.dataset_role;
  return merged;
}

/** Normalised key so "ABC Traders", "abc  traders" and "ABC Traders." are one customer. */
export const customerKey = (name) =>
  String(name ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:\s]+$/, '')
    .trim();

const SUMMARY_ROW = /^(grand total|sub ?total|total|particulars|party name|customer name|sr\.? ?no\.?|s\.? ?no\.?|-+)$|^total\b/i;
export const isSummaryName = (name) => SUMMARY_ROW.test(String(name ?? '').trim());

/**
 * crr_sheets_config only accepts fixed words in these columns (database check constraints).
 * `role` is what the sheet contains: orders, contacts or anything else.
 */
export function sheetConfigFields({ sourceKind, url, fileName } = {}, role, synced) {
  const isLink = sourceKind === 'google_sheet' || String(url || '').startsWith('http');
  const isCsv = sourceKind === 'csv' || /\.csv$/i.test(String(fileName || ''));
  return {
    source_type: isLink ? 'google_sheets' : isCsv ? 'csv' : 'excel',
    sheet_purpose: role === 'orders' || role === 'contacts' ? role : 'other',
    mapping_status: synced ? 'confirmed' : 'pending',
    sync_status: synced ? 'success' : 'not_synced'
  };
}
