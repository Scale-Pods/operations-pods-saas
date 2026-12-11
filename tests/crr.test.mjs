import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { parseWorkbook } from '../shared/sheetParse.mjs';
import { detectDayFirst, normalizeDate, planColumns, toNumber } from '../server/ingestUtils.mjs';
import { predictCustomer } from '../server/predictionEngine.mjs';
import { runCrrIngest, runCrrPredict, setSupabaseClient } from '../server/crrAnalyzer.mjs';

// Keep the tests offline: no AI calls, no schema lookups
delete process.env.ANTHROPIC_API_KEY;
globalThis.fetch = async () => ({ ok: false, headers: new Map() });

/** Minimal in-memory stand-in for the parts of supabase-js the pipeline uses. */
function fakeSupabase(tables) {
  const rpcCalls = [];
  let nextId = 1;
  const field = (row, col) => (col.includes('->>') ? row[col.split('->>')[0]]?.[col.split('->>')[1]] : row[col]);
  const likeToRegex = (p) =>
    new RegExp(`^${p.replace(/\\(.)|(%)|(_)|([.*+?^${}()|[\]])/g, (m, esc, pct, us, special) => (esc ? esc : pct ? '.*' : us ? '.' : `\\${special}`))}$`);

  function from(name) {
    tables[name] ||= [];
    const filters = [];
    let action = 'select';
    let payload;
    let range;
    let single = false;
    const q = {
      select: () => q,
      order: () => q,
      limit: (n) => ((range = [0, n - 1]), q),
      range: (a, b) => ((range = [a, b]), q),
      single: () => ((single = true), q),
      eq: (c, v) => (filters.push((r) => field(r, c) === v || (c === 'settings->>org_slug' && r.settings?.org_slug === v)), q),
      neq: (c, v) => (filters.push((r) => field(r, c) !== v), q),
      in: (c, v) => (filters.push((r) => v.includes(r[c])), q),
      like: (c, p) => (filters.push((r) => likeToRegex(p).test(String(r[c]))), q),
      insert: (rows) => ((action = 'insert'), (payload = [].concat(rows)), q),
      update: (patch) => ((action = 'update'), (payload = patch), q),
      delete: () => ((action = 'delete'), q),
      upsert: (rows, { onConflict }) => ((action = 'upsert'), (payload = { rows, onConflict }), q),
      then(resolve) {
        const match = (r) => filters.every((f) => f(r));
        let data = null;
        if (action === 'insert') {
          data = payload.map((r) => ({ id: `id${nextId++}`, ...r }));
          tables[name].push(...data);
        } else if (action === 'update') {
          tables[name].filter(match).forEach((r) => Object.assign(r, payload));
        } else if (action === 'delete') {
          tables[name] = tables[name].filter((r) => !match(r));
        } else if (action === 'upsert') {
          for (const row of payload.rows) {
            const i = tables[name].findIndex((r) => r[payload.onConflict] === row[payload.onConflict]);
            if (i >= 0) Object.assign(tables[name][i], row);
            else tables[name].push({ id: `id${nextId++}`, ...row });
          }
        } else {
          data = tables[name].filter(match);
          if (range) data = data.slice(range[0], range[1] + 1);
          if (single) data = data[0] || null;
        }
        resolve({ data, error: null });
      }
    };
    return q;
  }

  return { from, tables, rpcCalls, rpc: async (fn, args) => (rpcCalls.push([fn, args]), { error: null }) };
}

const ORG = '11111111-1111-1111-1111-111111111111';
const newDb = () => fakeSupabase({ crr_organizations: [{ id: ORG, currency: 'INR', prediction_window_days: 7, settings: { org_slug: 'acme' } }] });
const sheet = (name, rows, type = 'previous_orders') => ({ id: name, name, type, parsedHeaders: Object.keys(rows[0]), parsedRows: rows });

test('numbers with currency text and Indian grouping parse correctly', () => {
  assert.equal(toNumber('Rs. 1,200'), 1200);
  assert.equal(toNumber('₹ 1,20,000/-'), 120000);
  assert.equal(toNumber('12.5 MT'), 12.5);
  assert.equal(toNumber('(500)'), -500);
  assert.equal(toNumber('-'), null);
  assert.equal(toNumber(''), null);
});

