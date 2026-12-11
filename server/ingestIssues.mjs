/** Looks through an uploaded sheet for missing or badly formatted data and explains each problem. */
import { makeIssue } from '../shared/uploadIssues.mjs';
import { toNumber, normalizeDate, detectDayFirst, customerKey, isSummaryName } from './ingestUtils.mjs';

const cell = (row, col) => (col ? String(row[col] ?? '').trim() : '');
const blank = (v) => v === '' || v === '-' || v === '--';
const rows = (n) => `${n.toLocaleString('en-US')} row${n === 1 ? '' : 's'}`;

/** "row 5: 31/13/2026, row 9: soon" - a few examples so the person can find them. */
const examples = (found) =>
  found
    .slice(0, 3)
    .map((f) => `row ${f.row}${f.value ? ` (“${f.value.slice(0, 30)}”)` : ''}`)
    .join(', ');

const columnList = (headers) => `Columns we found: ${headers.slice(0, 12).join(', ')}${headers.length > 12 ? ', …' : ''}.`;

/** The sheet should hold orders but a column we cannot do without is missing. */
export function missingColumnIssues(source, missing) {
  return missing.map((field) => {
    if (field === 'customer_name_col') {
      return makeIssue('error', source.name, 'We couldn’t find the customer name column', `Without it we don’t know who placed each order. ${columnList(source.headers)}`, [
        'Add a column headed “Customer Name” with the customer on every row.',
        'Make sure the column names are in one row at the top of the sheet.',
        'Upload the file again.'
      ]);
    }
    return makeIssue('error', source.name, 'We couldn’t find any order dates', `Without dates we can’t work out when a customer will order again. ${columnList(source.headers)}`, [
      'Add a column headed “Order Date” (for example 15/04/2026), or one column per month headed like “Apr-26”, “May-26”.',
      'If this is a contact list and not sales data, set “Dataset Type” to Customer Contacts.',
      'Upload the file again.'
    ]);
  });
}

/**
 * @param kind 'orders' | 'contacts' | 'reference'
 * @param knownCustomers keys of customers that existed before this file
 */
