import type { AuditMasterItem, AuditMasterParty } from '../types';

export type MasterImportKind = 'parties' | 'items';

export interface MasterFieldDef {
  key: string;
  label: string;
  aliases: string[];
  hint?: string;
}

export interface MasterSheetTab {
  name: string;
  matrix: unknown[][];
  headerRowIndex: number;
  headers: string[];
  suggestedMapping: Record<string, string>;
}

export interface MasterSheetPreview {
  fileName: string;
  kind: MasterImportKind;
  sheetNames: string[];
  tabs: Record<string, MasterSheetTab>;
  selectedSheet: string;
}

export interface MasterImportResult<T> {
  rows: T[];
  created: number;
  updated: number;
  skipped: number;
  error?: string;
}

export const PARTY_IMPORT_FIELDS: MasterFieldDef[] = [
  {
    key: 'canonical_name',
    label: 'Party / Vendor Name',
    hint: 'Name or GSTIN required',
    aliases: [
      'canonical_name',
      'party_name',
      'party_legal_name',
      'vendor_name',
      'vendor',
      'supplier_name',
      'supplier',
      'customer_name',
      'customer',
      'buyer_name',
      'company_name',
      'legal_name',
      'account_name',
      'ledger_name',
      'particulars',
      'name'
    ]
  },
  {
    key: 'tax_id',
    label: 'GSTIN / Tax ID',
    hint: 'Name or GSTIN required',
    aliases: ['tax_id', 'gstin', 'gstin_uin', 'gst_no', 'gst_number', 'gst', 'vat_id', 'tax_no', 'registration_no']
  },
  {
    key: 'party_type',
    label: 'Party Type',
    aliases: ['party_type', 'type', 'category', 'role', 'group']
  },
  {
    key: 'contact_email',
    label: 'Contact Email',
    aliases: ['contact_email', 'email', 'email_id', 'email_address', 'e_mail', 'mail', 'ap_email']
  },
  {
    key: 'whatsapp_phone',
    label: 'WhatsApp / Phone',
    aliases: ['whatsapp_phone', 'whatsapp', 'whatsapp_no', 'whatsapp_number', 'phone', 'mobile', 'mobile_no', 'contact_number', 'tel']
  },
  {
    key: 'party_code',
    label: 'Party / Vendor Code',
    aliases: ['party_code', 'vendor_code', 'customer_code', 'supplier_code', 'code']
  },
  {
    key: 'pan',
    label: 'PAN',
    aliases: ['pan', 'pan_no', 'pan_number', 'it_pan']
  },
  {
    key: 'payment_terms',
    label: 'Payment Terms',
    aliases: ['payment_terms', 'terms', 'credit_terms', 'credit_period']
  },
  {
    key: 'aliases',
    label: 'Aliases (; separated)',
    aliases: ['aliases', 'alias', 'short_names', 'alternate_names', 'trade_name']
  },
  {
    key: 'is_approved',
    label: 'Approved (yes/no)',
    aliases: ['is_approved', 'approved', 'status']
  }
];

export const ITEM_IMPORT_FIELDS: MasterFieldDef[] = [
  {
    key: 'item_code',
    label: 'SKU / Item Code',
    hint: 'Code or Name required',
    aliases: ['item_code', 'sku', 'sku_code', 'product_code', 'material_code', 'part_no', 'code']
  },
  {
    key: 'canonical_name',
    label: 'Item Name',
    hint: 'Code or Name required',
    aliases: ['canonical_name', 'item_name', 'product_name', 'material_name', 'stock_item', 'description', 'particulars', 'item', 'name']
  },
  {
    key: 'classification_code',
    label: 'HSN / SAC',
    aliases: ['classification_code', 'hsn', 'hsn_code', 'sac', 'hsn_sac', 'tariff']
  },
  {
    key: 'default_unit',
    label: 'Unit / UOM',
    aliases: ['default_unit', 'unit', 'uom', 'units', 'base_unit']
  },
  {
    key: 'min_rate',
    label: 'Min Rate',
    aliases: ['min_rate', 'min_price', 'minimum_rate', 'rate_min', 'low_rate', 'floor_rate']
  },
  {
    key: 'max_rate',
    label: 'Max Rate',
    aliases: ['max_rate', 'max_price', 'maximum_rate', 'rate_max', 'high_rate', 'ceiling_rate']
  },
  {
    key: 'currency',
    label: 'Currency',
    aliases: ['currency', 'curr']
  },
  {
    key: 'aliases',
    label: 'Aliases (; separated)',
    aliases: ['aliases', 'alias', 'alternate_names']
  }
];

export const getImportFields = (kind: MasterImportKind): MasterFieldDef[] =>
  kind === 'parties' ? PARTY_IMPORT_FIELDS : ITEM_IMPORT_FIELDS;