test('dates are read in the order the column actually uses', () => {
  assert.equal(detectDayFirst(['01/02/2026', '03/25/2026']), false);
  assert.equal(detectDayFirst(['01/02/2026', '25/03/2026']), true);
  assert.equal(normalizeDate('03/04/2026', { dayFirst: true }), '2026-04-03');
  assert.equal(normalizeDate('03/04/2026', { dayFirst: false }), '2026-03-04');
  assert.equal(normalizeDate('26-Apr-26'), '2026-04-26');
  assert.equal(normalizeDate('Apr-26'), '2026-04-01');
  assert.equal(normalizeDate('31/02/2026'), null);
});

test('excel workbook keeps every column and tab, with exact numbers and dates', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['ACME Sales Register'],
    [],
    ['Party Name', 'Order Date', 'Qty', 'Rate', '', 'Remarks'],
    ['Bharat Steel', 46032, 12.345, 54000, 'x', 'ok']
  ]);
  ws.B4.z = 'dd-mm-yy';
  XLSX.utils.book_append_sheet(wb, ws, 'Orders');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Customer', 'Phone'], ['Bharat Steel', '09876543210']]), 'Contacts');
  const tabs = parseWorkbook(XLSX, new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })));
  assert.deepEqual(tabs.map((t) => t.name), ['Orders', 'Contacts']);
  assert.deepEqual(tabs[0].headers, ['Party Name', 'Order Date', 'Qty', 'Rate', 'Column_5', 'Remarks']);
  assert.equal(tabs[0].rows[0]['Order Date'], '2026-01-10');
  assert.equal(tabs[0].rows[0].Qty, '12.345');
});

test('csv text is not reinterpreted', () => {
  const [tab] = parseWorkbook(XLSX, 'Customer Name,Phone,Order Date\nA,09876543210,03/04/2026\n', { isText: true });
  assert.equal(tab.rows[0].Phone, '09876543210');
  assert.equal(tab.rows[0]['Order Date'], '03/04/2026');
});

test('column plan: unique safe names, careful types, no loss on type conflict', () => {
  const rows = [{ 'Qty (MT)': '1,200', 'qty mt': 'two', Phone: '9876543210', 'मात्रा': '5' }];
  const plan = planColumns(Object.keys(rows[0]), rows);
  assert.equal(new Set(plan.map((c) => c.name)).size, 4);
  assert.ok(plan.every((c) => /^col_[a-z0-9_]{1,46}$/.test(c.name)));
  assert.deepEqual(plan.map((c) => c.type), ['NUMERIC', 'TEXT', 'TEXT', 'NUMERIC']);
  const [conflict] = planColumns(['Grade'], [{ Grade: 'A2' }], { col_grade: 'NUMERIC' });
  assert.deepEqual([conflict.name, conflict.type], ['col_grade_text', 'TEXT']);
});

const history = (dates, extra = {}) => dates.map((order_date) => ({ order_date, quantity: 10, quantity_unit: 'MT', ...extra }));

test('prediction follows a regular cycle and ignores one outlier gap', () => {
  const p = predictCustomer(history(['2026-01-05', '2026-02-04', '2026-03-06', '2026-06-04', '2026-07-04', '2026-08-03', '2026-09-02']), { today: '2026-09-10' });
  assert.equal(p.intervalDays, 30);
  assert.equal(p.nextDate, '2026-10-02');
  assert.equal(p.quantity, 10);
  assert.ok(p.confidence >= 60, `confidence ${p.confidence}`);
});

test('several lines on one day count as a single order', () => {
  const p = predictCustomer(history(['2026-08-01', '2026-08-01', '2026-08-15', '2026-08-15']), { today: '2026-08-16' });
  assert.equal(p.totalOrders, 2);
  assert.equal(p.quantity, 20);
  assert.equal(p.intervalDays, 14);
});

test('monthly data predicts the first of a future month', () => {
  const p = predictCustomer(history(['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01']), { today: '2026-08-10' });
  assert.equal(p.nextDate, '2026-09-01');
});

test('no money in the data means no predicted money', () => {
  const p = predictCustomer(history(['2026-07-01', '2026-07-15', '2026-07-29']), { today: '2026-08-01' });
  assert.equal(p.hasMoney, false);
  assert.equal(p.predictedValue, null);
  assert.equal(p.unitPrice, null);
});

