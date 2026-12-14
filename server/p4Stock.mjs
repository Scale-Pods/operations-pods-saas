/** P4 stock logic with no database or network access, so it can be tested on its own. */
import { toNumber, normalizeDate } from './ingestUtils.mjs';
import { convertQty, normalizeUnit } from './p4Industry.mjs';

const text = (v) => String(v ?? '').trim();
export const keyText = (v) => text(v).toUpperCase().replace(/\s+/g, '');
const round = (n) => Math.round(n * 1000) / 1000;

/** "PLATE 10MM IS2062" -> a stable item code when the document has none. */
export const skuFromName = (name) =>
  text(name)
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/**
 * Suggested lot lines for a receipt, taken from the documents of one approved purchase audit.
 * A person checks and completes them before the entry is sent for approval.
 */
export function linesFromAuditDocs(documents = [], { defaultUnit = 'pcs', fields = [] } = {}) {
  const byType = (type) => documents.filter((d) => d.doc_type === type);
  const invoice = byType('invoice')[0] || documents[0];
  if (!invoice) return { vendorName: '', receivedDate: null, lines: [] };

  const header = invoice.extracted_header || {};
  const items = Array.isArray(invoice.line_items) && invoice.line_items.length ? invoice.line_items : [header];
  const weighbridge = documents.find((d) => /weigh/i.test(d.doc_type));
  const grn = byType('grn')[0];

  const lines = items.map((item) => {
    const pick = (...keys) => {
      for (const k of keys) {
        const v = item[k] ?? (items.length === 1 ? header[k] : undefined);
        if (v !== undefined && v !== null && text(v) !== '') return v;
      }
      return '';
    };
    const name = text(pick('item_description', 'product_description', 'description', 'item_name', 'product_name'));
    const writtenUnit = normalizeUnit(pick('uom', 'unit', 'quantity_unit'));
    const unit = writtenUnit || (toNumber(pick('weight', 'net_weight')) ? 'kg' : defaultUnit);
    const tracking = keyText(
      pick('serial_number', 'serial_no', 'heat_number', 'heat_no', 'batch_number', 'batch_no', 'lot_number', 'coil_number', 'traceability_key') || invoice.traceability_key
    );
    const weighed = items.length === 1 && weighbridge
      ? convertQty(toNumber(weighbridge.extracted_header?.weight ?? weighbridge.extracted_header?.quantity), weighbridge.extracted_header?.uom || 'kg', unit)
      : null;
    return {
      sku_code: text(pick('item_code', 'sku', 'sku_code', 'material_code', 'product_code')).toUpperCase() || skuFromName(name),
      item_name: name,
      hsn: text(pick('hsn_sac', 'classification_code', 'hsn_code', 'hsn')),
      tracking_no: tracking,
      sub_no: keyText(pick('plate_number', 'plate_no')),
      expiry_date: normalizeDate(pick('expiry_date', 'exp_date', 'expiry', 'best_before')) || '',
      unit,
      pieces: toNumber(pick('pieces', 'no_of_pieces')),
      invoice_qty: toNumber(pick('quantity', 'qty')) ?? convertQty(toNumber(pick('weight', 'net_weight')), 'kg', unit),
      theoretical_qty: toNumber(pick('theoretical_weight', 'ordered_quantity')),
      measured_qty: weighed,
      // Taxable value: recoverable tax is not part of what the stock cost
      purchase_value: toNumber(pick('taxable_value', 'taxable_amount', 'amount', 'line_total', 'total_amount')),
      charges_value: 0,
      attributes: Object.fromEntries(
        fields.map((f) => [f, text(pick(f, f.toLowerCase(), f.toLowerCase().replace(/\s+/g, '_')))]).filter(([, v]) => v)
      )
    };
  });

  return {
    vendorName: text(invoice.party_name || header.party_name),
    receivedDate: normalizeDate(grn?.doc_date || invoice.doc_date) || null,
    lines
  };
}