const normalizeHeader = (h: unknown): string =>
  String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const parseOptionalNumber = (raw: string): number | null => {
  if (!raw) return null;
  const cleaned = raw.replace(/[₹$,\s]/g, '').replace(/INR|USD|EUR/gi, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
};

const parseAliases = (raw: string): string[] =>
  raw
    ? raw
        .split(/[;,|]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

const normalizePartyType = (raw: string): 'vendor' | 'customer' | 'broker' | 'transporter' => {
  const v = raw.trim().toLowerCase();
  if (['customer', 'buyer', 'client', 'sales'].includes(v)) return 'customer';
  if (['broker', 'agent'].includes(v)) return 'broker';
  if (['transporter', 'transport', 'logistics', 'carrier'].includes(v)) return 'transporter';
  return 'vendor';
};

const parseApprovedFlag = (raw: string): boolean => {
  if (!raw) return true;
  const v = raw.trim().toLowerCase();
  if (['false', 'no', 'n', '0', 'unapproved', 'pending', 'hold'].includes(v)) return false;
  return true;
};

export function extractHeadersFromRow(row: unknown[] = []): string[] {
  const seen = new Map<string, number>();
  const lastNonEmpty = row.reduce<number>((last, cell, idx) => (String(cell ?? '').trim() ? idx : last), -1);
  if (lastNonEmpty < 0) return [];
  const headers: string[] = [];
  for (let i = 0; i <= lastNonEmpty; i++) {
    const raw = String(row[i] ?? '').trim();
    const base = raw || `Column ${i + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    headers.push(count > 1 ? `${base} (${count})` : base);
  }
  return headers;
}

export function suggestColumnMapping(headers: string[], kind: MasterImportKind): Record<string, string> {
  const fields = getImportFields(kind);
  const normHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  const mapping: Record<string, string> = {};
  const usedHeaders = new Set<string>();

  for (const field of fields) {
    let matched = '';
    // Exact alias match first
    for (const alias of field.aliases) {
      const hit = normHeaders.find((h) => !usedHeaders.has(h.raw) && h.norm === alias);
      if (hit) {
        matched = hit.raw;
        break;
      }
    }
    // Partial contains match fallback (only for meaningful multi-char aliases)
    if (!matched) {
      for (const alias of field.aliases) {
        if (alias.length < 4) continue;
        const hit = normHeaders.find((h) => !usedHeaders.has(h.raw) && h.norm.includes(alias));
        if (hit) {
          matched = hit.raw;
          break;
        }
      }
    }
    if (matched) usedHeaders.add(matched);
    mapping[field.key] = matched;
  }

  return mapping;
}

export function detectHeaderRowIndex(matrix: unknown[][], kind: MasterImportKind): number {
  const fields = getImportFields(kind);
  const maxScan = Math.min(matrix.length, 15);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i] || [];
    const nonEmptyCells = row.filter((c) => String(c ?? '').trim().length > 0);
    if (nonEmptyCells.length === 0) continue;

    // Prefer rows that look like labels (strings, not purely numeric data rows)
    const numericCount = nonEmptyCells.filter((c) => /^-?\d+(\.\d+)?$/.test(String(c ?? '').trim())).length;
    const headers = extractHeadersFromRow(row);
    const mapping = suggestColumnMapping(headers, kind);
    const mappedCount = Object.values(mapping).filter(Boolean).length;

    // Strong boost for matching known aliases; tie-break by text-heavy column count and earlier row
    const requiredBoost =
      kind === 'parties'
        ? (mapping.canonical_name ? 3 : 0) + (mapping.tax_id ? 3 : 0)
        : (mapping.item_code ? 3 : 0) + (mapping.canonical_name ? 3 : 0);

    const score = mappedCount * 10 + requiredBoost + Math.min(nonEmptyCells.length, 10) - numericCount * 2 - i * 0.1;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

export function getDataRows(matrix: unknown[][], headerRowIndex: number, headers: string[]): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    let hasValue = false;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const val = String(row[c] ?? '').trim();
      if (val) hasValue = true;
      obj[headers[c]] = val;
    }
    if (hasValue) out.push(obj);
  }
  return out;
}

export async function inspectMasterSheet(
  file: File,
  kind: MasterImportKind
): Promise<{ preview?: MasterSheetPreview; error?: string }> {
  try {
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    if (!wb.SheetNames.length) {
      return { error: 'No sheets found in the uploaded file.' };
    }

    const tabs: Record<string, MasterSheetTab> = {};
    let bestSheet = wb.SheetNames[0];
    let bestTabMapped = -1;

    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      const headerRowIndex = detectHeaderRowIndex(matrix, kind);
      const headers = extractHeadersFromRow(matrix[headerRowIndex] || []);
      const suggestedMapping = suggestColumnMapping(headers, kind);
      tabs[name] = { name, matrix, headerRowIndex, headers, suggestedMapping };

      const mappedCount = Object.values(suggestedMapping).filter(Boolean).length;
      const dataCount = getDataRows(matrix, headerRowIndex, headers).length;
      const score = dataCount > 0 ? mappedCount * 10 + Math.min(dataCount, 5) : -1;
      if (score > bestTabMapped) {
        bestTabMapped = score;
        bestSheet = name;
      }
    }

    return {
      preview: {
        fileName: file.name,
        kind,
        sheetNames: wb.SheetNames,
        tabs,
        selectedSheet: bestSheet
      }
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to parse uploaded file.' };
  }
}

export function buildPartiesFromRows(
  dataRows: Array<Record<string, string>>,
  mapping: Record<string, string>,
  existing: AuditMasterParty[] = []
): MasterImportResult<Record<string, unknown>> {
  const byTax = new Map<string, AuditMasterParty>();
  const byName = new Map<string, AuditMasterParty>();
  for (const p of existing) {
    const t = String(p.tax_id || '').trim().toUpperCase();
    if (t) byTax.set(t, p);
    const n = String(p.canonical_name || '').trim().toLowerCase();
    if (n) byName.set(n, p);
  }

  const get = (r: Record<string, string>, field: string) => {
    const header = mapping[field];
    return header ? String(r[header] ?? '').trim() : '';
  };

  const seenInFile = new Set<string>();
  const rows: Array<Record<string, unknown>> = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const r of dataRows) {
    const canonicalName = get(r, 'canonical_name');
    const taxId = get(r, 'tax_id').toUpperCase();
    if (!canonicalName && !taxId) {
      skipped += 1;
      continue;
    }

    const dedupeKey = taxId ? `tax:${taxId}` : `name:${canonicalName.toLowerCase()}`;
    if (seenInFile.has(dedupeKey)) {
      skipped += 1;
      continue;
    }
    seenInFile.add(dedupeKey);

    const email = get(r, 'contact_email');
    const whatsapp = get(r, 'whatsapp_phone');
    const partyTypeRaw = get(r, 'party_type');
    const partyCode = get(r, 'party_code');
    const pan = get(r, 'pan').toUpperCase();
    const paymentTerms = get(r, 'payment_terms');
    const aliasesRaw = get(r, 'aliases');
    const approvedRaw = get(r, 'is_approved');

    const match = (taxId && byTax.get(taxId)) || (canonicalName && byName.get(canonicalName.toLowerCase())) || null;

    if (match?.id) {
      updated += 1;
      rows.push({
        id: match.id,
        party_type: partyTypeRaw ? normalizePartyType(partyTypeRaw) : match.party_type,
        party_code: partyCode || match.party_code || '',
        canonical_name: canonicalName || match.canonical_name,
        aliases: aliasesRaw ? parseAliases(aliasesRaw) : match.aliases || [],
        tax_id: taxId || match.tax_id || '',
        pan: pan || '',
        payment_terms: paymentTerms || match.payment_terms || '',
        is_approved: approvedRaw ? parseApprovedFlag(approvedRaw) : match.is_approved !== false,
        custom_fields: match.custom_fields || {},
        contact_email: email || String(match.custom_fields?.contact_email || ''),
        whatsapp_phone: whatsapp || String(match.custom_fields?.whatsapp_phone || '')
      });
    } else {
      created += 1;
      rows.push({
        party_type: normalizePartyType(partyTypeRaw),
        party_code: partyCode,
        canonical_name: canonicalName || taxId,
        aliases: parseAliases(aliasesRaw),
        tax_id: taxId,
        pan,
        payment_terms: paymentTerms,
        is_approved: parseApprovedFlag(approvedRaw),
        contact_email: email,
        whatsapp_phone: whatsapp
      });
    }
  }

  if (rows.length === 0) {
    return {
      rows: [],
      created: 0,
      updated: 0,
      skipped,
      error: 'No valid party rows found with the selected column mapping.'
    };
  }

  return { rows, created, updated, skipped };
}

export function buildItemsFromRows(
  dataRows: Array<Record<string, string>>,
  mapping: Record<string, string>,
  existing: AuditMasterItem[] = []
): MasterImportResult<Record<string, unknown>> {
  const byCode = new Map<string, AuditMasterItem>();
  const byName = new Map<string, AuditMasterItem>();
  for (const it of existing) {
    const c = String(it.item_code || '').trim().toUpperCase();
    if (c) byCode.set(c, it);
    const n = String(it.canonical_name || '').trim().toLowerCase();
    if (n) byName.set(n, it);
  }

  const get = (r: Record<string, string>, field: string) => {
    const header = mapping[field];
    return header ? String(r[header] ?? '').trim() : '';
  };

  const seenInFile = new Set<string>();
  const rows: Array<Record<string, unknown>> = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const r of dataRows) {
    const rawCode = get(r, 'item_code');
    const canonicalName = get(r, 'canonical_name');
    if (!rawCode && !canonicalName) {
      skipped += 1;
      continue;
    }

    const itemCode = (
      rawCode ||
      canonicalName
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) ||
      `ITEM_${Date.now()}`
    ).toUpperCase();

    if (seenInFile.has(itemCode)) {
      skipped += 1;
      continue;
    }
    seenInFile.add(itemCode);

    const hsn = get(r, 'classification_code');
    const unit = get(r, 'default_unit').toUpperCase();
    const minRateRaw = get(r, 'min_rate');
    const maxRateRaw = get(r, 'max_rate');
    const currency = get(r, 'currency').toUpperCase();
    const aliasesRaw = get(r, 'aliases');

    const minRate = parseOptionalNumber(minRateRaw);
    const maxRate = parseOptionalNumber(maxRateRaw);
    const match = byCode.get(itemCode) || (canonicalName && byName.get(canonicalName.toLowerCase())) || null;

    if (match?.id) {
      updated += 1;
      rows.push({
        id: match.id,
        item_code: match.item_code || itemCode,
        canonical_name: canonicalName || match.canonical_name,
        aliases: aliasesRaw ? parseAliases(aliasesRaw) : match.aliases || [],
        classification_code: hsn || match.classification_code || '',
        default_unit: unit || match.default_unit || 'KG',
        min_rate: minRateRaw ? minRate : match.min_rate ?? null,
        max_rate: maxRateRaw ? maxRate : match.max_rate ?? null,
        currency: currency || match.currency || 'INR'
      });
    } else {
      created += 1;
      rows.push({
        item_code: itemCode,
        canonical_name: canonicalName || itemCode,
        aliases: parseAliases(aliasesRaw),
        classification_code: hsn,
        default_unit: unit || 'KG',
        min_rate: minRate,
        max_rate: maxRate,
        currency: currency || 'INR'
      });
    }
  }

  if (rows.length === 0) {
    return {
      rows: [],
      created: 0,
      updated: 0,
      skipped,
      error: 'No valid item rows found with the selected column mapping.'
    };
  }

  return { rows, created, updated, skipped };
}

export async function parsePartiesSheet(
  file: File,
  existing: AuditMasterParty[] = []
): Promise<MasterImportResult<Record<string, unknown>>> {
  const { preview, error } = await inspectMasterSheet(file, 'parties');
  if (!preview || error) return { rows: [], created: 0, updated: 0, skipped: 0, error };
  const tab = preview.tabs[preview.selectedSheet];
  const dataRows = getDataRows(tab.matrix, tab.headerRowIndex, tab.headers);
  return buildPartiesFromRows(dataRows, tab.suggestedMapping, existing);
}

export async function parseItemsSheet(
  file: File,
  existing: AuditMasterItem[] = []
): Promise<MasterImportResult<Record<string, unknown>>> {
  const { preview, error } = await inspectMasterSheet(file, 'items');
  if (!preview || error) return { rows: [], created: 0, updated: 0, skipped: 0, error };
  const tab = preview.tabs[preview.selectedSheet];
  const dataRows = getDataRows(tab.matrix, tab.headerRowIndex, tab.headers);
  return buildItemsFromRows(dataRows, tab.suggestedMapping, existing);
}

function triggerCsvDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadPartiesTemplateCsv() {
  triggerCsvDownload(
    'p3_parties_template.csv',
    [
      'party_name,party_type,tax_id,contact_email,whatsapp_phone,payment_terms,aliases,is_approved',
      'ABC Steels Pvt Ltd,vendor,27ABCDE1234F1Z5,accounts@abcsteels.com,+919876543210,Net 30,ABC Steel;ABC,true',
      'XYZ Engineering Ltd,customer,27XYZAB5678G1Z2,billing@xyzeng.com,+919800001122,Net 45,XYZ Eng,true'
    ].join('\n')
  );
}

export function downloadItemsTemplateCsv() {
  triggerCsvDownload(
    'p3_items_template.csv',
    [
      'item_code,item_name,classification_code,default_unit,min_rate,max_rate,currency,aliases',
      'MS-PIPE-50,MS Seamless Pipe 50mm,7304,KG,68,85,INR,MS Pipe 50;Seamless Pipe',
      'SS-SHEET-304,SS 304 Sheet 2mm,7219,KG,210,260,INR,SS304 Sheet'
    ].join('\n')
  );
}
