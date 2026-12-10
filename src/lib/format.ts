/** "INR (₹)" -> "INR" */
export function currencyCode(raw?: string): string {
  const match = raw?.trim().match(/\b([A-Za-z]{3})\b/);
  return match ? match[1].toUpperCase() : '';
}

export function formatMoney(amount: number, currency?: string): string {
  const code = currencyCode(currency);
  const locale = code === 'INR' ? 'en-IN' : 'en-US';
  if (!code) return amount.toLocaleString(locale, { maximumFractionDigits: 0 });
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString(locale, { maximumFractionDigits: 0 })}`;
  }
}

export const formatQty = (qty: number) => qty.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function formatDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '—';
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function downloadCsv(filename: string, rows: (string | number | undefined)[][]) {
  const cell = (v: string | number | undefined) => {
    let s = String(v ?? '');
    // Stop spreadsheet apps from running imported text as a formula
    if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
