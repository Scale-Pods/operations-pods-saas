import React, { useState } from 'react';
import { FileSpreadsheet, ShieldCheck } from 'lucide-react';
import type { AuditGstRecord } from '../types';
import { AuditStatusBadge } from './AuditStatusBadge';
import { RadialProgress, SegmentedStatusBar } from './AuditVisuals';

interface AuditGstViewProps {
  planTier: string;
  onReconcile: (payload: {
    returnType: 'GSTR-2B' | 'GSTR-1';
    filingPeriod: string;
    sourceMethod: 'direct_pull' | 'monthly_upload';
    records: Array<Record<string, unknown>>;
  }) => Promise<{ summary?: { total: number; matched: number; different: number; missing: number }; records?: AuditGstRecord[] } | null>;
}

export const AuditGstView: React.FC<AuditGstViewProps> = ({ planTier, onReconcile }) => {
  const isEnterprise = planTier === 'enterprise';
  const [returnType, setReturnType] = useState<'GSTR-2B' | 'GSTR-1'>('GSTR-2B');
  const [filingPeriod, setFilingPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [sourceMethod, setSourceMethod] = useState<'direct_pull' | 'monthly_upload'>('monthly_upload');
  const [csvInput, setCsvInput] = useState(
    'invoice_number,counterparty_gstin,taxable_value,tax_amount,total_value\nINV-9001,27AABCA1234F1Z5,423729,76271,500000'
  );
  const [result, setResult] = useState<{
    summary?: { total: number; matched: number; different: number; missing: number };
    records?: AuditGstRecord[];
  } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isEnterprise) {
    return (
      <div className="liquid-glass rounded-2xl p-8 text-center space-y-2 border border-indigo-500/20">
        <ShieldCheck className="w-8 h-8 text-cyan-400 mx-auto" />
        <h2 className="text-base font-semibold text-white">GST (India) Reconciliation Requires Enterprise</h2>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Upgrade to Enterprise to reconcile GSTR-2B and GSTR-1 via direct pull (where permitted) or monthly upload with Matched, Different, and Missing statuses.
        </p>
      </div>
    );
  }

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = csvInput.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return;
    const headers = lines[0].split(',').map((h) => h.trim());
    const records = lines.slice(1).map((line) => {
      const cols = line.split(',');
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = (cols[i] || '').trim();
      });
      return obj;
    });

    setBusy(true);
    try {
      const res = await onReconcile({ returnType, filingPeriod, sourceMethod, records });
      if (res) setResult(res);
    } finally {
      setBusy(false);
    }
  };

  const matchPct =
    result?.summary && result.summary.total > 0
      ? (result.summary.matched / result.summary.total) * 100
      : 0;

  return (
    <div className="space-y-5">
      <form onSubmit={handleRun} className="liquid-glass rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">GST Cross-Check (India — GSTR-2B / GSTR-1)</h2>
            <p className="text-xs text-slate-400">Reconcile uploaded or pulled GST return rows against audited invoices.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Return Type</label>
            <select value={returnType} onChange={(e) => setReturnType(e.target.value as 'GSTR-2B' | 'GSTR-1')} className="liquid-glass-input w-full rounded-lg px-2.5 py-2">
              <option value="GSTR-2B">GSTR-2B (Purchase ITC)</option>
              <option value="GSTR-1">GSTR-1 (Outward Sales)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Filing Period</label>
            <input type="month" value={filingPeriod} onChange={(e) => setFilingPeriod(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-2" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Source Method</label>
            <select value={sourceMethod} onChange={(e) => setSourceMethod(e.target.value as 'direct_pull' | 'monthly_upload')} className="liquid-glass-input w-full rounded-lg px-2.5 py-2">
              <option value="monthly_upload">Monthly Upload</option>
              <option value="direct_pull">Direct Pull (where permitted)</option>
            </select>
          </div>
        </div>

        <div className="text-xs">
          <label className="block text-slate-400 mb-1">GST Return Rows (CSV)</label>
          <textarea rows={4} value={csvInput} onChange={(e) => setCsvInput(e.target.value)} className="liquid-glass-input w-full rounded-lg px-3 py-2 font-mono" />
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={busy} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">
            {busy ? 'Reconciling…' : 'Run GST Cross-Check'}
          </button>
        </div>
      </form>

      {result?.summary && (
        <div className="liquid-glass rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <RadialProgress
              percent={matchPct}
              tone={matchPct >= 80 ? 'emerald' : 'amber'}
              label="GST Match Rate"
              sublabel={`${result.summary.matched} of ${result.summary.total} matched`}
            />
            <div className="md:col-span-2">
              <SegmentedStatusBar
                segments={[
                  { key: 'matched', label: 'Matched', count: result.summary.matched, colorClass: 'bg-emerald-500', dotClass: 'bg-emerald-400' },
                  { key: 'different', label: 'Different', count: result.summary.different, colorClass: 'bg-amber-400', dotClass: 'bg-amber-400' },
                  { key: 'missing', label: 'Missing', count: result.summary.missing, colorClass: 'bg-rose-500', dotClass: 'bg-rose-400' }
                ]}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--raised)] text-slate-400 uppercase text-[11px]">
                <tr>
                  <th className="px-3 py-2">Invoice</th>
                  <th className="px-3 py-2">GSTIN</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Discrepancies</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {(result.records || []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono text-white">{r.invoice_number}</td>
                    <td className="px-3 py-2 font-mono text-slate-300">{r.counterparty_gstin}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-200">{r.total_value ?? '—'}</td>
                    <td className="px-3 py-2">
                      <AuditStatusBadge status={r.recon_status === 'matched' ? 'match' : r.recon_status === 'different' ? 'mismatch' : 'missing'} />
                    </td>
                    <td className="px-3 py-2 text-slate-300">{r.discrepancies.join('; ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