/** Serial-numbered goods arrive as one line listing many numbers; each number becomes its own unit. */
export function expandSerials(lines) {
  return lines.flatMap((line) => {
    const serials = [...new Set(String(line.tracking_no ?? '').split(/[,;\n]+/).map(keyText).filter(Boolean))];
    if (serials.length <= 1) return [{ ...line, tracking_no: serials[0] || '' }];
    const share = (v) => (toNumber(v) === null ? v : Math.round((toNumber(v) / serials.length) * 100) / 100);
    return serials.map((tracking_no) => ({
      ...line,
      tracking_no,
      invoice_qty: 1,
      theoretical_qty: null,
      measured_qty: null,
      pieces: null,
      purchase_value: share(line.purchase_value),
      charges_value: share(line.charges_value)
    }));
  });
}

/** Why a receipt line cannot be submitted yet (empty list when it can). */
export function receiptLineProblems(line, { keyType = 'batch', expiryMode = 'off' } = {}) {
  const problems = [];
  if (!text(line.sku_code)) problems.push('enter an item code');
  if (keyType !== 'none' && !text(line.tracking_no)) problems.push(`enter the ${keyType} number`);
  if (expiryMode === 'required' && !text(line.expiry_date)) problems.push('enter the expiry date');
  else if (text(line.expiry_date) && !normalizeDate(line.expiry_date)) problems.push('the expiry date is not a date (use DD/MM/YYYY)');
  const quantities = ['measured_qty', 'invoice_qty', 'theoretical_qty'].map((k) => toNumber(line[k]));
  if (!quantities.some((q) => q > 0)) problems.push('enter a quantity');
  else if (keyType === 'serial' && quantities.some((q) => q !== null && q !== 1)) problems.push('list one serial number for each unit');
  if (toNumber(line.purchase_value) < 0 || toNumber(line.charges_value) < 0) problems.push('values cannot be negative');
  return problems;
}

const today = () => new Date().toISOString().slice(0, 10);
export const isExpired = (lot, on = today()) => Boolean(lot.expiry_date) && String(lot.expiry_date).slice(0, 10) < on;

/** Earliest expiry goes out first, then the oldest stock. */
const issueOrder = (a, b) =>
  String(a.expiry_date || '9999').localeCompare(String(b.expiry_date || '9999')) ||
  String(a.received_date).localeCompare(String(b.received_date)) ||
  String(a.lot_no).localeCompare(String(b.lot_no));

/**
 * Turns invoice or outward-slip lines into stock deductions.
 * A line takes stock when it names a lot or a tracking number, or when it names an item that is
 * stocked without tracking numbers. Anything else is supply only: recorded, no stock change.
 *
 * @param lots open lots: { id, lot_no, sku_code, item_name, key_type, tracking_no, sub_no, unit, balance_qty, status, received_date, expiry_date }
 */
