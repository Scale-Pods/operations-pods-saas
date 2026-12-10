import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { UploadCloud, FileSpreadsheet, FileText, CheckCircle2, AlertCircle } from 'lucide-react';
import { SheetConfig } from '../types';
import { parseWorkbook } from '../../shared/sheetParse.mjs';

const MAX_ROWS = 50000;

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
          parsedRows: jsonRows.slice(0, MAX_ROWS),
          description: `Uploaded JSON file (${jsonRows.length} records detected).`,
          columnDetails: headers.length > 0 ? headers.join(', ') : 'No headers detected',
          rowCount: jsonRows.length,
          lastSyncedAt: 'Not synced to Supabase yet',
          status: 'pending'
        });
        addedNames.push(`${file.name} (${jsonRows.length} rows)`);
      } else if (ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls') {
        const isText = ext === 'csv' || ext === 'tsv';
        const tabs = parseWorkbook(XLSX, isText ? await file.text() : await file.arrayBuffer(), { isText });
        if (tabs.length === 0) {
          setErrorMsg(`${file.name} has no data rows.`);
          continue;
        }

        const baseName = file.name.replace(/\.[^.]+$/, '');
        for (const tab of tabs) {
          const { headers, rows, headerRow } = tab;
          const displayName = tabs.length > 1 ? `${baseName} (${tab.name})` : baseName;
          if (rows.length > MAX_ROWS) {
            setErrorMsg(`${displayName} has ${rows.length.toLocaleString()} rows; only the first ${MAX_ROWS.toLocaleString()} will be imported. Split the file to import the rest.`);
          }

          parsedSources.push({
            id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: selectedType,
            sourceKind: isText ? 'csv' : 'excel',
            name: displayName,
            url: '',
            tabName: isText ? 'Sheet1' : tab.name,
            fileName: file.name,
            parsedHeaders: headers,
            parsedRows: rows.slice(0, MAX_ROWS),
            description: `Uploaded ${ext.toUpperCase()} (${rows.length} rows, ${headers.length} columns, header row ${headerRow + 1}).`,
            columnDetails: headers.join(', '),
            rowCount: rows.length,
            lastSyncedAt: 'Not synced to Supabase yet',
            status: 'pending'
          });
          addedNames.push(`${file.name}${tabs.length > 1 ? ` [${tab.name}]` : ''} (${rows.length} rows)`);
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

      <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>
          <strong>Upload files with a single sheet only.</strong> If your Excel file has several tabs, save the one you need
          as a separate file first. Every tab is imported, so the same sales can be counted twice.
        </span>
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
