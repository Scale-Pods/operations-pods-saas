import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, FileSpreadsheet, History, ShieldCheck, UploadCloud } from 'lucide-react';
import * as XLSX from 'xlsx';
import type { AuditGstRecord } from '../types';
import { exportGstRecordsCsv } from '../lib/auditExport';
import { AuditStatusBadge, statusTone } from './AuditStatusBadge';
import { RadialProgress, SegmentedStatusBar } from './AuditVisuals';
import { mapGstRowAliases, parseGstJsonPayload, parseGstWorkbook, type ParsedGstResult } from '../../../shared/gstParse.mjs';

interface AuditGstViewProps {
  planTier: string;
  gstConfig?: {
    enabled?: boolean;
    gstin?: string;
    direct_pull_permitted?: boolean;
    monthly_upload_fallback?: boolean;
    gsp_provider?: string;
    gsp_endpoint_url?: string;
  };
  savedHistory: AuditGstRecord[];
  savedPeriods: string[];
  onOpenRun: (runId: string) => void;
  onRefreshHistory: (filters?: { returnType?: string; filingPeriod?: string }) => Promise<void>;
  onDirectPull?: (payload: {
    returnType: 'GSTR-2B' | 'GSTR-1';
    filingPeriod: string;
    gstin?: string;
  }) => Promise<{ summary?: { total: number; matched: number; different: number; missing: number }; records?: AuditGstRecord[] } | null>;
  onReconcile: (payload: {
    returnType: 'GSTR-2B' | 'GSTR-1';
    filingPeriod: string;
    sourceMethod: 'direct_pull' | 'monthly_upload';
    records: Array<Record<string, unknown>>;
  }) => Promise<{ summary?: { total: number; matched: number; different: number; missing: number }; records?: AuditGstRecord[] } | null>;
}

async function parseGstFile(file: File): Promise<ParsedGstResult> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    return parseGstJsonPayload(parsed);
  }

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  return parseGstWorkbook(XLSX, wb);
}

