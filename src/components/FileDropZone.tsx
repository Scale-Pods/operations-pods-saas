import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { UploadCloud, FileSpreadsheet, FileText, CheckCircle2, AlertCircle } from 'lucide-react';
import { SheetConfig } from '../types';

interface FileDropZoneProps {
  onFilesParsed: (newSources: SheetConfig[]) => void;
  defaultType?: 'previous_orders' | 'customer_contacts' | 'custom';
  compact?: boolean;
}

export const FileDropZone: React.FC<FileDropZoneProps> = ({
  onFilesParsed,
  defaultType = 'custom',
  compact = false
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedType, setSelectedType] = useState<'previous_orders' | 'customer_contacts' | 'custom'>(defaultType);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const readAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const parsedSources: SheetConfig[] = [];
    const addedNames: string[] = [];

    for (const file of Array.from(fileList)) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';

      if (ext === 'pdf') {
        if (file.size > 15 * 1024 * 1024) {
          setErrorMsg(`${file.name} exceeds 15 MB limit.`);
          continue;
        }
        const base64 = await readAsBase64(file);
        parsedSources.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: selectedType,
          sourceKind: 'pdf',
          name: file.name.replace(/\.[^.]+$/, ''),
          url: '',
          tabName: 'PDF Document',
          fileName: file.name,
          fileBase64: base64,
          description: `Uploaded PDF document (${(file.size / 1024).toFixed(1)} KB) for Claude AI extraction.`,
          columnDetails: 'Auto-detected by Claude AI from PDF tables and text.',
          rowCount: 1,
          lastSyncedAt: 'Not synced to Supabase yet',
          status: 'pending'
        });
        addedNames.push(file.name);
      } else if (ext === 'json') {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const jsonRows: Record<string, any>[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.data)
          ? parsed.data
          : Array.isArray(parsed?.rows)
          ? parsed.rows
          : [parsed];
        const headers = jsonRows.length > 0 && typeof jsonRows[0] === 'object' ? Object.keys(jsonRows[0]) : [];

        parsedSources.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: selectedType,
          sourceKind: 'csv',
          name: file.name.replace(/\.[^.]+$/, ''),
          url: '',
          tabName: 'JSON',
          fileName: file.name,
          parsedHeaders: headers,
          parsedRows: jsonRows.slice(0, 10000),
          description: `Uploaded JSON file (${jsonRows.length} records detected).`,
          columnDetails: headers.length > 0 ? headers.join(', ') : 'No headers detected',
          rowCount: jsonRows.length,
          lastSyncedAt: 'Not synced to Supabase yet',
          status: 'pending'
        });
        addedNames.push(`${file.name} (${jsonRows.length} rows)`);
      } else if (ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls') {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

        const HEADER_KEYWORDS = /party|customer|client|buyer|account|name|total|date|month|period|qty|quantity|item|product|sku|amount|value|rate|price|order|invoice|phone|email|mobile|rep|sales/i;
        const DATE_HEADER = /^(\d{4}[-/]\d{1,2}([-/]\d{1,2})?|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|[A-Za-z]{3,9}[\s\-/]\d{2,4}|Q[1-4][\s\-/]?\d{2,4})$/i;

        // Read all non-empty sheets in the workbook (up to 5 tabs)
        const tabsToRead = workbook.SheetNames.slice(0, 5);
        for (const sheetTabName of tabsToRead) {
          const worksheet = workbook.Sheets[sheetTabName];
          const matrix = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '', raw: false });
          if (matrix.length === 0) continue;

          let headerRowIdx = 0;
          let bestScore = -1;
          const scanLimit = Math.min(20, matrix.length);
          for (let r = 0; r < scanLimit; r++) {
            const row = matrix[r] || [];
            let score = 0;
            for (const cell of row) {
              const s = String(cell ?? '').trim();
              if (!s || s === '-' || s === '--') continue;
              const strippedNum = s.replace(/,/g, '');
              if (/^-?\d+(\.\d+)?$/.test(strippedNum)) continue;

              score += 1;
              if (DATE_HEADER.test(s)) score += 3;
              if (HEADER_KEYWORDS.test(s)) score += 2;
            }
            if (score > bestScore) {
              bestScore = score;
              headerRowIdx = r;
            }
          }

          const rawHeaderRow = matrix[headerRowIdx] || [];
          const seenHeaders = new Map<string, number>();
          const headers = rawHeaderRow.map((cell, idx) => {
            const base = String(cell ?? '').trim() || `Column_${idx + 1}`;
            const count = seenHeaders.get(base) || 0;
            seenHeaders.set(base, count + 1);
            return count === 0 ? base : `${base}_${count + 1}`;
          });

          const jsonRows: Record<string, any>[] = [];
          for (let r = headerRowIdx + 1; r < matrix.length; r++) {
            const row = matrix[r] || [];
            const hasAnyValue = row.some((cell) => String(cell ?? '').trim() !== '');
            if (!hasAnyValue) continue;
            const obj: Record<string, any> = {};
            headers.forEach((h, idx) => {
              obj[h] = row[idx] !== undefined ? String(row[idx]).trim() : '';
            });
            jsonRows.push(obj);
          }

          if (jsonRows.length === 0) continue;

          const baseName = file.name.replace(/\.[^.]+$/, '');
          const displayName = tabsToRead.length > 1 ? `${baseName} (${sheetTabName})` : baseName;

          parsedSources.push({
            id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: selectedType,
            sourceKind: ext === 'csv' || ext === 'tsv' ? 'csv' : 'excel',
            name: displayName,
            url: '',
            tabName: sheetTabName || 'Sheet1',
            fileName: file.name,
            parsedHeaders: headers,
            parsedRows: jsonRows.slice(0, 10000),
            description: `Uploaded ${ext.toUpperCase()} (${sheetTabName}, ${jsonRows.length} rows, header row ${headerRowIdx + 1}).`,
            columnDetails: headers.length > 0 ? headers.join(', ') : 'No headers detected',
            rowCount: jsonRows.length,
            lastSyncedAt: 'Not synced to Supabase yet',
            status: 'pending'
          });
          addedNames.push(`${file.name}${tabsToRead.length > 1 ? ` [${sheetTabName}]` : ''} (${jsonRows.length} rows)`);
        }
      } else {
        setErrorMsg(`Unsupported file format: .${ext}. Please drop CSV, Excel (.xlsx/.xls), PDF, or JSON files.`);
      }
    }

    if (parsedSources.length > 0) {
      setRecentFiles(addedNames);
      onFilesParsed(parsedSources);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-white flex items-center gap-1.5">
          <UploadCloud className="w-4 h-4 text-cyan-400" />
          <span>Drag &amp; Drop CSV, Excel (.xlsx/.xls), or PDF Files</span>
        </span>
        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="file-dropzone-dataset-type" className="text-slate-400">Dataset Type:</label>
          <select
            id="file-dropzone-dataset-type"
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as any)}
            className="liquid-glass-input min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer"
          >
            <option value="previous_orders">Previous Orders</option>
            <option value="customer_contacts">Customer Contacts</option>
            <option value="custom">Custom / Catalog / Other</option>
          </select>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          processFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center text-center ${
          compact ? 'p-5' : 'p-6'
        } ${
          isDragging
            ? 'border-cyan-400 bg-cyan-500/15 shadow-glass-glow scale-[1.01]'
            : 'border-white/20 bg-white/[0.03] hover:border-cyan-400/50 hover:bg-white/[0.05]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".csv,.tsv,.xlsx,.xls,.pdf,.json"
          className="hidden"
          onChange={(e) => {
            processFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 mb-2">
          <UploadCloud className="w-6 h-6 text-cyan-400" />
        </div>
        <p className="text-xs font-semibold text-white">
          Drop your <span className="text-cyan-300">.CSV</span>, <span className="text-emerald-300">.XLSX / .XLS</span>, or <span className="text-purple-300">.PDF</span> files here, or click to browse
        </p>
        <p className="helper-text mt-1">
          Columns &amp; rows are auto-detected for Excel/CSV; PDFs are parsed directly by Claude AI (max 15 MB)
        </p>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {recentFiles.length > 0 && (
        <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Added: {recentFiles.join(', ')}</span>
        </div>
      )}
    </div>
  );
};
