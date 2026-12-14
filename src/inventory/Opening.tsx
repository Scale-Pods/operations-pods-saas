import React, { useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { Card, inputClass, qty, readBase64, ViewProps, wording } from './lib';

interface Read { rows: any[]; lotCount: number; problems: string[]; problemCount: number; noCost: number; fileName: string }

/** Loads stock the business already holds. Goes through approval, and is closed for good once done. */
export const Opening: React.FC<ViewProps & { onClosed: () => void }> = ({ call, notify, money, refresh, settings, keyTypes, onClosed }) => {
  const [read, setRead] = useState<Read | null>(null);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState('');
  const words = wording(settings);
  const tracked = settings.default_key_type !== 'none';

  const template = () => {
    const headings = [
      'Item code', 'Item name', ...settings.custom_fields,
      ...(tracked ? [keyTypes[settings.default_key_type].replace(/\.$/, '')] : []),
      ...(words.metals ? ['Plate no'] : []),
      ...(settings.expiry_mode !== 'off' ? ['Expiry date'] : []),
      'Quantity', 'Unit', 'Unit cost', 'Received date', 'Vendor'
    ];
    const csv = `﻿${headings.map((h) => `"${h.replace(/"/g, '""')}"`).join(',')}\r\n`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'opening-stock.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const upload = async (file: File) => {
    if (file.size > 3 * 1024 * 1024) return notify(false, `${file.name} is larger than 3 MB. Split it into smaller files.`);
    setBusy('read');
    setRead(null);
    const res = await call('opening/read', { fileName: file.name, fileBase64: await readBase64(file) });
    setBusy('');
    if (!res.success) return notify(false, res.error);
    setRead({ ...res, fileName: file.name });
  };

  const submit = async () => {
    if (!read) return;
    setBusy('send');
    const res = await call('opening/create', { rows: read.rows, fileName: read.fileName });
    setBusy('');
    if (!res.success) return notify(false, res.error);
    notify(true, `Sent to the Approvals inbox. ${res.lots} lot(s) are created once it is approved.`);
    setRead(null);
    refresh();
  };

  const close = async () => {
    setBusy('close');
    const res = await call('opening/close');
    setBusy('');
    if (!res.success) return notify(false, res.error);
    notify(true, 'Opening stock is closed. From now on stock comes in through approved purchases.');
    onClosed();
    refresh();
  };

  return (
    <div className="space-y-5">
      <Card title="1. Fill in your stock list" hint="One row for each lot you hold. Excel or CSV, up to 2,000 rows at a time.">
        <button type="button" onClick={template} className="btn-secondary px-3 py-2 rounded-lg text-xs inline-flex items-center gap-1.5">
          <Download className="w-4 h-4" /> Download the blank template
        </button>
        <p className="helper-text">
          Item code or name and quantity are needed{tracked ? `, plus the ${keyTypes[settings.default_key_type].toLowerCase().replace(/\.$/, '')}` : ''}
          {settings.expiry_mode === 'required' ? ' and the expiry date' : ''}. Add unit cost so stock value is right, and the received date so ageing is right.
          {settings.default_key_type === 'serial' ? ' One serial number per unit; several can share a row, separated by commas.' : ''}
        </p>
      </Card>

      <Card title="2. Upload and check" hint="Nothing is saved until you send it for approval.">
        <label className="btn-secondary px-3 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer">
          <FileUp className="w-4 h-4" /> {busy === 'read' ? 'Reading…' : 'Upload stock list'}
          <input type="file" accept=".csv,.xlsx,.xls" className="sr-only" disabled={!!busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
        </label>

        {read && (
          <div className="space-y-3">
            <p className="text-sm text-white">{read.fileName}: {read.rows.length} row(s), {read.lotCount} lot(s).</p>
            {read.problemCount > 0 && (
              <div role="alert" className="p-3 rounded-xl border bg-rose-500/10 border-rose-500/30 text-rose-300 text-xs space-y-1">
                <p className="font-semibold">{read.problemCount} thing(s) to fix. Correct the file and upload it again.</p>
                <ul>{read.problems.map((m, i) => <li key={i}>{m}</li>)}</ul>
              </div>
            )}
            {read.noCost > 0 && <p className="text-xs text-amber-300">{read.noCost} lot(s) have no cost, so they will count as zero value. This cannot be changed after approval.</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left whitespace-nowrap">
                <thead className="text-slate-400">
                  <tr>{['Item code', 'Item', 'Number', 'Quantity', 'Value', 'Expiry', 'Received', 'Vendor'].map((h) => <th key={h} className="py-1 px-2 font-semibold">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {read.rows.slice(0, 20).map((r, i) => (
                    <tr key={i} className="border-t border-[var(--line)] text-slate-200">
                      <td className="py-1 px-2">{r.sku_code}</td>
                      <td className="py-1 px-2">{r.item_name}</td>
                      <td className="py-1 px-2">{[r.tracking_no, r.sub_no].filter(Boolean).join(' / ') || '—'}</td>
                      <td className="py-1 px-2 tabular-nums">{qty(r.measured_qty, r.unit)}</td>
                      <td className="py-1 px-2 tabular-nums">{r.purchase_value == null ? '—' : money(Number(r.purchase_value))}</td>
                      <td className="py-1 px-2">{r.expiry_date || '—'}</td>
                      <td className="py-1 px-2">{r.received_date || 'today'}</td>
                      <td className="py-1 px-2">{r.vendor_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {read.rows.length > 20 && <p className="helper-text">Showing the first 20 rows.</p>}
            <button type="button" disabled={!!busy || read.problemCount > 0} onClick={submit} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">
              {busy === 'send' ? 'Sending…' : 'Send for approval'}
            </button>
          </div>
        )}
      </Card>

      <Card title="3. Close opening stock" hint="Do this once everything is loaded and approved. It is permanent, and keeps stock from being added without a purchase later.">
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Type CLOSE to confirm" placeholder="Type CLOSE to confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={`${inputClass} !w-56`} />
          <button type="button" disabled={!!busy || confirm.trim().toUpperCase() !== 'CLOSE'} onClick={close} className="btn-secondary px-3 py-2 rounded-lg text-xs">Close opening stock</button>
        </div>
      </Card>
    </div>
  );
};