export function allocateDispatch(lines, lots, on = today()) {
  const remaining = new Map(lots.map((l) => [l.id, Number(l.balance_qty)]));
  const ordered = [...lots].sort(issueOrder);
  const stockLines = [];
  const supplyLines = [];
  const problems = [];

  lines.forEach((line, index) => {
    const row = index + 1;
    const numbers = [keyText(line.tracking_no), keyText(line.sub_no)].filter(Boolean);
    const sku = keyText(line.sku_code);
    const name = text(line.description).toLowerCase();
    const sameItem = (l) =>
      (sku && keyText(l.sku_code) === sku) ||
      (!sku && name && (text(l.item_name).toLowerCase() === name || keyText(l.sku_code) === keyText(skuFromName(name))));

    let matches;
    let label;
    if (line.lot_id) {
      matches = ordered.filter((l) => l.id === line.lot_id);
      label = 'the chosen lot';
    } else if (numbers.length) {
      matches = ordered.filter(
        (l) => numbers.every((n) => keyText(l.tracking_no) === n || keyText(l.sub_no) === n) && (!sku || keyText(l.sku_code) === sku)
      );
      label = `number ${numbers.join(' / ')}`;
    } else {
      matches = ordered.filter((l) => l.key_type === 'none' && sameItem(l));
      label = text(line.sku_code || line.description);
      if (!matches.length) {
        supplyLines.push({ ...line, row });
        return;
      }
    }

    const quantity = toNumber(line.qty);
    if (!(quantity > 0)) {
      problems.push(`Line ${row}: enter the quantity being dispatched.`);
      return;
    }
    // Held, reserved and expired stock only leaves when a person picks that lot
    const usable = line.lot_id ? matches : matches.filter((l) => l.status === 'available' && !isExpired(l, on));
    if (!usable.length) {
      problems.push(
        matches.length
          ? `Line ${row}: stock for ${label} is held, reserved or expired. Choose the lot and give an override reason.`
          : `Line ${row}: no stock found for ${label}.`
      );
      return;
    }
    const unit = usable[0].unit;
    const wanted = convertQty(quantity, line.unit, unit);
    if (wanted === null) {
      problems.push(`Line ${row}: ${label} is stocked in ${unit}, so ${normalizeUnit(line.unit)} cannot be deducted.`);
      return;
    }
    const pool = usable.filter((l) => l.unit === unit);
    const inStock = pool.reduce((sum, l) => sum + remaining.get(l.id), 0);
    if (inStock + 0.001 < wanted) {
      problems.push(`Line ${row}: only ${round(inStock)} ${unit} of ${label} is available, ${round(wanted)} ${unit} requested.`);
      return;
    }

    let left = wanted;
    const pieces = toNumber(line.pieces) || 0;
    for (const lot of pool) {
      if (left <= 0.001) break;
      const take = Math.min(left, remaining.get(lot.id));
      if (take <= 0) continue;
      remaining.set(lot.id, remaining.get(lot.id) - take);
      stockLines.push({
        row,
        lot_id: lot.id,
        lot_no: lot.lot_no,
        lot_status: isExpired(lot, on) ? 'expired' : lot.status,
        tracking_no: lot.tracking_no,
        sub_no: lot.sub_no,
        description: text(line.description) || lot.item_name,
        qty: round(take),
        unit,
        // Pieces are counted once, on the first lot a line draws from
        pieces: left === wanted ? pieces : 0
      });
      left -= take;
    }
  });

  return { stockLines, supplyLines, problems };
}

