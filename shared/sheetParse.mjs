/**
 * Spreadsheet parsing shared by the browser upload (FileDropZone) and the server
 * Google Sheets fetch, so both read a workbook exactly the same way.
 *
 * The XLSX library is passed in by the caller.
 */

const HEADER_KEYWORDS =
  /party|customer|client|buyer|account|name|total|date|month|period|qty|quantity|item|product|sku|amount|value|rate|price|order|invoice|phone|email|mobile|rep|sales|city|address|unit|code|gst|status|remark/i;
const PERIOD_HEADER =
  /^(\d{4}[-/]\d{1,2}([-/]\d{1,2})?|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|[A-Za-z]{3,9}[\s\-/']{1,2}\d{2,4}|Q[1-4][\s\-/]?\d{2,4})$/i;

const pad = (n) => String(n).padStart(2, '0');

/** Cell -> string. Real date cells become YYYY-MM-DD regardless of display format or timezone. */
function cellToString(XLSX, cell) {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n') {
    if (cell.z && XLSX.SSF.is_date(cell.z)) {
      const d = XLSX.SSF.parse_date_code(cell.v);
      if (d && d.y >= 1900) return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
    }
    // Full precision, no thousands separators or rounding from the display format
    return String(Number(cell.v.toPrecision(15)));
  }
  if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE';
  if (cell.t === 'e') return '';
  return String(cell.v).trim();
}

function sheetToMatrix(XLSX, worksheet) {
  if (!worksheet || !worksheet['!ref']) return [];
  const range = XLSX.utils.decode_range(worksheet['!ref']);
  const matrix = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      row.push(cellToString(XLSX, worksheet[XLSX.utils.encode_cell({ r, c })]));
    }
    matrix.push(row);
  }
  return matrix;
}

function findHeaderRow(matrix) {
  let best = 0;
  let bestScore = -1;
  for (let r = 0; r < Math.min(20, matrix.length); r++) {
    let score = 0;
    for (const s of matrix[r]) {
      if (!s || s === '-' || s === '--') continue;
      if (PERIOD_HEADER.test(s)) {
        // A real date cell was converted to YYYY-MM-DD; month columns are legitimate headers
        score += 2;
        continue;
      }
      if (/^-?[\d,]+(\.\d+)?$/.test(s)) continue;
      score += 1;
      // Header labels are short; long sentences are titles or data
      if (s.length <= 40 && HEADER_KEYWORDS.test(s)) score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

/** Matrix of strings -> { headers, rows }. Every column that holds a header or any data is kept. */
export function matrixToTable(matrix) {
  if (matrix.length === 0) return { headers: [], rows: [], headerRow: 0 };
  const headerRow = findHeaderRow(matrix);
  const body = matrix.slice(headerRow + 1).filter((row) => row.some((v) => v !== ''));
  const width = Math.max(matrix[headerRow].length, ...body.map((r) => r.length), 0);

  const keep = [];
  for (let c = 0; c < width; c++) {
    if (matrix[headerRow][c] || body.some((r) => r[c])) keep.push(c);
  }

  const used = new Set();
  const headers = keep.map((c) => {
    const base = String(matrix[headerRow][c] || '').replace(/\s+/g, ' ').trim() || `Column_${c + 1}`;
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
    used.add(name);
    return name;
  });

  const rows = body.map((row) => {
    const obj = {};
    keep.forEach((c, i) => {
      obj[headers[i]] = row[c] ?? '';
    });
    return obj;
  });

  return { headers, rows, headerRow };
}

/** Read every non-empty tab of a workbook. */
export function parseWorkbook(XLSX, data, { isText = false } = {}) {
  const workbook = XLSX.read(data, {
    type: isText ? 'string' : 'array',
    cellNF: true,
    // CSV/TSV: keep the original text (no guessing of dates, no lost leading zeros)
    raw: isText
  });
  const tabs = [];
  for (const name of workbook.SheetNames) {
    const table = matrixToTable(sheetToMatrix(XLSX, workbook.Sheets[name]));
    if (table.rows.length > 0) tabs.push({ name, ...table });
  }
  return tabs;
}
