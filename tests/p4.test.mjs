import test from 'node:test';
import assert from 'node:assert/strict';
import { convertQty, currencyCode, INDUSTRIES, KEY_TYPES, normalizeUnit } from '../server/p4Industry.mjs';
import { allocateDispatch, dispatchFromRows, expandSerials, linesFromAuditDocs, openingFromRows, receiptLineProblems } from '../server/p4Stock.mjs';

const lot = (id, over = {}) => ({
  id, lot_no: id, sku_code: 'ITEM', item_name: 'Item', key_type: 'batch', tracking_no: 'B1', sub_no: '', unit: 'kg',
  balance_qty: 1000, status: 'available', received_date: '2026-01-01', expiry_date: null, ...over
});

test('units convert within a kind and never across kinds', () => {
  assert.equal(convertQty(6, 'MT', 'kg'), 6000);
  assert.equal(convertQty(500, 'ml', 'Ltr'), 0.5);
  assert.equal(convertQty(2, 'dozen', 'Nos'), 24);
  assert.equal(convertQty(3, 'box', 'box'), 3);
  assert.equal(convertQty(40, 'pcs', 'kg'), null);
  assert.equal(normalizeUnit('Mtrs.'), 'm');
});

test('every industry preset is complete and valid', () => {
  for (const p of Object.values(INDUSTRIES)) {
    assert.ok(KEY_TYPES[p.default_key_type]);
    assert.ok(p.default_unit && p.cert_types.length);
  }
});

test('receipt lines keep the unit on the document and exclude tax from value', () => {
  const draft = linesFromAuditDocs(
    [{ doc_type: 'invoice', party_name: 'Mill', doc_date: '2026-09-01', extracted_header: {}, line_items: [{ product_description: 'Cotton fabric', quantity: 500, uom: 'Mtrs', batch_no: 'd-7', taxable_amount: 1000, total_amount: 1180, colour: 'Blue' }] }],
    { fields: ['Colour'] }
  );
  const [line] = draft.lines;
  assert.deepEqual([line.unit, line.invoice_qty, line.tracking_no, line.purchase_value, line.attributes.Colour], ['m', 500, 'D-7', 1000, 'Blue']);
});

test('what a receipt line needs depends on the business', () => {
  const line = { sku_code: 'A', invoice_qty: 10 };
  assert.deepEqual(receiptLineProblems(line, { keyType: 'none' }), []);
  assert.match(receiptLineProblems(line, { keyType: 'batch' })[0], /batch number/);
  assert.match(receiptLineProblems(line, { keyType: 'none', expiryMode: 'required' })[0], /expiry/);
});

test('a list of serial numbers becomes one unit each, sharing the value', () => {
  const lines = expandSerials([{ sku_code: 'TV', tracking_no: 's1, s2', invoice_qty: 2, purchase_value: 500 }]);
  assert.deepEqual(lines.map((l) => [l.tracking_no, l.invoice_qty, l.purchase_value]), [['S1', 1, 250], ['S2', 1, 250]]);
});

test('a line with no number is supply only when the item is tracked', () => {
  const r = allocateDispatch([{ description: 'Item', qty: 5 }], [lot('A')]);
  assert.equal(r.stockLines.length, 0);
  assert.equal(r.supplyLines.length, 1);
});

test('untracked goods are deducted by item code or name', () => {
  const lots = [lot('A', { key_type: 'none', tracking_no: '', sku_code: 'SOAP', item_name: 'Soap bar', unit: 'pcs' })];
  assert.equal(allocateDispatch([{ sku_code: 'soap', qty: 2 }], lots).stockLines[0].qty, 2);
  assert.equal(allocateDispatch([{ description: 'soap BAR', qty: 2 }], lots).stockLines.length, 1);
});

test('earliest expiry leaves first and expired stock is not picked automatically', () => {
  const lots = [
    lot('LATE', { expiry_date: '2027-05-01' }),
    lot('SOON', { expiry_date: '2027-01-01', received_date: '2026-06-01' }),
    lot('GONE', { expiry_date: '2026-01-01' })
  ];
  const r = allocateDispatch([{ tracking_no: 'b1', qty: 1500 }], lots, '2026-12-14');
  assert.deepEqual(r.stockLines.map((l) => [l.lot_no, l.qty]), [['SOON', 1000], ['LATE', 500]]);
  assert.equal(allocateDispatch([{ lot_id: 'GONE', qty: 1 }], lots, '2026-12-14').stockLines[0].lot_status, 'expired');
});

