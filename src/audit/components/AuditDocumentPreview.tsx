import React, { useState } from 'react';
import { ExternalLink, FileSpreadsheet, FileText, Maximize2, X } from 'lucide-react';

interface AuditDocumentPreviewProps {
  fileName: string;
  mimeType?: string;
  previewUrl?: string;
  sheetRows?: Array<Record<string, unknown>>;
  compactHeightClass?: string;
}

export function detectPreviewKind(fileName = '', mimeType = ''): 'pdf' | 'image' | 'sheet' | 'other' {
  const name = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name)) return 'image';
  if (mime.includes('spreadsheet') || mime.includes('excel') || mime.includes('csv') || /\.(csv|xlsx|xls)$/i.test(name)) {
    return 'sheet';
  }
  return 'other';
}

export const AuditDocumentPreview: React.FC<AuditDocumentPreviewProps> = ({
  fileName,
  mimeType = '',
  previewUrl = '',
  sheetRows,
  compactHeightClass = 'h-56'
}) => {
  const [expanded, setExpanded] = useState(false);
  const kind = detectPreviewKind(fileName, mimeType);
  const rows = Array.isArray(sheetRows) ? sheetRows : [];
  const columns = rows.length > 0 ? Object.keys(rows[0]).slice(0, 8) : [];

  const renderContent = (tall: boolean) => {
    if (kind === 'image' && previewUrl) {
      return (
        <div className={`w-full ${tall ? 'max-h-[75vh]' : compactHeightClass} flex items-center justify-center bg-slate-950/60 overflow-hidden rounded-lg`}>
          <img src={previewUrl} alt={fileName} className="max-w-full max-h-full object-contain" />
        </div>
      );
    }

    if (kind === 'pdf' && previewUrl) {
      return (
        <iframe
          src={previewUrl}
          title={fileName}
          className={`w-full ${tall ? 'h-[75vh]' : compactHeightClass} rounded-lg border border-[var(--line)] bg-white`}
        />
      );
    }

    if (kind === 'sheet' && rows.length > 0 && columns.length > 0) {
      const slice = rows.slice(0, tall ? 40 : 8);
      return (
        <div className={`w-full ${tall ? 'max-h-[70vh]' : 'max-h-52'} overflow-auto rounded-lg border border-[var(--line)] bg-slate-950/60`}>
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[var(--raised)] text-slate-300 sticky top-0">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] text-slate-300">
              {slice.map((row, idx) => (
                <tr key={idx}>
                  {columns.map((c) => (
                    <td key={c} className="px-2.5 py-1 whitespace-nowrap font-mono">
                      {row[c] !== undefined && row[c] !== null ? String(row[c]) : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    return (
      <div className="p-4 rounded-lg bg-[var(--raised)] border border-[var(--line)] flex items-center gap-2 text-xs text-slate-300">
        {kind === 'sheet' ? <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> : <FileText className="w-4 h-4 text-cyan-400" />}
        <span className="truncate">{fileName}</span>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
        <span className="font-medium truncate">Preview: {fileName}</span>
        <div className="flex items-center gap-2 shrink-0">
          {previewUrl && (
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
            >
              <ExternalLink className="w-3 h-3" /> Open
            </a>
          )}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/20 text-cyan-300 hover:bg-indigo-500/30"
          >
            <Maximize2 className="w-3 h-3" /> Enlarge
          </button>
        </div>
      </div>

      {renderContent(false)}

      {expanded && (
        <div className="fixed inset-0 !m-0 z-[70] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="liquid-glass w-full max-w-5xl rounded-2xl border border-[var(--line-strong)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] pb-2">
              <span className="text-sm font-semibold text-white truncate">{fileName}</span>
              <div className="flex items-center gap-3">
                {previewUrl && (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary px-3 py-1 rounded-lg text-xs inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open in Tab
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="p-1.5 rounded-lg bg-[var(--raised)] text-slate-300 hover:text-white"
                  aria-label="Close document preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {renderContent(true)}
          </div>
        </div>
      )}
    </div>
  );
};
