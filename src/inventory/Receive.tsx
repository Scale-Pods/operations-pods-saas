import React, { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Field, inputClass, KeyType, Settings, ViewProps, wording } from './lib';

type Column = [key: string, label: string, width: string];

/** Only the columns this business uses. Extra fields are kept under "attr:". */
function columnsFor(settings: Settings, keyType: KeyType, trackingLabel: string): Column[] {
  const words = wording(settings);
  const cols: Array<Column | false> = [
    ['sku_code', 'Item code *', 'min-w-[130px]'],
    ['item_name', 'Item name', 'min-w-[160px]'],
    ...settings.custom_fields.map((f): Column => [`attr:${f}`, f, 'min-w-[100px]']),
    keyType !== 'none' && ['tracking_no', keyType === 'serial' ? 'Serial nos. (comma separated) *' : `${trackingLabel} *`, keyType === 'serial' ? 'min-w-[220px]' : 'min-w-[110px]'],
    words.metals && ['sub_no', keyType === 'plate' ? 'Heat no.' : 'Plate no.', 'min-w-[100px]'],
    settings.expiry_mode !== 'off' && ['expiry_date', settings.expiry_mode === 'required' ? 'Expiry *' : 'Expiry', 'min-w-[130px]'],
    ['unit', 'Unit', 'min-w-[80px]'],
    words.metals && ['pieces', 'Pieces', 'min-w-[70px]'],
    ['invoice_qty', 'Invoice qty', 'min-w-[90px]'],
    words.metals && ['theoretical_qty', `${words.theoretical} qty`, 'min-w-[100px]'],
    ['measured_qty', `${words.measured} qty`, 'min-w-[110px]'],
    ['purchase_value', 'Value (no tax)', 'min-w-[110px]'],
    ['charges_value', 'Freight & other', 'min-w-[110px]'],
    ['hsn', 'HSN', 'min-w-[90px]']
  ];
  return cols.filter(Boolean) as Column[];
}

/** Lots are created only from purchases approved in P3. The person checks the lines, then sends them for approval. */
export const Receive: React.FC<ViewProps> = ({ call, notify, refresh, settings, keyTypes, units }) => {
  const [sources, setSources] = useState<any[] | null>(null);
  const [draft, setDraft] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await call('receipt/sources');
    if (res.success) setSources(res.sources);
    else {
      setSources([]);
      notify(false, res.error);
    }
  }, [call, notify]);

  useEffect(() => { load(); }, [load]);

  const setLine = (i: number, key: string, value: string) =>
    setDraft((d: any) => ({
      ...d,
      lines: d.lines.map((l: any, j: number) =>
        j !== i ? l : key.startsWith('attr:') ? { ...l, attributes: { ...l.attributes, [key.slice(5)]: value } } : { ...l, [key]: value }
      )
    }));
  const cell = (line: any, key: string) => (key.startsWith('attr:') ? line.attributes?.[key.slice(5)] : line[key]) ?? '';

  const submit = async () => {
    setBusy(true);
    const res = await call('receipt/create', { runId: draft.runId, vendorName: draft.vendorName, receivedDate: draft.receivedDate, lines: draft.lines });
    setBusy(false);
    if (!res.success) return notify(false, res.error);
    notify(true, 'Sent to the Approvals inbox. Lots are created once it is approved.');
    setDraft(null);
    load();
    refresh();
  };

  if (draft) {
    const columns = columnsFor(settings, draft.keyType, keyTypes[draft.keyType as KeyType]);
    return (
      <Card title={`Receive ${draft.reference}`} hint={draft.keyType === 'none' ? 'These goods are stocked without tracking numbers. Check the quantities and values.' : `Tracked by ${keyTypes[draft.keyType as KeyType]} Check the quantities and values.`}
        action={<button type="button" onClick={() => setDraft(null)} className="btn-ghost text-xs px-3 py-1.5">Back</button>}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Vendor"><input value={draft.vendorName} onChange={(e) => setDraft({ ...draft, vendorName: e.target.value })} className={inputClass} /></Field>
          <Field label="Received on"><input type="date" value={draft.receivedDate || ''} onChange={(e) => setDraft({ ...draft, receivedDate: e.target.value })} className={inputClass} /></Field>
        </div>
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>{columns.map(([k, label]) => <th key={k} className="text-left font-semibold text-slate-400 px-1 py-1">{label}</th>)}<th /></tr>
            </thead>
            <tbody>
              {draft.lines.map((line: any, i: number) => (
                <tr key={i}>
                  {columns.map(([k, label, width]) => (
                    <td key={k} className="px-1 py-1">
                      <input aria-label={`${label} line ${i + 1}`} type={k === 'expiry_date' ? 'date' : 'text'} list={k === 'unit' ? 'p4-units' : undefined} value={cell(line, k)} onChange={(e) => setLine(i, k, e.target.value)} className={`${inputClass} ${width}`} />
                    </td>
                  ))}
                  <td>
                    <button type="button" onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_: any, j: number) => j !== i) })} className="btn-ghost text-xs px-2">Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <datalist id="p4-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setDraft({ ...draft, lines: [...draft.lines, { ...(draft.lines.at(-1) || {}), tracking_no: '', sub_no: '', expiry_date: '', measured_qty: '', invoice_qty: '', theoretical_qty: '', purchase_value: '', charges_value: '', pieces: '' }] })} className="btn-secondary px-3 py-2 rounded-lg text-xs">Add another line</button>
          <button type="button" disabled={busy || !draft.lines.length} onClick={submit} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">Send for approval</button>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Receive stock" hint="Approved P3 purchases that are not yet in stock."
      action={<a href="/p3" className="btn-secondary px-3 py-1.5 rounded-lg text-xs">Open P3 Audit</a>}>
      {sources === null ? (
        <p className="helper-text">Loading…</p>
      ) : sources.length === 0 ? (
        <Empty title="Nothing to receive" text={settings.default_key_type === 'none' ? 'Approve a purchase audit in P3. It will appear here. Stock cannot be added any other way.' : 'Approve a purchase audit in P3 that carries a batch, serial or heat number. It will appear here. Stock cannot be added any other way.'} />
      ) : (
        <ul className="space-y-2">
          {sources.map((s) => (
            <li key={s.runId} className="liquid-glass-card rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">{s.reference}</p>
                <p className="helper-text">{s.vendorName || 'Vendor not read'} · {s.lines.length} line(s) · {s.receivedDate || 'no date'}</p>
              </div>
              <button type="button" onClick={() => setDraft({ ...s })} className="glass-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold">Review & receive</button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