test('the dispatch unit is converted to the stock unit', () => {
  assert.equal(allocateDispatch([{ tracking_no: 'B1', qty: 0.5, unit: 'MT' }], [lot('A')]).stockLines[0].qty, 500);
  assert.match(allocateDispatch([{ tracking_no: 'B1', qty: 5, unit: 'pcs' }], [lot('A')]).problems[0], /stocked in kg/);
});

test('two lines cannot both take the same stock', () => {
  const r = allocateDispatch([{ tracking_no: 'B1', qty: 700 }, { tracking_no: 'B1', qty: 700 }], [lot('A')]);
  assert.match(r.problems[0], /Line 2: only 300 kg/);
});

test('an outward slip spreadsheet is read into dispatch lines', () => {
  const doc = dispatchFromRows(
    ['Invoice No', 'Date', 'Party Name', 'Item', 'Batch No', 'Expiry Date', 'Qty', 'UOM'],
    [{ 'Invoice No': 'S-1', Date: '2026-09-05', 'Party Name': 'Buyer', Item: 'Syrup', 'Batch No': 'b9', 'Expiry Date': '2027-01-01', Qty: '12', UOM: 'Nos' }]
  );
  assert.equal(doc.invoice_date, '2026-09-05');
  assert.deepEqual([doc.lines[0].tracking_no, doc.lines[0].qty, doc.lines[0].unit], ['B9', 12, 'pcs']);
});

test('an opening stock sheet becomes lot lines, with cost worked out from the unit rate', () => {
  const [line] = openingFromRows(
    ['Item code', 'Item name', 'Brand', 'Batch no', 'Expiry date', 'Quantity', 'Unit', 'Unit cost', 'Received date', 'Vendor name'],
    [{ 'Item code': 'a1', 'Item name': 'Syrup', Brand: 'Acme', 'Batch no': 'b1', 'Expiry date': '2027-05-01', Quantity: '20', Unit: 'Nos', 'Unit cost': '12.5', 'Received date': '2026-03-01', 'Vendor name': 'Lab' }],
    { fields: ['Brand'] }
  );
  assert.deepEqual(
    [line.sku_code, line.item_name, line.tracking_no, line.measured_qty, line.unit, line.purchase_value, line.received_date, line.vendor_name, line.attributes.Brand],
    ['A1', 'Syrup', 'b1', 20, 'pcs', 250, '2026-03-01', 'Lab', 'Acme']
  );
});

test('an unreadable expiry date is reported, not silently dropped', () => {
  const [line] = openingFromRows(['Item', 'Qty', 'Expiry'], [{ Item: 'X', Qty: '1', Expiry: 'next summer' }]);
  assert.match(receiptLineProblems(line, { keyType: 'none', expiryMode: 'optional' })[0], /not a date/);
});

test('receipt lines are read from the invoice format P3 saves, without tax in the cost', () => {
  const draft = linesFromAuditDocs([
    {
      doc_type: 'invoice', party_name: 'Mill', doc_date: '2026-09-01', extracted_header: { party_name: 'Mill', taxable_amount: 1000, total_amount: 1180 },
      line_items: [{ item_description: 'MS Plate', hsn_sac: '7208', traceability_key: 'h5', quantity: 2, unit: 'MT', weight: null, taxable_value: 1000, total_amount: 1180 }]
    }
  ]);
  const [line] = draft.lines;
  assert.deepEqual([line.item_name, line.hsn, line.tracking_no, line.unit, line.invoice_qty, line.purchase_value], ['MS Plate', '7208', 'H5', 't', 2, 1000]);
});

test('a stored currency such as "INR (₹)" becomes a code the money formatter accepts', () => {
  for (const [stored, code] of [['INR (₹)', 'INR'], ['usd', 'USD'], ['$', 'USD'], ['₹', 'INR'], ['', 'INR'], [null, 'INR']]) {
    assert.equal(currencyCode(stored), code);
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: currencyCode(stored) });
  }
});
