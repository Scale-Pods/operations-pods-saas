import React, { useState } from 'react';
import { FileUp, Plus, Trash2 } from 'lucide-react';
import { Card, Field, inputClass, qty, readBase64, ViewProps, wording } from './lib';

interface Line { sku_code: string; description: string; tracking_no: string; sub_no: string; qty: string; unit: string; pieces: string; lot_id: string; lot_label: string }
const emptyLine = (): Line => ({ sku_code: '', description: '', tracking_no: '', sub_no: '', qty: '', unit: '', pieces: '', lot_id: '', lot_label: '' });

/** Upload an outward slip or invoice (or type it), check the lines, then send for approval. */
export const Dispatch: React.FC<ViewProps & { aiReady?: boolean }> = ({ call, notify, refresh, aiReady, settings, keyTypes, units }) => {
  const words = wording(settings);
  const untracked = settings.default_key_type === 'none';
  const trackingLabel = untracked ? 'Number (if any)' : keyTypes[settings.default_key_type];
  const [header, setHeader] = useState({ invoiceNo: '', invoiceDate: '', customer: '' });
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [source, setSource] = useState({ type: 'manual_upload', fileName: '' });
  const [override, setOverride] = useState('');
  const [picker, setPicker] = useState<{ line: number; lots: any[] } | null>(null);
  const [busy, setBusy] = useState('');

  const setLine = (i: number, patch: Partial<Line>) => setLines((all) => all.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const read = async (file: File) => {
    if (file.size > 3 * 1024 * 1024) return notify(false, `${file.name} is larger than 3 MB.`);
    setBusy('read');
    const res = await call('dispatch/read', { fileName: file.name, fileBase64: await readBase64(file) });
    setBusy('');
    if (!res.success) return notify(false, res.error);
    const d = res.document;
    setHeader({ invoiceNo: d.invoice_no || '', invoiceDate: d.invoice_date || '', customer: d.customer || '' });
    setLines(d.lines.length ? d.lines.map((l: any) => ({ ...emptyLine(), ...Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v ?? ''])) })) : [emptyLine()]);
    setSource({ type: res.sourceType, fileName: file.name });
    notify(true, 'Read. Check every line against the document before sending it for approval.');
  };

  const choose = async (i: number) => {
    const l = lines[i];
    const res = await call('lots', { search: l.tracking_no || l.sub_no || l.sku_code || l.description, includeHeld: true, pageSize: 50, sort: 'oldest' });
    if (res.success) setPicker({ line: i, lots: res.lots });
    else notify(false, res.error);
  };

  const submit = async () => {
    setBusy('send');
    const res = await call('dispatch/create', { ...header, lines, overrideReason: override, sourceType: source.type, fileName: source.fileName });
    setBusy('');
    if (!res.success) return notify(false, res.error);
    notify(true, res.stockLines
      ? `Sent for approval: ${res.stockLines} stock line(s)${res.supplyLines ? `, ${res.supplyLines} supply-only` : ''}.`
      : 'Recorded as supply only (nothing matched stock). Approving it will not change stock.');
    setHeader({ invoiceNo: '', invoiceDate: '', customer: '' });
    setLines([emptyLine()]);
    setOverride('');
    setSource({ type: 'manual_upload', fileName: '' });
    refresh();
  };

  return (
    <div className="space-y-5">
      <Card title="1. Upload the document (optional)" hint={aiReady ? 'PDF or photo is read by AI. Excel and CSV are read directly.' : 'Excel and CSV are read directly. Reading PDFs and photos needs the AI key.'}>
        <label className="btn-secondary px-3 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer">
          <FileUp className="w-4 h-4" /> {busy === 'read' ? 'Reading…' : 'Upload outward slip or sales invoice'}
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls" className="sr-only" disabled={!!busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); }} />
        </label>
        {source.fileName && <p className="helper-text">Read from {source.fileName}</p>}
      </Card>

      <Card title="2. Check the lines" hint={untracked ? 'A line naming an item you stock takes stock (earliest expiry first). Anything else is recorded as supply only.' : 'A line with a tracking number takes stock (earliest expiry, then oldest first). A line without one is supply only, unless the item is stocked without numbers.'}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Invoice / slip number *"><input value={header.invoiceNo} onChange={(e) => setHeader({ ...header, invoiceNo: e.target.value })} className={inputClass} /></Field>
          <Field label="Date"><input type="date" value={header.invoiceDate} onChange={(e) => setHeader({ ...header, invoiceDate: e.target.value })} className={inputClass} /></Field>
          <Field label="Customer"><input value={header.customer} onChange={(e) => setHeader({ ...header, customer: e.target.value })} className={inputClass} /></Field>
        </div>

        {lines.map((l, i) => (
          <div key={i} className="liquid-glass-card rounded-xl p-3 space-y-2">
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
              <input aria-label={`Description line ${i + 1}`} placeholder="Item name" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} className={`${inputClass} col-span-2`} />
              <input aria-label={`Item code line ${i + 1}`} placeholder="Item code" value={l.sku_code} onChange={(e) => setLine(i, { sku_code: e.target.value, lot_id: '', lot_label: '' })} className={inputClass} />
              <input aria-label={`Tracking number line ${i + 1}`} placeholder={trackingLabel} value={l.tracking_no} onChange={(e) => setLine(i, { tracking_no: e.target.value, lot_id: '', lot_label: '' })} className={inputClass} />
              {words.metals && <input aria-label={`Plate number line ${i + 1}`} placeholder="Plate no." value={l.sub_no} onChange={(e) => setLine(i, { sub_no: e.target.value, lot_id: '', lot_label: '' })} className={inputClass} />}
              <input aria-label={`Quantity line ${i + 1}`} placeholder="Quantity" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} className={inputClass} />
              <input aria-label={`Unit line ${i + 1}`} placeholder="Unit" list="p4-units" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} className={inputClass} />
              {words.metals && <input aria-label={`Pieces line ${i + 1}`} placeholder="Pieces" inputMode="numeric" value={l.pieces} onChange={(e) => setLine(i, { pieces: e.target.value })} className={inputClass} />}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button type="button" onClick={() => choose(i)} className="btn-ghost px-2 py-1">{l.lot_id ? 'Change lot' : 'Choose a specific lot'}</button>
              <span className="text-slate-300">
                {l.lot_id ? `Lot ${l.lot_label}` : l.tracking_no || l.sub_no ? 'Takes the first matching lot (earliest expiry, then oldest)' : untracked ? 'Takes stock if this item is in stock' : <span className="badge bg-amber-500/15 text-amber-300 border-amber-500/30">No number: supply only unless stocked without numbers</span>}
              </span>
              <button type="button" aria-label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="btn-ghost p-1.5 ml-auto"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
            {picker?.line === i && (
              <ul className="max-h-48 overflow-y-auto rounded-lg border border-[var(--line)] divide-y divide-[var(--line)] text-xs">
                {picker.lots.length === 0 && <li className="p-2 text-slate-400">No lot in stock matches.</li>}
                {picker.lots.map((lot) => (
                  <li key={lot.id}>
                    <button type="button" className="w-full text-left p-2 hover:bg-[var(--raised)] text-slate-200"
                      onClick={() => { setLine(i, { lot_id: lot.id, lot_label: `${lot.lot_no}${lot.expired ? ' (expired)' : lot.status !== 'available' ? ` (${lot.status})` : ''}`, tracking_no: lot.tracking_no, sub_no: lot.sub_no, sku_code: lot.sku_code, unit: l.unit || lot.unit }); setPicker(null); }}>
                      {[lot.lot_no, lot.item_name, lot.tracking_no, lot.sub_no, qty(lot.balance_qty, lot.unit), lot.expiry_date && `expires ${lot.expiry_date}`, lot.expired ? 'expired' : lot.status].filter(Boolean).join(' · ')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        <datalist id="p4-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
        <button type="button" onClick={() => setLines([...lines, emptyLine()])} className="btn-ghost text-xs px-2 py-1 flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add line</button>

        {lines.some((l) => /\((hold|reserved|expired)\)/.test(l.lot_label)) && (
          <Field label="Override reason *" hint="Held, reserved or expired stock can only leave with a reason. It is logged.">
            <input value={override} onChange={(e) => setOverride(e.target.value)} className={inputClass} />
          </Field>
        )}
        <button type="button" disabled={!!busy || !header.invoiceNo.trim() || !lines.length} onClick={submit} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">
          {busy === 'send' ? 'Sending…' : 'Send for approval'}
        </button>
      </Card>
    </div>
  );
};
