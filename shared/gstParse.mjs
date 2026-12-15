const MONTH_MAP = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function cleanHeaderKey(raw) {
  return String(raw || '')
    .replace(/₹/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toNum(val) {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const cleaned = String(val).replace(/[₹,\s]/g, '');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function normalizePeriodString(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  // MMYYYY e.g. 112026 -> 2026-11
  const mmyyyy = s.match(/^(\d{2})(\d{4})$/);
  if (mmyyyy) {
    const mm = Number(mmyyyy[1]);
    if (mm >= 1 && mm <= 12) return `${mmyyyy[2]}-${mmyyyy[1]}`;
  }
  // Month name + year e.g. "Nov, 2026-Nov, 2026" or "November 2026"
  const monthMatch = s.match(/([A-Za-z]{3,9})[\s,.-]+(\d{4})/);
  if (monthMatch) {
    const mm = MONTH_MAP[monthMatch[1].toLowerCase()];
    if (mm) return `${monthMatch[2]}-${mm}`;
  }
  return '';
}

export function mapGstRowAliases(row) {
  const norm = {};
  for (const [k, v] of Object.entries(row || {})) {
    const nk = cleanHeaderKey(k);
    if (!nk) continue;
    if (norm[nk] === undefined || norm[nk] === '') {
      norm[nk] = v;
    }
  }
  const pick = (...keys) => {
    for (const k of keys) {
      if (norm[k] !== undefined && norm[k] !== null && String(norm[k]).trim() !== '') {
        return norm[k];
      }
    }
    return undefined;
  };

  const explicitTax = toNum(pick('tax_amount', 'total_tax', 'tax'));
  const igst = toNum(pick('integrated_tax', 'igst', 'iamt')) || 0;
  const cgst = toNum(pick('central_tax', 'cgst', 'camt')) || 0;
  const sgst = toNum(pick('state_ut_tax', 'state_tax', 'sgst', 'samt', 'ut_tax')) || 0;
  const cess = toNum(pick('cess', 'csamt')) || 0;
  const hasTaxParts = ['integrated_tax', 'igst', 'iamt', 'central_tax', 'cgst', 'camt', 'state_ut_tax', 'state_tax', 'sgst', 'samt', 'cess', 'csamt']
    .some((k) => norm[k] !== undefined && norm[k] !== '');

  const taxAmount = explicitTax !== undefined
    ? explicitTax
    : hasTaxParts
      ? Number((igst + cgst + sgst + cess).toFixed(2))
      : undefined;

  const invoiceNumber = pick(
    'invoice_number',
    'inum',
    'invoice_no',
    'inv_number',
    'inv_no',
    'note_number',
    'nt_num',
    'document_number',
    'doc_number',
    'bill_of_entry_number'
  );

  const counterpartyGstin = pick(
    'gstin_of_supplier',
    'counterparty_gstin',
    'ctin',
    'gstin',
    'supplier_gstin',
    'recipient_gstin',
    'party_gstin',
    'gstin_of_supplier_ecommerce_operator'
  );

  const invoiceDate = pick(
    'invoice_date',
    'idt',
    'note_date',
    'nt_dt',
    'doc_date',
    'document_date',
    'date',
    'bill_of_entry_date'
  );

  const taxableValue = toNum(pick('taxable_value', 'txval', 'taxable_amount', 'subtotal'));
  const totalValue = toNum(
    pick('invoice_value', 'note_value', 'total_value', 'val', 'total_amount', 'grand_total')
  );

  return {
    ...row,
    invoice_number: invoiceNumber !== undefined ? String(invoiceNumber).trim() : undefined,
    counterparty_gstin: counterpartyGstin !== undefined ? String(counterpartyGstin).trim().toUpperCase() : undefined,
    counterparty_name: pick('trade_legal_name', 'supplier_name', 'party_name', 'counterparty_name'),
    invoice_date: invoiceDate,
    taxable_value: taxableValue,
    tax_amount: taxAmount,
    total_value: totalValue,
  };
}

export function flattenPortalB2B(b2bList) {
  const out = [];
  for (const sup of b2bList || []) {
    const ctin = sup?.ctin || '';
    const trdnm = sup?.trdnm || '';
    const invoices = Array.isArray(sup?.inv) ? sup.inv : Array.isArray(sup?.nt) ? sup.nt : [];
    for (const inv of invoices) {
      const items = Array.isArray(inv?.itms) ? inv.itms : Array.isArray(inv?.items) ? inv.items : [];
      let txval = 0;
      let taxSum = 0;
      for (const it of items) {
        const det = it?.itm_det || it || {};
        txval += Number(det.txval || 0);
        taxSum +=
          Number(det.igst ?? det.iamt ?? 0) +
          Number(det.cgst ?? det.camt ?? 0) +
          Number(det.sgst ?? det.samt ?? 0) +
          Number(det.cess ?? det.csamt ?? 0);
      }
      if (items.length === 0) {
        txval = Number(inv?.txval || 0);
        taxSum =
          Number(inv?.igst ?? inv?.iamt ?? 0) +
          Number(inv?.cgst ?? inv?.camt ?? 0) +
          Number(inv?.sgst ?? inv?.samt ?? 0) +
          Number(inv?.cess ?? inv?.csamt ?? 0);
      }
      out.push(
        mapGstRowAliases({
          counterparty_gstin: ctin || inv?.ctin || '',
          trade_legal_name: trdnm,
          invoice_number: inv?.inum || inv?.ntnum || inv?.invoice_number || '',
          invoice_date: inv?.dt || inv?.idt || inv?.nt_dt || inv?.invoice_date || '',
          taxable_value: inv?.txval ?? txval,
          tax_amount: inv?.tax_amount ?? Number(taxSum.toFixed(2)),
          total_value: inv?.val ?? inv?.total_value ?? (txval + taxSum),
        })
      );
    }
  }
  return out;
}

export function parseGstJsonPayload(parsed) {
  if (Array.isArray(parsed)) {
    return {
      records: parsed.map((r) => mapGstRowAliases(r)).filter((r) => r.invoice_number),
      filingPeriod: '',
      recipientGstin: '',
      sheetsUsed: ['JSON'],
    };
  }
  if (parsed && typeof parsed === 'object') {
    const filingPeriod = normalizePeriodString(parsed?.data?.rtnprd || parsed?.rtnprd || parsed?.fp || '');
    const recipientGstin = String(parsed?.data?.gstin || parsed?.gstin || '').trim().toUpperCase();
    if (Array.isArray(parsed.records)) {
      return {
        records: parsed.records.map((r) => mapGstRowAliases(r)).filter((r) => r.invoice_number),
        filingPeriod,
        recipientGstin,
        sheetsUsed: ['JSON'],
      };
    }
    const docdata = parsed?.data?.docdata || parsed?.docdata || parsed;
    const records = [];
    if (Array.isArray(docdata?.b2b)) records.push(...flattenPortalB2B(docdata.b2b));
    if (Array.isArray(docdata?.b2ba)) records.push(...flattenPortalB2B(docdata.b2ba));
    if (Array.isArray(docdata?.cdnr)) records.push(...flattenPortalB2B(docdata.cdnr));
    if (Array.isArray(docdata?.cdnra)) records.push(...flattenPortalB2B(docdata.cdnra));
    if (records.length > 0 || Array.isArray(docdata?.b2b)) {
      return {
        records: records.filter((r) => r.invoice_number),
        filingPeriod,
        recipientGstin,
        sheetsUsed: ['JSON'],
      };
    }
  }
  throw new Error('Unsupported GST JSON structure. Expected a GSTR-2B/GSTR-1 portal JSON or array of invoice records.');
}

function shouldSkipGstrSheet(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  if (n === 'read me' || n === 'readme') return true;
  if (n.startsWith('itc ')) return true;
  if (n.includes('(rejected)') || n.endsWith('rejected')) return true;
  return false;
}

function isGstrWorkbook(sheetNames) {
  const lower = new Set((sheetNames || []).map((s) => String(s || '').trim().toLowerCase()));
  return (
    lower.has('b2b') ||
    lower.has('b2ba') ||
    lower.has('b2b-cdnr') ||
    lower.has('itc available') ||
    lower.has('read me')
  );
}

function extractReadMeMetadata(matrix) {
  let filingPeriod = '';
  let recipientGstin = '';
  for (const row of matrix || []) {
    if (!Array.isArray(row)) continue;
    const cells = row.map((c) => String(c ?? '').trim());
    for (let i = 0; i < cells.length; i += 1) {
      const low = cells[i].toLowerCase();
      if (!filingPeriod && (low.includes('tax period') || low.includes('return period') || low === 'period')) {
        for (let j = i + 1; j < cells.length; j += 1) {
          const cand = normalizePeriodString(cells[j]);
          if (cand) {
            filingPeriod = cand;
            break;
          }
        }
      }
      if (!recipientGstin && (low === 'gstin' || low.includes('gstin of'))) {
        for (let j = i + 1; j < cells.length; j += 1) {
          if (/^[0-9A-Z]{15}$/i.test(cells[j])) {
            recipientGstin = cells[j].toUpperCase();
            break;
          }
        }
      }
    }
  }
  return { filingPeriod, recipientGstin };
}

function rowLooksLikeSubHeader(row) {
  const keys = (row || []).map((c) => cleanHeaderKey(c));
  return keys.some((k) =>
    k === 'invoice_number' ||
    k === 'note_number' ||
    k === 'document_number' ||
    k === 'inum' ||
    k === 'invoice_no' ||
    k === 'inv_no' ||
    k === 'bill_of_entry_number'
  );
}

function rowLooksLikeTopGroupHeader(row) {
  const keys = (row || []).map((c) => cleanHeaderKey(c));
  return keys.some((k) =>
    k === 'gstin_of_supplier' ||
    k === 'invoice_details' ||
    k === 'revised_details' ||
    k === 'original_details' ||
    k === 'credit_note_debit_note_details' ||
    k === 'taxable_value' ||
    k === 'tax_amount'
  );
}

function extractSheetRows(matrix) {
  if (!Array.isArray(matrix) || matrix.length === 0) return [];
  const limit = Math.min(matrix.length, 20);
  let subIdx = -1;
  let topIdx = -1;

  for (let r = 0; r < limit; r += 1) {
    if (rowLooksLikeSubHeader(matrix[r])) {
      subIdx = r;
      if (r > 0 && rowLooksLikeTopGroupHeader(matrix[r - 1])) {
        topIdx = r - 1;
      }
      break;
    }
  }

  if (subIdx === -1) {
    // Fallback: look for any flat header row with gstin/taxable_value
    for (let r = 0; r < limit; r += 1) {
      const keys = (matrix[r] || []).map((c) => cleanHeaderKey(c));
      if (keys.some((k) => k.includes('gstin') || k.includes('invoice') || k.includes('taxable'))) {
        subIdx = r;
        break;
      }
    }
  }
  if (subIdx === -1) return [];

  const subRow = matrix[subIdx] || [];
  const topRow = topIdx >= 0 ? (matrix[topIdx] || []) : [];
  const width = Math.max(subRow.length, topRow.length);

  // Build resolved column headers; forward-fill top-level section label (e.g. "Original Details" vs "Revised Details")
  const colNames = [];
  let activeTopGroup = '';
  for (let c = 0; c < width; c += 1) {
    const topCell = String(topRow[c] ?? '').trim();
    const subCell = String(subRow[c] ?? '').trim();
    if (topCell) {
      activeTopGroup = topCell;
    }
    let header = subCell || topCell;
    if (header && activeTopGroup.toLowerCase().includes('original') && subCell) {
      header = `Original ${subCell}`;
    }
    colNames.push(header);
  }

  const records = [];
  for (let r = subIdx + 1; r < matrix.length; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.every((v) => String(v ?? '').trim() === '')) continue;
    const obj = {};
    for (let c = 0; c < colNames.length; c += 1) {
      const h = colNames[c];
      if (!h) continue;
      if (obj[h] === undefined || obj[h] === '') {
        obj[h] = row[c] ?? '';
      }
    }
    const mapped = mapGstRowAliases(obj);
    if (!mapped.invoice_number) continue;
    if (String(mapped.invoice_number).toLowerCase() === 'total') continue;
    records.push(mapped);
  }
  return records;
}

export function parseGstWorkbook(XLSX, wb) {
  const names = wb?.SheetNames || [];
  if (names.length === 0) {
    throw new Error('Uploaded file had no readable sheets.');
  }

  let filingPeriod = '';
  let recipientGstin = '';

  const readMeName = names.find((n) => String(n).trim().toLowerCase() === 'read me' || String(n).trim().toLowerCase() === 'readme');
  if (readMeName && wb.Sheets[readMeName]) {
    const metaMatrix = XLSX.utils.sheet_to_json(wb.Sheets[readMeName], { header: 1, defval: '' });
    const meta = extractReadMeMetadata(metaMatrix);
    filingPeriod = meta.filingPeriod;
    recipientGstin = meta.recipientGstin;
  }

  const multiGstr = isGstrWorkbook(names);
  const candidateSheets = multiGstr ? names.filter((n) => !shouldSkipGstrSheet(n)) : names;

  const allRecords = [];
  const sheetsUsed = [];

  for (const sheetName of candidateSheets) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    const rows = extractSheetRows(matrix);
    if (rows.length > 0) {
      sheetsUsed.push(`${sheetName} (${rows.length})`);
      for (const r of rows) {
        if (!filingPeriod) {
          const periodCand =
            r['GSTR-1/1A/IFF/GSTR-5 Period'] ||
            r['GSTR-1/IFF/GSTR-5 Period'] ||
            r['Return Period'] ||
            r.filing_period;
          const normP = normalizePeriodString(periodCand);
          if (normP) filingPeriod = normP;
        }
        allRecords.push({
          ...r,
          gst_sheet: sheetName,
        });
      }
    }
  }

  return {
    records: allRecords,
    filingPeriod,
    recipientGstin,
    sheetsUsed,
  };
}