test('money is predicted from real prices', () => {
  const p = predictCustomer(history(['2026-07-01', '2026-07-15', '2026-07-29'], { unit_price: 500 }), { today: '2026-08-01' });
  assert.equal(p.predictedValue, 5000);
});

test('long silence is flagged dormant with low confidence, date still in the future', () => {
  const p = predictCustomer(history(['2025-01-01', '2025-02-01', '2025-03-01', '2025-04-01']), { today: '2026-08-01' });
  assert.equal(p.alertType, 'dormant_winback');
  assert.ok(p.nextDate > '2026-08-01');
  assert.ok(p.confidence < 40);
});

const orderRows = [
  { 'Party Name': 'Bharat Steel', 'Order Date': '05/01/2026', Item: 'Pipe', 'Qty (MT)': '10', Grade: 'A', 'Delivery Site': 'Pune' },
  { 'Party Name': 'Bharat Steel', 'Order Date': '04/02/2026', Item: 'Pipe', 'Qty (MT)': '12', Grade: 'A', 'Delivery Site': 'Pune' },
  { 'Party Name': 'bharat  steel', 'Order Date': '06/03/2026', Item: 'Pipe', 'Qty (MT)': '11', Grade: 'B', 'Delivery Site': '' },
  { 'Party Name': 'Total', 'Order Date': '', Item: '', 'Qty (MT)': '33', Grade: '', 'Delivery Site': '' }
];

test('ingest stores every spreadsheet column, merges customer spellings, skips total rows', async () => {
  const db = newDb();
  setSupabaseClient(db);
  const res = await runCrrIngest({ orgId: ORG, orgSlug: 'acme', sheets: [sheet('Sales', orderRows)] });
  assert.equal(res.success, true, res.error);
  assert.equal(res.customersCount, 1);
  const orders = db.tables.org_acme_orders;
  assert.equal(orders.length, 3);
  for (const col of ['col_party_name', 'col_order_date', 'col_item', 'col_qty_mt', 'col_grade', 'col_delivery_site']) {
    assert.ok(col in orders[0], `missing ${col}`);
  }
  assert.equal(orders[0].order_date, '2026-01-05');
  assert.equal(orders[0].total_amount, null);
  const ensured = db.rpcCalls.find(([fn]) => fn === 'ensure_org_columns')[1].p_columns;
  assert.equal(ensured.length, 6);
});

test('re-syncing replaces rows instead of duplicating them, and leaves a similarly named source alone', async () => {
  const db = newDb();
  setSupabaseClient(db);
  await runCrrIngest({ orgId: ORG, orgSlug: 'acme', sheets: [sheet('Sales_2025', orderRows.slice(0, 2))] });
  await runCrrIngest({ orgId: ORG, orgSlug: 'acme', sheets: [sheet('Sales', orderRows)] });
  await new Promise((r) => setTimeout(r, 5));
  await runCrrIngest({ orgId: ORG, orgSlug: 'acme', sheets: [sheet('Sales', orderRows.slice(0, 1))] });
  assert.equal(db.tables.org_acme_orders.length, 3);
});

test('a contact sheet goes to contacts and the records table, not orders', async () => {
  const db = newDb();
  setSupabaseClient(db);
  const res = await runCrrIngest({
    orgId: ORG,
    orgSlug: 'acme',
    sheets: [sheet('Contacts', [{ 'Customer Name': 'Bharat Steel', Mobile: '9876543210', City: 'Pune' }], 'customer_contacts')]
  });
  assert.equal(res.success, true, res.error);
  assert.equal(db.tables.crr_contacts.length, 1);
  assert.equal(db.tables.org_acme_records[0].col_city, 'Pune');
  assert.equal((db.tables.org_acme_orders || []).length, 0);
});

test('predict writes no money for money-less data and keeps the sales stage on re-run', async () => {
  const db = newDb();
  setSupabaseClient(db);
  await runCrrIngest({ orgId: ORG, orgSlug: 'acme', sheets: [sheet('Sales', orderRows)] });
  const first = await runCrrPredict({ orgId: ORG, orgSlug: 'acme' });
  assert.equal(first.success, true, first.error);
  const row = db.tables.org_acme_predictions[0];
  assert.equal(row.custom_fields.predicted_value, null);
  assert.equal(row.salesperson_rate, null);
  row.pipeline_stage = 'quote_sent';
  await runCrrPredict({ orgId: ORG, orgSlug: 'acme' });
  assert.equal(db.tables.org_acme_predictions[0].pipeline_stage, 'quote_sent');
});