const COLUMN = {
  invoice_no: /(invoice|bill|voucher|slip|challan)[\s_]*(no|number|#)/i,
  invoice_date: /^(?!.*(exp|mfg)).*date/i,
  customer: /party|customer|buyer|consignee/i,
  sku_code: /(item|sku|material|product)[\s_]*code|^sku$/i,
  description: /item|product|description|material/i,
  tracking_no: /batch|serial|heat|lot[\s_]*(no|number|#)|tracking/i,
  sub_no: /plate/i,
  unit: /^(uom|unit)$/i,
  pieces: /pieces|pcs|^nos$/i,
  qty: /weight|qty|quantity/i
};

/** A spreadsheet of an invoice or outward slip -> the same shape the AI reader returns. */
export function dispatchFromRows(headers, rows) {
  const col = {};
  const used = new Set();
  for (const [key, pattern] of Object.entries(COLUMN)) {
    col[key] = headers.find((h) => !used.has(h) && pattern.test(h)) || null;
    if (col[key]) used.add(col[key]);
  }
  // A sheet with only a "Pieces" or "Nos" column means that is the quantity
  if (!col.qty && col.pieces) [col.qty, col.pieces] = [col.pieces, null];
  const value = (row, key) => (col[key] ? text(row[col[key]]) : '');
  const unitFromHeader = String(col.qty || '').match(/\b(MT|KGS?|tons?|tonnes?|qtl|mtrs?|ltrs?|nos|pcs)\b/i)?.[1];
  const lines = rows
    .map((row) => ({
      sku_code: value(row, 'sku_code'),
      description: value(row, 'description'),
      tracking_no: keyText(value(row, 'tracking_no')),
      sub_no: keyText(value(row, 'sub_no')),
      qty: toNumber(value(row, 'qty')),
      unit: normalizeUnit(value(row, 'unit') || unitFromHeader || ''),
      pieces: toNumber(value(row, 'pieces'))
    }))
    .filter((l) => l.sku_code || l.description || l.tracking_no || l.sub_no || l.qty);
  return {
    invoice_no: value(rows[0] || {}, 'invoice_no'),
    invoice_date: normalizeDate(value(rows[0] || {}, 'invoice_date')),
    customer: value(rows[0] || {}, 'customer'),
    lines
  };
}

const OPENING = [
  ['sku_code', /(item|sku|material|product)[\s_]*code|^sku$|^code$/i],
  ['item_name', /item|product|description|material|name/i, /vendor|supplier|party/i],
  ['unit_cost', /(unit|per)[\s_]*(cost|price|rate)|(cost|price)[\s_]*(per|\/)|^rate$|^cost$/i],
  ['value', /value|amount|total[\s_]*cost/i],
  ['expiry_date', /exp|best[\s_]*before/i],
  ['received_date', /received|purchase[\s_]*date|grn|inward|^date$/i],
  ['vendor_name', /vendor|supplier|party/i],
  ['tracking_no', /batch|serial|heat|lot[\s_]*(no|number|#)|tracking/i],
  ['sub_no', /plate/i],
  ['unit', /^(uom|unit)$/i],
  ['hsn', /hsn/i],
  ['pieces', /pieces|pcs|^nos$/i],
  ['qty', /qty|quantity|weight|stock|balance/i]
];

/**
 * A spreadsheet of stock already held -> lot lines. Extra fields are matched by their own names first.
 * Unreadable dates are passed through as written so that checking can point at them.
 */
export function openingFromRows(headers, rows, { defaultUnit = 'pcs', fields = [] } = {}) {
  const used = new Set();
  const take = (header) => {
    if (header) used.add(header);
    return header || null;
  };
  const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();
  const custom = fields.map((f) => [f, take(headers.find((h) => !used.has(h) && same(h, f)))]).filter(([, h]) => h);
  const col = {};
  for (const [key, pattern, not] of OPENING) {
    col[key] = take(headers.find((h) => !used.has(h) && pattern.test(h) && !(not && not.test(h))));
  }
  if (!col.qty && col.pieces) [col.qty, col.pieces] = [col.pieces, null];
  const unitFromHeader = String(col.qty || '').match(/\b(MT|KGS?|tons?|tonnes?|qtl|mtrs?|ltrs?|nos|pcs)\b/i)?.[1];
  const value = (row, key) => (col[key] ? text(row[col[key]]) : '');
  const date = (v) => (v ? normalizeDate(v) || v : '');

  return rows
    .map((row) => {
      const name = value(row, 'item_name');
      const quantity = toNumber(value(row, 'qty'));
      const total = toNumber(value(row, 'value'));
      const rate = toNumber(value(row, 'unit_cost'));
      return {
        sku_code: value(row, 'sku_code').toUpperCase() || skuFromName(name),
        item_name: name,
        tracking_no: value(row, 'tracking_no'),
        sub_no: keyText(value(row, 'sub_no')),
        unit: normalizeUnit(value(row, 'unit') || unitFromHeader || defaultUnit),
        pieces: toNumber(value(row, 'pieces')),
        measured_qty: quantity,
        purchase_value: total ?? (rate !== null && quantity !== null ? Math.round(rate * quantity * 100) / 100 : null),
        charges_value: 0,
        expiry_date: date(value(row, 'expiry_date')),
        received_date: date(value(row, 'received_date')),
        vendor_name: value(row, 'vendor_name'),
        hsn: value(row, 'hsn'),
        attributes: Object.fromEntries(custom.map(([f, h]) => [f, text(row[h])]).filter(([, v]) => v))
      };
    })
    .filter((l) => l.sku_code || l.tracking_no || l.measured_qty !== null);
}
