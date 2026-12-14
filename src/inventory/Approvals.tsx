import React, { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Entry, inputClass, qty, Status, ViewProps } from './lib';

const TYPE = { receipt: 'Receipt', opening: 'Opening stock', dispatch: 'Dispatch', split: 'Split', reversal: 'Reversal' };
const SOURCE: Record<string, string> = { p3_run: 'P3 purchase audit', opening: 'Opening stock file', tally: 'Tally', manual_upload: 'Manual entry / upload', outward_slip: 'Outward slip (AI read)', split: 'Lot split', reversal: 'Reversal' };

function Details({ entry }: { entry: Entry }) {
  const p = entry.payload || {};
  let rows: string[] = [];
  if (entry.entry_type === 'receipt' || entry.entry_type === 'opening') {
    rows = (p.lines || []).map((l: any) => [l.sku_code, l.tracking_no, l.sub_no, l.expiry_date && `expires ${l.expiry_date}`, `received ${qty(l.measured_qty, l.unit)}`, `invoice ${qty(l.invoice_qty, l.unit)}`].filter(Boolean).join(' · '));
  } else if (entry.entry_type === 'dispatch') {
    rows = [
      ...(p.lines || []).map((l: any) => `− ${qty(l.qty, l.unit)} from ${l.lot_no}${l.tracking_no ? ` (${[l.tracking_no, l.sub_no].filter(Boolean).join(', ')})` : ''}${l.lot_status !== 'available' ? ` · ${l.lot_status}` : ''}`),
      ...(p.supply_lines || []).map((l: any) => `Supply only: ${l.description || l.sku_code || 'item'} ${l.qty ? qty(l.qty, l.unit) : ''} · stock unchanged`)
    ];
  } else if (entry.entry_type === 'split') {
    rows = [`Take ${qty(p.consumed_qty, p.unit)} · waste ${qty(p.waste_qty, p.unit)}`, ...(p.parts || []).map((o: any) => `+ new lot ${qty(o.qty, p.unit)} ${o.note || ''}`)];
  } else {
    rows = ['Puts the dispatched quantity back into the same lots.'];
  }
  return (
    <ul className="text-xs text-slate-300 space-y-0.5">
      {rows.slice(0, 20).map((r, i) => <li key={i}>{r}</li>)}
      {rows.length > 20 && <li className="text-slate-400">and {rows.length - 20} more</li>}
    </ul>
  );
}

export const Approvals: React.FC<ViewProps & { actor: string }> = ({ call, notify, refresh, actor }) => {
  const [history, setHistory] = useState(false);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setEntries(null);
    const res = await call('inbox', { history });
    setEntries(res.success ? res.entries : []);
    if (!res.success) notify(false, res.error);
  }, [call, notify, history]);

  useEffect(() => { load(); }, [load]);

  const act = async (id: string, path: string, body: Record<string, unknown>, done: string) => {
    setBusy(id);
    const res = await call(path, body);
    setBusy('');
    if (!res.success) return notify(false, res.error);
    notify(true, done);
    load();
    refresh();
  };

  return (
    <Card title="Approvals inbox" hint="Nothing changes stock until a person approves it here."
      action={
        <div className="flex gap-1 text-xs">
          {[false, true].map((h) => (
            <button key={String(h)} type="button" aria-pressed={history === h} onClick={() => setHistory(h)} className={`px-3 py-1.5 rounded-lg ${history === h ? 'bg-indigo-500/15 text-cyan-300 font-semibold' : 'text-slate-400'}`}>
              {h ? 'History' : 'Waiting'}
            </button>
          ))}
        </div>
      }>
      {!actor.trim() && !history && <p className="text-xs text-amber-300">Type your name at the top of the page before approving, so the decision is recorded against you.</p>}
      {entries === null ? (
        <p className="helper-text">Loading…</p>
      ) : entries.length === 0 ? (
        <Empty title={history ? 'No decisions yet' : 'Inbox is clear'} text={history ? 'Approved and rejected entries appear here.' : 'Receipts, dispatches and lot splits wait here for approval.'} />
      ) : (
        <ul className="space-y-3">
          {entries.map((e) => (
            <li key={e.id} className="liquid-glass-card rounded-xl p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge bg-indigo-500/15 text-cyan-300 border-cyan-500/30">{TYPE[e.entry_type]}</span>
                <span className="text-sm font-semibold text-white">{e.title}</span>
                {e.flags.includes('supply') && <Status value="reserved" label="Supply only" />}
                {e.flags.includes('part_supply') && <Status value="reserved" label="Part supply" />}
                {e.flags.includes('override') && <Status value="hold" label="Override" />}
                {history && <Status value={e.status} />}
              </div>
              <p className="helper-text">
                Source: {SOURCE[e.source_type] || e.source_type}{e.source_document?.file_name ? ` · ${e.source_document.file_name}` : ''} · by {e.created_by} · {new Date(e.created_at).toLocaleString('en-IN')}
                {history && e.decided_by ? ` · decided by ${e.decided_by}` : ''}
              </p>
              <Details entry={e} />
              {e.override_reason && <p className="text-xs text-rose-300">Override reason: {e.override_reason}</p>}
              {e.status === 'pending' && (
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label="Note" placeholder="Note (optional)" value={notes[e.id] || ''} onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })} className={`${inputClass} !w-64 !py-1.5 text-xs`} />
                  <button type="button" disabled={busy === e.id || !actor.trim()} onClick={() => act(e.id, 'decide', { entryId: e.id, decision: 'approve', note: notes[e.id] }, 'Approved. Stock updated.')} className="glass-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold">Approve</button>
                  <button type="button" disabled={busy === e.id || !actor.trim()} onClick={() => act(e.id, 'decide', { entryId: e.id, decision: 'reject', note: notes[e.id] }, 'Rejected. Stock unchanged.')} className="btn-secondary px-3 py-1.5 rounded-lg text-xs">Reject</button>
                </div>
              )}
              {history && e.status === 'approved' && e.entry_type === 'dispatch' && (
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label="Reason for reversal" placeholder="Reason for reversing" value={notes[e.id] || ''} onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })} className={`${inputClass} !w-64 !py-1.5 text-xs`} />
                  <button type="button" disabled={busy === e.id || !notes[e.id]?.trim()} onClick={() => act(e.id, 'reverse', { entryId: e.id, reason: notes[e.id] }, 'Reversal sent for approval.')} className="btn-secondary px-3 py-1.5 rounded-lg text-xs">Reverse dispatch</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
