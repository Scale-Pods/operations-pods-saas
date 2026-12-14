import React, { useCallback, useEffect, useState } from 'react';
import { FileUp, Plus, Scissors, Trash2 } from 'lucide-react';
import { Card, Drawer, Field, inputClass, Lot, qty, readBase64, Status, ViewProps, wording } from './lib';

interface Props extends ViewProps {
  lotId: string;
  onClose: () => void;
  onChanged: () => void;
  onOpenLot: (id: string) => void;
}

const MOVE: Record<string, string> = { receipt: 'Received', opening: 'Opening stock', dispatch: 'Dispatched', split_out: 'Moved to new lots', split_in: 'Created by splitting', waste: 'Waste', reversal: 'Dispatch reversed' };
const emptyPart = () => ({ qty: '', pieces: '', note: '' });

export const LotDrawer: React.FC<Props> = ({ lotId, call, notify, money, settings, keyTypes, onClose, onChanged, onOpenLot }) => {
  const words = wording(settings);
  const [data, setData] = useState<any>(null);
  const [note, setNote] = useState('');
  const [certType, setCertType] = useState(settings.cert_types[0] || '');
  const [cutting, setCutting] = useState(false);
  const [consumed, setConsumed] = useState('');
  const [waste, setWaste] = useState('');
  const [override, setOverride] = useState('');
  const [pieces, setPieces] = useState([emptyPart()]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await call('lot', { lotId });
    if (res.success) setData(res);
    else notify(false, res.error);
  }, [call, notify, lotId]);

  useEffect(() => {
    setData(null);
    setCutting(false);
    load();
  }, [load]);

  const act = async (path: string, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    const res = await call(path, body);
    setBusy(false);
    if (!res.success) return notify(false, res.error);
    notify(true, done);
    await load();
    onChanged();
    return true;
  };

  if (!data) return <Drawer title="Lot" onClose={onClose}><p className="helper-text">Loading…</p></Drawer>;
  const lot: Lot = data.lot;
  const used = pieces.reduce((s, p) => s + (Number(p.qty) || 0), 0);
  const gap = (Number(consumed) || 0) - used - (Number(waste) || 0);
  const unbalanced = Math.abs(gap) > (Number(consumed) || 0) * 0.001 + 0.001;
  const identity: Array<[string, React.ReactNode]> = [
    [keyTypes[lot.key_type], lot.tracking_no],
    ...(lot.sub_no ? [['Plate no.', lot.sub_no] as [string, string]] : []),
    ...Object.entries(lot.attributes || {}),
    ['Vendor', lot.vendor_name],
    ['Received', lot.received_date],
    ...(lot.expiry_date ? [['Expiry', `${lot.expiry_date}${lot.expired ? ' (expired)' : ''}`] as [string, string]] : []),
    ['Invoice quantity', qty(lot.invoice_qty, lot.unit)],
    [`${words.theoretical} quantity`, qty(lot.theoretical_qty, lot.unit)],
    [`${words.measured} quantity`, qty(lot.measured_qty, lot.unit)],
    [`Landed cost /${lot.unit}`, money(Number(lot.unit_cost))],
    ['Carrying cost', money(Number(lot.carrying_cost))],
    [`Break-even /${lot.unit}`, money(Number(lot.break_even_per_kg))]
  ];

  return (
    <Drawer title={`${lot.lot_no} · ${lot.item_name}`} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
        <Status value={lot.status} />
        <span>{qty(lot.balance_qty, lot.unit)} of {qty(lot.initial_qty, lot.unit)} left</span>
        <span>· {lot.age_days} days old</span>
        {data.parent && (
          <button type="button" onClick={() => onOpenLot(data.parent.id)} className="text-cyan-300 hover:underline">· cut from {data.parent.lot_no}</button>
        )}
        {lot.status_note && <span>· {lot.status_note}</span>}
      </div>

      <Card title="Identity & quantities">
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          {identity.map(([k, v]) => (
            <div key={k}>
              <dt className="text-slate-400">{k}</dt>
              <dd className="text-white font-semibold break-words">{v || '—'}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {Number(lot.balance_qty) > 0 && (
        <Card title="Actions">
          <Field label="Reason (needed to hold or reserve)">
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="e.g. Waiting for quality check" />
          </Field>
          <div className="flex flex-wrap gap-2 text-xs">
            {lot.status !== 'hold' && <button type="button" disabled={busy || !note.trim()} onClick={() => act('lot/status', { lotId, status: 'hold', note }, 'Lot put on hold.')} className="btn-secondary px-3 py-1.5 rounded-lg">Put on hold</button>}
            {lot.status !== 'reserved' && <button type="button" disabled={busy || !note.trim()} onClick={() => act('lot/status', { lotId, status: 'reserved', note }, 'Lot reserved.')} className="btn-secondary px-3 py-1.5 rounded-lg">Reserve</button>}
            {lot.status !== 'available' && <button type="button" disabled={busy} onClick={() => act('lot/status', { lotId, status: 'available' }, 'Lot released.')} className="btn-secondary px-3 py-1.5 rounded-lg">Make available</button>}
            {settings.splitting && lot.key_type !== 'serial' && (
              <button type="button" onClick={() => setCutting((v) => !v)} className="btn-secondary px-3 py-1.5 rounded-lg flex items-center gap-1.5"><Scissors className="w-3.5 h-3.5" /> {words.split}</button>
            )}
          </div>

          {cutting && (
            <div className="space-y-3 border-t border-[var(--line)] pt-3">
              <p className="helper-text">Enter how much is taken from this lot, the new lots it becomes, and any waste. New lots keep the tracking number, expiry and certificates.</p>
              <div className="grid grid-cols-2 gap-2">
                <Field label={`Quantity taken (${lot.unit})`}><input inputMode="decimal" value={consumed} onChange={(e) => setConsumed(e.target.value)} className={inputClass} /></Field>
                <Field label={`Waste (${lot.unit})`}><input inputMode="decimal" value={waste} onChange={(e) => setWaste(e.target.value)} className={inputClass} /></Field>
              </div>
              {pieces.map((p, i) => (
                <div key={i} className="grid grid-cols-[1fr_80px_1fr_auto] gap-2">
                  {(['qty', 'pieces', 'note'] as const).map((k) => (
                    <input key={k} aria-label={`New lot ${i + 1} ${k}`} placeholder={k === 'qty' ? `Quantity (${lot.unit})` : k === 'pieces' ? 'Pieces' : 'Size / note'} value={p[k]} onChange={(e) => setPieces(pieces.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} className={inputClass} />
                  ))}
                  <button type="button" aria-label="Remove new lot" onClick={() => setPieces(pieces.filter((_, j) => j !== i))} className="btn-ghost p-2"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
              <button type="button" onClick={() => setPieces([...pieces, emptyPart()])} className="btn-ghost text-xs px-2 py-1 flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add new lot</button>
              {lot.status !== 'available' && <Field label="Override reason"><input value={override} onChange={(e) => setOverride(e.target.value)} className={inputClass} /></Field>}
              {Number(consumed) > 0 && unbalanced && <p className="text-xs text-amber-300">{qty(gap, lot.unit)} is not accounted for. New lots plus waste must equal the quantity taken.</p>}
              <button
                type="button"
                disabled={busy || !(Number(consumed) > 0) || unbalanced}
                onClick={async () => {
                  if (await act('split/create', { lotId, consumedQty: consumed, wasteQty: waste, parts: pieces, overrideReason: override }, 'Sent for approval. Stock changes once approved.')) {
                    setCutting(false); setConsumed(''); setWaste(''); setPieces([emptyPart()]);
                  }
                }}
                className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold"
              >
                Send for approval
              </button>
            </div>
          )}
        </Card>
      )}

      <Card title="Certificates" hint="PDF or photo, up to 3 MB.">
        {data.certificates.length === 0 && <p className="helper-text">No certificates attached yet.</p>}
        <ul className="space-y-1 text-xs">
          {data.certificates.map((c: any) => (
            <li key={c.id} className="flex items-center gap-2">
              <span className="badge bg-indigo-500/15 text-cyan-300 border-cyan-500/30">{c.cert_type}</span>
              {c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="text-cyan-300 hover:underline break-all">{c.file_name}</a> : <span className="text-slate-300">{c.file_name}</span>}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Certificate type" value={certType} onChange={(e) => setCertType(e.target.value)} className={`${inputClass} !w-auto`}>
            {settings.cert_types.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="btn-secondary px-3 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5" /> Upload
            <input
              type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 3 * 1024 * 1024) return notify(false, `${file.name} is larger than 3 MB.`);
                act('certificate', { lotId, certType, fileName: file.name, fileBase64: await readBase64(file) }, 'Certificate attached.');
              }}
            />
          </label>
        </div>
      </Card>

      {data.children.length > 0 && (
        <Card title="New lots made from this one">
          <ul className="text-xs space-y-1">
            {data.children.map((c: any) => (
              <li key={c.id} className="flex items-center gap-2 text-slate-300">
                <button type="button" onClick={() => onOpenLot(c.id)} className="text-cyan-300 hover:underline">{c.lot_no}</button>
                {qty(c.balance_qty, c.unit)} {c.attributes?.Note} <Status value={c.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Stock history" hint="Every change, with the document it came from. It cannot be edited.">
        <table className="w-full text-xs text-left">
          <tbody>
            {data.ledger.map((m: any) => (
              <tr key={m.id} className="border-t border-[var(--line)]">
                <td className="py-1.5 pr-2 text-slate-400">{new Date(m.created_at).toLocaleDateString('en-IN')}</td>
                <td className="py-1.5 pr-2 text-white">{MOVE[m.movement] || m.movement}</td>
                <td className={`py-1.5 pr-2 tabular-nums ${Number(m.qty) < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{Number(m.qty) > 0 ? '+' : ''}{qty(m.qty, m.unit)}</td>
                <td className="py-1.5 pr-2 text-slate-300 break-all">{m.source_type.replace(/_/g, ' ')} {m.source_type === 'p3_run' ? '' : m.source_ref}</td>
                <td className="py-1.5 text-slate-400">{m.created_by}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.events.filter((e: any) => e.action !== 'certificate').map((e: any) => (
          <p key={e.id} className="helper-text">{new Date(e.created_at).toLocaleString('en-IN')} · {e.action.replace('status:', 'marked ')} · {e.detail} · {e.actor}</p>
        ))}
      </Card>
    </Drawer>
  );
};
