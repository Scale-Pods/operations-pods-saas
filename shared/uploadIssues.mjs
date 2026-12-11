/**
 * Upload problems in plain language. Used by the browser (while reading a file) and by the server
 * (while importing it), so every message looks the same: what happened, why, and how to fix it.
 *
 * severity: 'error'   - nothing from this file was imported
 *           'warning' - imported, but part of it was left out or looks wrong
 *           'info'    - imported fine, worth knowing
 */

export const makeIssue = (severity, file, title, reason, steps = []) => ({ severity, file, title, reason, steps });

const UPLOAD_AGAIN = 'Upload the corrected file again.';

/** Problems found in the browser, before anything is sent. */
export const fileIssues = {
  unsupported: (file, ext) =>
    makeIssue('error', file, 'This type of file can’t be read', `It is a ${ext ? `.${ext}` : 'file without an extension'}; only Excel, CSV, PDF and JSON files work.`, [
      'Open the file in Excel or Google Sheets.',
      'Choose File → Save As (or Download) and pick Excel (.xlsx) or CSV.',
      'Upload the new file.'
    ]),
  empty: (file) =>
    makeIssue('error', file, 'This file is empty', 'It has a size of 0 bytes, so there is nothing to read.', [
      'Open the file on your computer and check that your data is in it.',
      'Save it, then upload it again.'
    ]),
  pdfTooLarge: (file, mb) =>
    makeIssue('error', file, 'This PDF is too large', `It is ${mb} MB. The limit is 3 MB.`, [
      'If you have the same data in Excel or CSV, upload that instead (recommended).',
      'Otherwise split the PDF into smaller parts and upload them one by one.'
    ]),
  protected: (file) =>
    makeIssue('error', file, 'This file is password protected', 'We can’t open a file that needs a password.', [
      'Open the file in Excel and enter the password.',
      'Go to File → Info → Protect Workbook → Encrypt with Password, delete the password and save.',
      UPLOAD_AGAIN
    ]),
  unreadable: (file) =>
    makeIssue('error', file, 'We couldn’t open this file', 'The file is damaged, or it isn’t really the type its name says it is.', [
      'Open it on your computer to check that it works.',
      'Save a fresh copy as Excel (.xlsx) or CSV.',
      'Upload the new copy.'
    ]),
  badJson: (file) =>
    makeIssue('error', file, 'This JSON file has a formatting mistake', 'The text inside it isn’t valid JSON.', [
      'Export the file again from the system that created it.',
      'Or save the data as Excel or CSV and upload that.'
    ]),
  noRows: (file) =>
    makeIssue('error', file, 'No data found in this file', 'We found no rows underneath a heading row.', [
      'Make sure the first row has column names, such as Customer Name, Date and Quantity.',
      'Put one record on each row below it.',
      UPLOAD_AGAIN
    ]),
  manyTabs: (file, names) =>
    makeIssue('warning', file, `This file has ${names.length} tabs and all of them were imported`, `Tabs found: ${names.join(', ')}. If two tabs hold the same sales, they are counted twice.`, [
      'If that’s what you wanted, there is nothing to do.',
      'If not, remove this file’s sources under Data sources.',
      'Save only the tab you need as a separate file and upload that.'
    ]),
  tooManyRows: (file, rows, limit) =>
    makeIssue('warning', file, 'Only part of this file was imported', `It has ${rows.toLocaleString('en-US')} rows; the limit is ${limit.toLocaleString('en-US')} per file.`, [
      `Split it into files of up to ${limit.toLocaleString('en-US')} rows, giving each a different name.`,
      'Upload them all.'
    ])
};

/** Turns a server or network error into something a person can act on. */
export function explainError(file, message = '') {
  const text = String(message);
  const has = (pattern) => pattern.test(text);

  if (has(/could not read the google sheet|anyone with the link/i)) {
    return makeIssue('error', file, 'We can’t open this Google Sheet', 'The sheet is private.', [
      'Open the sheet and click Share.',
      'Under General access choose “Anyone with the link” and “Viewer”.',
      'Come back and click Ingest Data again.'
    ]);
  }
  if (has(/invalid google sheet url/i)) {
    return makeIssue('error', file, 'That Google Sheet link isn’t right', 'It doesn’t look like a link to a Google Sheet.', [
      'Open your sheet and copy the whole address from the browser (it starts with https://docs.google.com/spreadsheets/).',
      'Paste it into the source and try again.'
    ]);
  }
  const tab = text.match(/Tab "(.*?)" not found\. Available tabs: (.*)$/i);
  if (tab) {
    return makeIssue('error', file, `There is no tab called “${tab[1]}”`, `The sheet only has these tabs: ${tab[2]}.`, [
      'Edit this source and type one of those tab names exactly.',
      'Click Ingest Data again.'
    ]);
  }
  if (has(/no data rows|no data found/i)) {
    return makeIssue('error', file, 'There is no data to import', 'The sheet is empty, or the file is no longer held in your browser.', [
      'Check that the sheet has column names in the first row and data below.',
      'Upload the file again.'
    ]);
  }
  if (has(/too large|payload|\b413\b/i)) {
    return makeIssue('error', file, 'This file is too large to upload', 'The server only accepts about 4 MB at a time.', [
      'Split the data into smaller files (for example one per year).',
      'Or put it in Google Sheets and connect the link instead.'
    ]);
  }
  if (has(/ran out of time|timeout|\b504\b/i)) {
    return makeIssue('error', file, 'The import took too long', 'The server stopped before it finished.', [
      'Try once more. It is safe: nothing gets counted twice.',
      'If it happens again, split the file into smaller ones.'
    ]);
  }
  if (has(/ANTHROPIC_API_KEY|claude api/i)) {
    return makeIssue('error', file, 'The AI reader isn’t available', 'PDF files need the AI service, and it isn’t set up or didn’t respond.', [
      'Upload the same data as Excel or CSV instead.',
      'Or ask your administrator to check the AI key (ANTHROPIC_API_KEY).'
    ]);
  }
  if (has(/failed to fetch|failed to reach|network/i)) {
    return makeIssue('error', file, 'We couldn’t reach the server', 'Your internet connection dropped, or the server is restarting.', [
      'Check your internet connection.',
      'Wait a minute, then click Ingest Data again.'
    ]);
  }
  if (has(/organization .* not found/i)) {
    return makeIssue('error', file, 'Your organization isn’t set up yet', 'There is nowhere to save the data.', [
      'Open Organizations and create your organization.',
      'Upload the file again.'
    ]);
  }
  return makeIssue('error', file, 'This file couldn’t be imported', 'Something went wrong while saving it.', [
    'Try once more in a few minutes.',
    `If it keeps happening, send this message to support: ${text.slice(0, 200) || 'no details'}`
  ]);
}