export const AuditGstView: React.FC<AuditGstViewProps> = ({
  planTier,
  gstConfig,
  savedHistory,
  savedPeriods,
  onOpenRun,
  onRefreshHistory,
  onDirectPull,
  onReconcile
}) => {
  const isEnterprise = planTier === 'enterprise';
  const [returnType, setReturnType] = useState<'GSTR-2B' | 'GSTR-1'>('GSTR-2B');
  const [filingPeriod, setFilingPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [sourceMethod, setSourceMethod] = useState<'direct_pull' | 'monthly_upload'>('monthly_upload');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedRecords, setUploadedRecords] = useState<Array<Record<string, unknown>>>([]);
  const [uploadMeta, setUploadMeta] = useState<{ sheetsUsed: string[]; recipientGstin: string }>({
    sheetsUsed: [],
    recipientGstin: '',
  });
  const [parseError, setParseError] = useState('');
  const [csvInput, setCsvInput] = useState(
    'invoice_number,counterparty_gstin,taxable_value,tax_amount,total_value\nINV-9001,27AABCA1234F1Z5,423729,76271,500000'
  );
  const [result, setResult] = useState<{
    summary?: { total: number; matched: number; different: number; missing: number };
    records?: AuditGstRecord[];
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const [histTypeFilter, setHistTypeFilter] = useState<'all' | 'GSTR-2B' | 'GSTR-1'>('all');
  const [histPeriodFilter, setHistPeriodFilter] = useState<string>('all');
  const [histStatusFilter, setHistStatusFilter] = useState<'all' | 'matched' | 'different' | 'missing'>('all');

  const filteredHistory = useMemo(() => {
    return savedHistory.filter((r) => {
      if (histTypeFilter !== 'all' && r.return_type !== histTypeFilter) return false;
      if (histPeriodFilter !== 'all' && r.filing_period !== histPeriodFilter) return false;
      if (histStatusFilter !== 'all' && r.recon_status !== histStatusFilter) return false;
      return true;
    });
  }, [savedHistory, histTypeFilter, histPeriodFilter, histStatusFilter]);

  if (!isEnterprise) {
    return (
      <div className="liquid-glass rounded-2xl p-8 text-center space-y-2 border border-indigo-500/20">
        <ShieldCheck className="w-8 h-8 text-cyan-400 mx-auto" />
        <h2 className="text-base font-semibold text-white">GST (India) Reconciliation Requires Enterprise</h2>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Upgrade to Enterprise to reconcile GSTR-2B and GSTR-1 via monthly upload (.json/.csv/.xlsx) or direct pull (where permitted) with Matched, Different, and Missing statuses.
        </p>
      </div>
    );
  }

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    setParseError('');
    try {
      const parsed = await parseGstFile(file);
      if (parsed.records.length === 0) {
        setParseError('No invoice rows found in uploaded file.');
        return;
      }
      setUploadedFileName(file.name);
      setUploadedRecords(parsed.records);
      setUploadMeta({
        sheetsUsed: parsed.sheetsUsed,
        recipientGstin: parsed.recipientGstin,
      });
      if (parsed.filingPeriod) {
        setFilingPeriod(parsed.filingPeriod);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not parse uploaded GST file.');
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    let records: Array<Record<string, unknown>> = uploadedRecords;

    if (records.length === 0) {
      const lines = csvInput.trim().split(/\r?\n/).filter(Boolean);
      if (lines.length < 2) return;
      const headers = lines[0].split(',').map((h) => h.trim());
      records = lines.slice(1).map((line) => {
        const cols = line.split(',');
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h] = (cols[i] || '').trim();
        });
        return mapGstRowAliases(obj);
      });
    }

    setBusy(true);
    try {
      const res = await onReconcile({ returnType, filingPeriod, sourceMethod, records });
      if (res) {
        setResult(res);
        await onRefreshHistory();
      }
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
            <p className="text-xs text-slate-400">Upload a GSTR-2B / GSTR-1 portal JSON, CSV, or Excel file (or paste CSV) to reconcile against audited P3 invoices.</p>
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

        {sourceMethod === 'direct_pull' && (
          <div className="rounded-xl p-4 border border-[var(--line)] bg-[var(--raised)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-white">
                Direct GST Pull · GSTIN: {gstConfig?.gstin || 'Not configured in Rules & Doc Schema'}
              </p>
              <p className="text-slate-400">
                {gstConfig?.direct_pull_permitted
                  ? 'Uses the platform-managed GSP integration when connected on the server; otherwise use Monthly Upload fallback below.'
                  : 'Direct pull is disabled for this entity. Enable "Permit Direct GST Pull" in Rules & Doc Schema, or use Monthly Upload.'}
              </p>
            </div>
            {onDirectPull && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await onDirectPull({ returnType, filingPeriod, gstin: gstConfig?.gstin });
                    if (res) {
                      setResult(res);
                      await onRefreshHistory();
                    }
                  } finally {
                    setBusy(false);
                  }
                }}
                className="btn-secondary px-4 py-2 rounded-lg text-xs font-semibold shrink-0"
              >
                {busy ? 'Pulling…' : `Pull ${returnType} Live`}
              </button>
            )}
          </div>
        )}

        <div className="space-y-2">
          <label className="flex flex-col items-center justify-center p-4 rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--raised)]/40 cursor-pointer hover:border-emerald-400/50 transition-colors">
            <UploadCloud className="w-5 h-5 text-emerald-400 mb-1" />
            <span className="text-xs font-medium text-white">
              {uploadedFileName
                ? `${uploadedFileName} (${uploadedRecords.length} invoice record(s) ready)`
                : 'Upload GSTR-2B / GSTR-1 file (.json, .csv, .xlsx, .xls)'}
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5">Supports GST portal B2B JSON, CSV, and Excel exports</span>
            <input type="file" accept=".json,.csv,.xlsx,.xls" className="hidden" onChange={(e) => handleFilePick(e.target.files?.[0] || null)} />
          </label>
          {parseError && <p className="text-xs text-rose-300">{parseError}</p>}
          {uploadedRecords.length > 0 && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-300">
              <span>
                Ready to reconcile {uploadedRecords.length} row(s) from {uploadedFileName}
                {uploadMeta.sheetsUsed.length > 0 ? ` — Sheets: ${uploadMeta.sheetsUsed.join(', ')}` : ''}
                {uploadMeta.recipientGstin ? ` — GSTIN: ${uploadMeta.recipientGstin}` : ''}
              </span>
              <button
                type="button"
                onClick={() => {
                  setUploadedFileName('');
                  setUploadedRecords([]);
                  setUploadMeta({ sheetsUsed: [], recipientGstin: '' });
                }}
                className="text-slate-400 hover:text-white underline shrink-0"
              >
                Clear file & use CSV text
              </button>
            </div>
          )}
        </div>

        {uploadedRecords.length === 0 && (
          <div className="text-xs">
            <label className="block text-slate-400 mb-1">Or paste GST Return Rows (CSV)</label>
            <textarea rows={3} value={csvInput} onChange={(e) => setCsvInput(e.target.value)} className="liquid-glass-input w-full rounded-lg px-3 py-2 font-mono" />
          </div>
        )}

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
                  { key: 'missing', label: 'Missing', count: result.summary.missing, colorClass: 'bg-purple-400', dotClass: 'bg-purple-400' }
                ]}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="p3-table min-w-[700px]">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>GSTIN</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Discrepancies</th>
                </tr>
              </thead>
              <tbody>
                {(result.records || []).map((r) => {
                  const gstStatus = r.recon_status === 'matched' ? 'matched' : r.recon_status === 'different' ? 'different' : 'missing';
                  return (
                  <tr key={r.id} data-accent={statusTone(gstStatus)}>
                    <td className="font-mono font-bold text-white">{r.invoice_number}</td>
                    <td className="font-mono text-[#8da5d6]">{r.counterparty_gstin}</td>
                    <td className="tabular-nums text-slate-200">{r.total_value ?? '—'}</td>
                    <td>
                      <AuditStatusBadge status={gstStatus} />
                    </td>
                    <td className="text-xs text-[#8da5d6]">{r.discrepancies.join('; ') || '—'}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Saved Reconciliation History */}
      <div className="liquid-glass rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">Saved GST Reconciliation History</h3>
              <p className="text-[11px] text-slate-400">Stored in org GST ledger across filing periods.</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <select value={histTypeFilter} onChange={(e) => setHistTypeFilter(e.target.value as 'all' | 'GSTR-2B' | 'GSTR-1')} className="liquid-glass-input rounded-lg px-2 py-1.5">
              <option value="all">All returns</option>
              <option value="GSTR-2B">GSTR-2B</option>
              <option value="GSTR-1">GSTR-1</option>
            </select>
            <select value={histPeriodFilter} onChange={(e) => setHistPeriodFilter(e.target.value)} className="liquid-glass-input rounded-lg px-2 py-1.5">
              <option value="all">All periods</option>
              {savedPeriods.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <select value={histStatusFilter} onChange={(e) => setHistStatusFilter(e.target.value as 'all' | 'matched' | 'different' | 'missing')} className="liquid-glass-input rounded-lg px-2 py-1.5">
              <option value="all">All statuses</option>
              <option value="matched">Matched</option>
              <option value="different">Different</option>
              <option value="missing">Missing</option>
            </select>
            <button
              type="button"
              disabled={filteredHistory.length === 0}
              onClick={() => exportGstRecordsCsv(filteredHistory)}
              className="btn-secondary px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">No saved GST reconciliation records yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="p3-table min-w-[820px]">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Return</th>
                  <th>Invoice</th>
                  <th>GSTIN</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Discrepancies</th>
                  <th>Audit Run</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.map((r) => {
                  const gstStatus = r.recon_status === 'matched' ? 'matched' : r.recon_status === 'different' ? 'different' : 'missing';
                  return (
                  <tr key={r.id} data-accent={statusTone(gstStatus)}>
                    <td className="font-mono text-xs text-[#8da5d6]">{r.filing_period}</td>
                    <td className="text-xs font-semibold text-white">{r.return_type}</td>
                    <td className="font-mono font-bold text-white">{r.invoice_number}</td>
                    <td className="font-mono text-xs text-[#8da5d6]">{r.counterparty_gstin || '—'}</td>
                    <td className="tabular-nums text-xs text-slate-200">{r.total_value ?? '—'}</td>
                    <td>
                      <AuditStatusBadge status={gstStatus} />
                    </td>
                    <td className="text-xs text-[#8da5d6]">{(r.discrepancies || []).join('; ') || '—'}</td>
                    <td>
                      {r.audit_run_id ? (
                        <button
                          type="button"
                          onClick={() => onOpenRun(r.audit_run_id!)}
                          className="text-[#8db4ff] hover:text-white inline-flex items-center gap-1 text-xs font-semibold"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="text-[#5b76aa]">—</span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