export function inspectSource({ source, mapping, isPivot, kind, knownCustomers = new Set(), today }) {
  const { name, records, headers } = source;
  const issues = [];
  const add = (...args) => issues.push(makeIssue(args[0], name, ...args.slice(1)));
  const todayIso = today || new Date().toISOString().slice(0, 10);

  if (kind === 'reference') {
    add('info', 'Saved as extra information, not used for predictions', `We didn’t recognise sales or contact details in it. ${columnList(headers)}`, [
      'If it is only a product list or notes, there is nothing to do.',
      'If it is sales data, make sure it has Customer Name, Order Date and Quantity columns, then upload it again.'
    ]);
    return issues;
  }

  const noName = [];
  records.forEach((row, i) => {
    const who = cell(row, mapping.customer_name_col) || cell(row, mapping.contact_person_col) || cell(row, mapping.phone_col) || cell(row, mapping.email_col);
    if (mapping.customer_name_col && !who) noName.push({ row: i + 1, value: '' });
  });
  if (noName.length) {
    add('warning', `${rows(noName.length)} skipped: no customer name`, `The “${mapping.customer_name_col}” cell is empty on ${examples(noName)}.`, [
      'Fill in the customer name on those rows.',
      'Upload the file again.'
    ]);
  }

  if (kind === 'contacts') {
    if (!mapping.phone_col && !mapping.email_col) {
      add('warning', 'No phone numbers or email addresses found', `You won’t be able to contact these customers. ${columnList(headers)}`, [
        'Add a “Phone” or “Email” column.',
        'Upload the file again.'
      ]);
    } else {
      const unreachable = [];
      const badEmail = [];
      records.forEach((row, i) => {
        const phone = cell(row, mapping.phone_col);
        const email = cell(row, mapping.email_col);
        if (blank(phone) && blank(email)) unreachable.push({ row: i + 1, value: cell(row, mapping.customer_name_col) });
        if (!blank(email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+/.test(email)) badEmail.push({ row: i + 1, value: email });
      });
      if (unreachable.length) {
        add('warning', `${rows(unreachable.length)} without a phone or email`, `For example ${examples(unreachable)}.`, [
          'Add a phone number or email for these customers.',
          'Upload the file again.'
        ]);
      }
      if (badEmail.length) {
        add('warning', `${rows(badEmail.length)} with an email address that looks wrong`, `For example ${examples(badEmail)}.`, [
          'Correct them so they look like name@company.com.',
          'Upload the file again.'
        ]);
      }
    }
    if (knownCustomers.size > 0 && mapping.customer_name_col) {
      const unknown = records
        .map((row, i) => ({ row: i + 1, value: cell(row, mapping.customer_name_col) }))
        .filter((r) => r.value && !isSummaryName(r.value) && !knownCustomers.has(customerKey(r.value)));
      if (unknown.length) {
        add('info', `${unknown.length.toLocaleString('en-US')} name${unknown.length === 1 ? '' : 's'} on this list don’t match any customer you already have`, `For example ${examples(unknown)}. They were added as new customers.`, [
          'If they really are new customers, there is nothing to do.',
          'If not, spell each name exactly as it appears in your sales file and upload again.'
        ]);
      }
    }
    return issues;
  }

  // Orders
  const dates = [];
  if (isPivot) {
    dates.push(...mapping.pivot_periods.map((p) => normalizeDate(p.col) || normalizeDate(p.date)).filter(Boolean));
  } else if (mapping.order_date_col) {
    const dayFirst = detectDayFirst(records.map((r) => r[mapping.order_date_col]));
    const empty = [];
    const unreadable = [];
    const future = [];
    records.forEach((row, i) => {
      const raw = cell(row, mapping.order_date_col);
      const date = normalizeDate(raw, { dayFirst });
      if (blank(raw)) empty.push({ row: i + 1, value: cell(row, mapping.customer_name_col) });
      else if (!date) unreadable.push({ row: i + 1, value: raw });
      else {
        dates.push(date);
        if (date > todayIso) future.push({ row: i + 1, value: raw });
      }
    });
    if (empty.length) {
      add('warning', `${rows(empty.length)} without an order date`, `For example ${examples(empty)}. They are left out of predictions.`, [
        `Fill in the “${mapping.order_date_col}” column on those rows.`,
        'Upload the file again.'
      ]);
    }
    if (unreadable.length) {
      add('warning', `${rows(unreadable.length)} with a date we can’t read`, `Found in “${mapping.order_date_col}” on ${examples(unreadable)}. They are left out of predictions.`, [
        'Write dates like 15/04/2026 or 15-Apr-2026.',
        'In Excel, select the column and set its format to Date.',
        'Upload the file again.'
      ]);
    }
    if (future.length) {
      add('warning', `${rows(future.length)} dated in the future`, `For example ${examples(future)}. This is usually a typing mistake in the year or month.`, [
        'Correct those dates.',
        'Upload the file again.'
      ]);
    }
  }

  if (!isPivot) {
    if (!mapping.quantity_col && !mapping.total_amount_col) {
      add('warning', 'No quantity or amount column found', `We can predict when customers will order, but not how much. ${columnList(headers)}`, [
        'Add a column headed “Quantity” (and “Amount” if you want money forecasts).',
        'Upload the file again.'
      ]);
    } else {
      const col = mapping.quantity_col || mapping.total_amount_col;
      const notNumber = records
        .map((row, i) => ({ row: i + 1, value: cell(row, col) }))
        .filter((r) => !blank(r.value) && toNumber(r.value) === null);
      if (notNumber.length) {
        add('warning', `${rows(notNumber.length)} where “${col}” isn’t a number`, `For example ${examples(notNumber)}.`, [
          `Type only numbers in the “${col}” column.`,
          'Upload the file again.'
        ]);
      }
    }
  }

  const months = new Set(dates.map((d) => d.slice(0, 7)));
  if (months.size > 0 && months.size < 3) {
    add('info', 'Very little history in this file', `It covers only ${months.size} month${months.size === 1 ? '' : 's'}, so predictions will be rough.`, [
      'Upload older sales too. Six months or more works much better.'
    ]);
  }

  return issues;
}