test('no Supabase key is written into the source code', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]
    );
  const { fileURLToPath } = await import('node:url');
  const files = ['src', 'server', 'shared'].flatMap((d) => walk(fileURLToPath(new URL(`../${d}`, import.meta.url))));
  const secret = /eyJ[\w-]{15,}\.[\w-]{30,}\.[\w-]{20,}|sb_secret_[\w-]{10,}/;
  assert.deepEqual(files.filter((f) => secret.test(readFileSync(f, 'utf8'))), []);
});

test('sheet settings only use values the database accepts', async () => {
  const { sheetConfigFields } = await import('../server/ingestUtils.mjs');
  const allowed = {
    source_type: ['google_sheets', 'excel', 'csv'],
    sheet_purpose: ['orders', 'contacts', 'other'],
    mapping_status: ['pending', 'confirmed'],
    sync_status: ['not_synced', 'success']
  };
  const sources = [{ sourceKind: 'google_sheet' }, { sourceKind: 'excel' }, { sourceKind: 'csv' }, { sourceKind: 'pdf' }, {}];
  for (const source of sources) {
    for (const role of ['orders', 'contacts', 'reference', 'both', undefined]) {
      for (const synced of [true, false]) {
        for (const [field, value] of Object.entries(sheetConfigFields(source, role, synced))) {
          assert.ok(allowed[field].includes(value), `${field}=${value}`);
        }
      }
    }
  }
});

const { findDataEnd, trainReorderModel } = await import('../server/reorderModel.mjs');
const dayAfter = (start, n) => new Date(Date.parse(start) + n * 86400000).toISOString().slice(0, 10);
const everyN = (start, gap, count) => Array.from({ length: count }, (_, i) => ({ order_date: dayAfter(start, i * gap), quantity: 10, quantity_unit: 'units' }));

test('old data does not make a regular customer look lost', () => {
  const orders = history(['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01']);
  const p = predictCustomer(orders, { today: '2026-12-10', dataEnd: '2026-08-31' });
  assert.notEqual(p.alertType, 'dormant_winback');
  assert.notEqual(p.alertType, 'overdue');
  assert.ok(p.nextDate > '2026-12-10');
  assert.match(p.reasoning, /data ends on 2026-08-31/);
});

test('a few stray later rows do not move the end of the data', () => {
  const rows = [];
  for (const month of ['04', '05', '06', '07', '08']) for (let i = 0; i < 100; i++) rows.push({ order_date: `2026-${month}-01` });
  rows.push({ order_date: '2026-11-20' });
  assert.equal(findDataEnd(rows, '2026-12-10'), '2026-08-31');
  assert.equal(findDataEnd(everyN('2026-09-01', 3, 30), '2026-12-10'), '2026-11-27');
});

for (const [label, gap] of [['weekly', 7], ['fortnightly', 14], ['monthly', 30], ['quarterly', 91]]) {
  test(`${label} buyers get the next date right`, () => {
    const orders = everyN('2025-01-06', gap, 8);
    const last = orders.at(-1).order_date;
    const p = predictCustomer(orders, { today: dayAfter(last, 1), dataEnd: last });
    assert.equal(p.nextDate, dayAfter(last, gap));
    assert.equal(p.quantity, 10);
  });
}

test('the learned model rates active customers above lapsed ones, for day-level data', () => {
  const customers = new Map();
  // Active customers order every 20-29 days right up to the end of the data; lapsed ones stopped long ago
  for (let i = 0; i < 30; i++) {
    const gap = 20 + (i % 10);
    customers.set(`active${i}`, everyN(dayAfter('2026-09-30', -13 * gap - (i % 7)), gap, 14));
  }
  for (let i = 0; i < 30; i++) customers.set(`lapsed${i}`, everyN(dayAfter('2025-09-01', i % 20), 30, 3));
  const dataEnd = findDataEnd([...customers.values()].flat(), '2026-09-30');
  const model = trainReorderModel(customers, { dataEnd });
  assert.ok(model);
  assert.ok(model.probability(customers.get('active0')) > 0.6);
  assert.ok(model.probability(customers.get('lapsed0')) < 0.2);
});

