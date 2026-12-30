import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Loader2, X } from 'lucide-react';
import {
  extractHeadersFromRow,
  getDataRows,
  getImportFields,
  suggestColumnMapping,
  type MasterSheetPreview
} from '../lib/auditMasterImport';

interface AuditMasterImportModalProps {
  preview: MasterSheetPreview;
  busy: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: (args: {
    dataRows: Array<Record<string, string>>;
    mapping: Record<string, string>;
  }) => Promise<void>;
}

export const AuditMasterImportModal: React.FC<AuditMasterImportModalProps> = ({
  preview,
  busy,
  error,
  onCancel,
  onConfirm
}) => {
  const fields = useMemo(() => getImportFields(preview.kind), [preview.kind]);
  const [selectedSheet, setSelectedSheet] = useState(preview.selectedSheet);
  const initialTab = preview.tabs[preview.selectedSheet];
  const [headerRowIndex, setHeaderRowIndex] = useState(initialTab.headerRowIndex);
  const [mapping, setMapping] = useState<Record<string, string>>(initialTab.suggestedMapping);

  const activeTab = preview.tabs[selectedSheet];
  const headers = useMemo(
    () => extractHeadersFromRow(activeTab.matrix[headerRowIndex] || []),
    [activeTab.matrix, headerRowIndex]
  );
  const dataRows = useMemo(
    () => getDataRows(activeTab.matrix, headerRowIndex, headers),
    [activeTab.matrix, headerRowIndex, headers]
  );

  const handleSheetChange = (nextSheet: string) => {
    const tab = preview.tabs[nextSheet];
    setSelectedSheet(nextSheet);
    setHeaderRowIndex(tab.headerRowIndex);
    setMapping(tab.suggestedMapping);
  };

  const handleHeaderRowChange = (nextIdx: number) => {
    setHeaderRowIndex(nextIdx);
    const nextHeaders = extractHeadersFromRow(activeTab.matrix[nextIdx] || []);
    setMapping(suggestColumnMapping(nextHeaders, preview.kind));
  };

  const hasRequiredMapping =
    preview.kind === 'parties'
      ? Boolean(mapping.canonical_name || mapping.tax_id)
      : Boolean(mapping.item_code || mapping.canonical_name);

  const previewFields = fields.filter((f) => Boolean(mapping[f.key]));
  const maxHeaderRowOptions = Math.min(activeTab.matrix.length, 15);
  const sampleRows = dataRows.slice(0, 5);

  return (
    <div className="fixed inset-0 !m-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="liquid-glass rounded-2xl border border-[var(--line)] w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--line)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">
                Map & Preview {preview.kind === 'parties' ? 'Parties / Vendors' : 'Items & Rate Bounds'}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {preview.fileName} · {dataRows.length} data row{dataRows.length === 1 ? '' : 's'} detected
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="text-slate-400 hover:text-white p-1 rounded"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Sheet Tab & Header Row controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[var(--raised)] border border-[var(--line)]">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Sheet Tab</label>
              <select
                value={selectedSheet}
                onChange={(e) => handleSheetChange(e.target.value)}
                disabled={preview.sheetNames.length <= 1}
                className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5 text-xs"
              >
                {preview.sheetNames.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Header Row <span className="text-slate-500">(auto-detected Row {activeTab.headerRowIndex + 1})</span>
              </label>
              <select
                value={headerRowIndex}
                onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5 text-xs"
              >
                {Array.from({ length: maxHeaderRowOptions }).map((_, idx) => {
                  const previewLabel = (activeTab.matrix[idx] || [])
                    .map((c) => String(c ?? '').trim())
                    .filter(Boolean)
                    .slice(0, 4)
                    .join(' | ');
                  return (
                    <option key={idx} value={idx}>
                      Row {idx + 1}
                      {previewLabel ? ` — ${previewLabel.slice(0, 48)}` : ' (empty)'}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Column mapping grid */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-white">Column Mapping</p>
              <span className="text-[11px] text-slate-400">
                {preview.kind === 'parties'
                  ? 'Map at least Party Name or GSTIN'
                  : 'Map at least SKU / Item Code or Item Name'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {fields.map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="block text-[11px] text-slate-300">
                    {field.label}
                    {field.hint && <span className="text-cyan-400 ml-1">*</span>}
                  </label>
                  <select
                    value={mapping[field.key] || ''}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value
                      }))
                    }
                    className="liquid-glass-input w-full rounded-lg px-2 py-1.5 text-[11px]"
                  >
                    <option value="">— Ignore —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Live mapped preview table */}
          <div className="space-y-2">
            <p className="font-semibold text-white">
              Preview (first {sampleRows.length} of {dataRows.length} rows)
            </p>
            {previewFields.length === 0 || sampleRows.length === 0 ? (
              <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-[11px]">
                No mapped rows to preview. Try changing the <strong>Header Row</strong> or mapping columns above.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--line)]">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[var(--raised)] text-slate-300">
                    <tr>
                      {previewFields.map((f) => (
                        <th key={f.key} className="px-2.5 py-2 border-b border-[var(--line)] whitespace-nowrap font-semibold">
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sampleRows.map((row, idx) => (
                      <tr key={idx} className="border-b border-[var(--line)] last:border-b-0">
                        {previewFields.map((f) => (
                          <td key={f.key} className="px-2.5 py-1.5 text-slate-200 max-w-[180px] truncate">
                            {row[mapping[f.key]] || <span className="text-slate-500">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--line)] bg-[var(--raised)]/60">
          <div className="text-[11px] text-slate-400">
            {error ? (
              <span className="text-rose-300">{error}</span>
            ) : !hasRequiredMapping ? (
              <span className="text-rose-300">
                {preview.kind === 'parties'
                  ? 'Select a column for Party / Vendor Name or GSTIN to continue.'
                  : 'Select a column for SKU / Item Code or Item Name to continue.'}
              </span>
            ) : (
              <span>Existing matches are updated automatically (no duplicates).</span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" disabled={busy} onClick={onCancel} className="btn-ghost px-3 py-1.5 rounded-lg text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !hasRequiredMapping || dataRows.length === 0}
              onClick={() => onConfirm({ dataRows, mapping })}
              className="glass-btn-primary px-4 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              {busy ? 'Importing…' : `Import ${dataRows.length} Row${dataRows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