test('too little data means no learned model rather than a made-up one', () => {
  const customers = new Map([['a', everyN('2026-01-01', 30, 4)]]);
  assert.equal(trainReorderModel(customers, { dataEnd: '2026-04-01' }), null);
});

test('one unusually large order does not inflate the expected quantity', () => {
  const orders = everyN('2026-01-05', 30, 6).map((o, i) => ({ ...o, quantity: i === 2 ? 200 : 10 }));
  const p = predictCustomer(orders, { today: '2026-06-10' });
  assert.ok(p.quantity < 20, String(p.quantity));
});

test('expected quantity follows a customer whose orders have shrunk', () => {
  const orders = everyN('2025-01-05', 30, 14).map((o, i) => ({ ...o, quantity: i < 8 ? 100 : 20 }));
  const p = predictCustomer(orders, { today: '2026-02-10' });
  assert.equal(p.quantity, 20);
});

const { inspectSource, missingColumnIssues } = await import('../server/ingestIssues.mjs');
const { explainError } = await import('../shared/uploadIssues.mjs');
const { heuristicMapping } = await import('../server/ingestUtils.mjs');
const sourceOf = (name, records) => ({ name, records, headers: Object.keys(records[0]) });

test('bad rows in a sales file are reported with the reason and how to fix it', () => {
  const source = sourceOf('sales', [
    { 'Customer Name': 'ABC', 'Order Date': '15/04/2026', Quantity: '10' },
    { 'Customer Name': '', 'Order Date': '16/04/2026', Quantity: '5' },
    { 'Customer Name': 'XYZ', 'Order Date': 'next week', Quantity: '5' },
    { 'Customer Name': 'XYZ', 'Order Date': '', Quantity: 'ten' },
    { 'Customer Name': 'XYZ', 'Order Date': '15/04/2031', Quantity: '4' }
  ]);
  const found = inspectSource({ source, mapping: heuristicMapping(source.headers, source.records), isPivot: false, kind: 'orders', today: '2026-12-11' });
  const titles = found.map((i) => i.title).join(' | ');
  for (const expected of [/1 row skipped: no customer name/, /1 row without an order date/, /1 row with a date we can’t read/, /1 row dated in the future/, /“Quantity” isn’t a number/]) {
    assert.match(titles, expected);
  }
  assert.ok(found.every((i) => i.file === 'sales' && i.reason && i.steps.length));
  assert.match(found.find((i) => /can’t read/.test(i.title)).reason, /row 3 \(“next week”\)/);
});

test('a clean sales file raises nothing', () => {
  const source = sourceOf('sales', ['01', '02', '03', '04'].map((m) => ({ 'Customer Name': 'ABC', 'Order Date': `15/${m}/2026`, Quantity: '10' })));
  assert.deepEqual(inspectSource({ source, mapping: heuristicMapping(source.headers, source.records), isPivot: false, kind: 'orders', today: '2026-12-11' }), []);
});

test('contact list problems and unmatched names are reported', () => {
  const source = sourceOf('contacts', [
    { 'Customer Name': 'ABC Traders', Phone: '9000000000', Email: 'not-an-email' },
    { 'Customer Name': 'New Co', Phone: '', Email: '' }
  ]);
  const found = inspectSource({ source, mapping: heuristicMapping(source.headers, source.records), isPivot: false, kind: 'contacts', knownCustomers: new Set(['abc traders']) });
  const titles = found.map((i) => i.title).join(' | ');
  assert.match(titles, /without a phone or email/);
  assert.match(titles, /email address that looks wrong/);
  assert.match(titles, /1 name on this list/);
});

test('missing columns and server errors become plain instructions', () => {
  const missing = missingColumnIssues({ name: 'x', headers: ['Foo'] }, ['customer_name_col', 'order_date_col']);
  assert.equal(missing.length, 2);
  assert.match(missing[0].reason, /Columns we found: Foo/);
  assert.match(explainError('s', 'Could not read the Google Sheet. Set sharing to "Anyone with the link can view".').title, /can’t open this Google Sheet/);
  assert.match(explainError('s', 'Tab "Jan" not found. Available tabs: Feb, Mar').reason, /Feb, Mar/);
  assert.match(explainError('s', 'The server ran out of time.').title, /took too long/);
  assert.ok(explainError('s', 'something odd').steps.length);
});
