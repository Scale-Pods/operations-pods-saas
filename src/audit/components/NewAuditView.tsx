import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileText,
  FileUp,
  Lock,
  MessageSquare,
  PackageCheck,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Trash2,
  UploadCloud,
  X
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { AuditDocumentType, AuditFlowType, AuditProfile } from '../types';
import {
  fetchWhatsappInbox,
  type WhatsappAttachmentItem,
  type WhatsappMessageLogItem
} from '../lib/auditWhatsappApi';
import { AuditDocumentPreview } from './AuditDocumentPreview';
import { RadialProgress } from './AuditVisuals';

interface DraftDocument {
  localId: string;
  doc_type: string;
  source_mode: 'manual' | 'ocr' | 'sheet';
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
  storage_path?: string;
  rawFile?: File;
  pageCountHint?: number;
  previewUrl?: string;
  previewRows?: Array<Record<string, unknown>>;
  rawText?: string;
  fields: Record<string, string>;
  customFields: Record<string, string>;
}

interface NewAuditViewProps {
  orgId?: string;
  orgSlug?: string;
  flowType: AuditFlowType;
  profile: AuditProfile;
  documentTypes: AuditDocumentType[];
  suggestedRefKey?: string;
  externalError?: string;
  onClearExternalError?: () => void;
  onGetDocumentUrl?: (storagePath: string) => Promise<string | null>;
  onUpgradeEnterprise: () => Promise<void>;
  onSubmitAudit: (payload: {
    auditType: AuditFlowType;
    sourceMode: 'ocr' | 'manual' | 'sheet';
    referenceKey: string;
    documents: Array<Record<string, unknown>>;
  }) => void;
}

const STANDARD_INPUTS: Array<{ key: string; label: string; placeholder: string; flows?: 'purchase' | 'sales' }> = [
  { key: 'doc_number', label: 'Document Number', placeholder: 'e.g. INV-1024 / PO-88' },
  { key: 'doc_date', label: 'Date', placeholder: '2026-05-24 or 24-May-26' },
  { key: 'invoice_number', label: 'Linked Invoice No.', placeholder: 'If EWB / LR / GRN', flows: 'purchase' },
  { key: 'so_number', label: 'Linked SO / Order No.', placeholder: 'SO reference', flows: 'sales' },
  { key: 'party_name', label: 'Party Name', placeholder: 'Supplier or Customer legal name' },
  { key: 'party_tax_id', label: 'Tax ID / GSTIN', placeholder: 'e.g. 27AABCA1234F1Z5' },
  { key: 'traceability_key', label: 'Batch / Lot / Heat Key', placeholder: 'e.g. BATCH-778' },
  { key: 'classification_code', label: 'HSN / Class Code', placeholder: 'e.g. 721420' },
  { key: 'product_description', label: 'Product / Description', placeholder: 'Item description' },
  { key: 'quantity', label: 'Quantity', placeholder: 'e.g. 10000' },
  { key: 'uom', label: 'Unit (UOM)', placeholder: 'KG, MT, PCS, L' },
  { key: 'weight', label: 'Weight', placeholder: 'Optional weight' },
  { key: 'unit_rate', label: 'Unit Rate', placeholder: 'e.g. 50' },
  { key: 'total_amount', label: 'Total Amount', placeholder: 'e.g. 500000' },
  { key: 'vehicle_number', label: 'Vehicle Number', placeholder: 'If E-Way / LR' },
  { key: 'bill_to', label: 'Bill-To Location', placeholder: 'Office address / city' },
  { key: 'ship_to', label: 'Ship-To Location', placeholder: 'Warehouse / site' }
];

function defaultDocsForFlow(flowType: AuditFlowType): DraftDocument[] {
  if (flowType === 'sales') {
    return [
      { localId: 'doc-so', doc_type: 'sales_order', source_mode: 'ocr', fields: {}, customFields: {} },
      { localId: 'doc-si', doc_type: 'sales_invoice', source_mode: 'ocr', fields: {}, customFields: {} }
    ];
  }
  return [
    { localId: 'doc-po', doc_type: 'po', source_mode: 'ocr', fields: {}, customFields: {} },
    { localId: 'doc-inv', doc_type: 'invoice', source_mode: 'ocr', fields: {}, customFields: {} }
  ];
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function estimatePdfPagesQuick(file: File): Promise<number> {
  if (!file.type.includes('pdf') && !file.name.toLowerCase().endsWith('.pdf')) return 1;
  try {
    const buf = await file.arrayBuffer();
    const latin = new TextDecoder('latin1').decode(buf);
    const matches = latin.match(/\/Type\s*\/Page\b/g);
    return matches && matches.length > 0 ? matches.length : 1;
  } catch {
    return 1;
  }
}

export const NewAuditView: React.FC<NewAuditViewProps> = ({
  orgId = '',
  orgSlug = '',
  flowType,
  profile,
  documentTypes,
  suggestedRefKey = '',
  externalError = '',
  onClearExternalError,
  onGetDocumentUrl,
  onUpgradeEnterprise,
  onSubmitAudit
}) => {
  const isEnterprise = profile.plan_tier === 'enterprise';
  const fallbackRef = suggestedRefKey || `${flowType === 'sales' ? 'SALES' : 'PUR'}-01`;
  const [referenceKey, setReferenceKey] = useState(fallbackRef);
  const [isCustomRef, setIsCustomRef] = useState(false);
  const [docs, setDocs] = useState<DraftDocument[]>(() => defaultDocsForFlow(flowType));
  const [submitError, setSubmitError] = useState('');
  const errorBoxRef = useRef<HTMLDivElement>(null);
  const [waPickerDocId, setWaPickerDocId] = useState<string | null>(null);
  const [waMediaMessages, setWaMediaMessages] = useState<WhatsappMessageLogItem[]>([]);
  const [loadingWaDocs, setLoadingWaDocs] = useState(false);
  const [waPickerPreview, setWaPickerPreview] = useState<{ key: string; fileName: string; signedUrl: string } | null>(null);

  const visibleError = submitError || externalError;

  useEffect(() => {
    if (!isCustomRef) {
      setReferenceKey(fallbackRef);
    }
  }, [fallbackRef, isCustomRef]);

  useEffect(() => {
    if (!visibleError) return;
    window.requestAnimationFrame(() => {
      errorBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [visibleError]);

  // Reset form cleanly whenever user switches between Purchase Audit and Sales Audit tabs
  useEffect(() => {
    setDocs((prev) => {
      prev.forEach((d) => {
        if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
      return defaultDocsForFlow(flowType);
    });
    setIsCustomRef(false);
    setReferenceKey(fallbackRef);
    setSubmitError('');
  }, [flowType]);

  const availableDocTypes = useMemo(() => {
    return documentTypes.filter((dt) => {
      if (!dt.is_active) return false;
      if (dt.flow !== 'both' && dt.flow !== flowType) return false;
      if (dt.min_plan === 'enterprise' && !isEnterprise) return false;
      return true;
    });
  }, [documentTypes, flowType, isEnterprise]);

  // If user is on Growth and clicks Sales Audit tab, show a crisp Enterprise preview card
  if (flowType === 'sales' && !isEnterprise) {
    return (
      <div className="liquid-glass rounded-2xl p-8 border border-indigo-500/30 bg-gradient-to-br from-indigo-500/10 via-[var(--surface)] to-cyan-500/5 space-y-5">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2 max-w-2xl">
            <span className="text-[11px] uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold">
              Enterprise Capability
            </span>
            <h2 className="text-lg font-bold text-white">Sales Audit (Outbound & Commercial Verification)</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Automatically compare <strong>Sales Invoices</strong> against approved <strong>Sales Orders (SO)</strong>,{' '}
              <strong>Work Orders (WO)</strong>, and <strong>ERP/Tally</strong> records to catch over-invoicing, unauthorized rate overrides,
              excess dispatch quantities, and spec mismatches — plus <strong>GSTR-1</strong> reconciliation.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 text-xs">
              {['SO ↔ WO ↔ Invoice Matching', 'Over-Invoicing Detection', '3-Tier Risk Approvals & GSTR-1'].map((feat) => (
                <div key={feat} className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] flex items-center gap-2 text-slate-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={onUpgradeEnterprise}
                className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
              >
                Switch to Enterprise Plan <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const visibleInputs = STANDARD_INPUTS.filter((f) => !f.flows || f.flows === flowType);

  // Readiness meter across current documents
  const readinessPct = useMemo(() => {
    if (docs.length === 0) return 0;
    const readyCount = docs.filter((d) => {
      if (d.source_mode !== 'manual') return Boolean(d.fileName || d.rawText?.trim());
      return Boolean(d.fields.doc_number && d.fields.party_name && (d.fields.quantity || d.fields.total_amount));
    }).length;
    return Math.round((readyCount / docs.length) * 100);
  }, [docs]);

  const addDoc = () => {
    const defaultCode = availableDocTypes[0]?.code || (flowType === 'sales' ? 'sales_invoice' : 'invoice');
    setDocs((prev) => [
      ...prev,
      { localId: `doc-${Date.now()}-${prev.length}`, doc_type: defaultCode, source_mode: 'ocr', fields: {}, customFields: {} }
    ]);
  };

  const handleResetForm = () => {
    setDocs((prev) => {
      prev.forEach((d) => {
        if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
      return defaultDocsForFlow(flowType);
    });
    setIsCustomRef(false);
    setReferenceKey(fallbackRef);
    setSubmitError('');
    onClearExternalError?.();
  };

  const removeDoc = (localId: string) =>
    setDocs((prev) => {
      const target = prev.find((d) => d.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((d) => d.localId !== localId);
    });

  const updateDoc = (localId: string, patch: Partial<DraftDocument>) => {
    setDocs((prev) => prev.map((d) => (d.localId === localId ? { ...d, ...patch } : d)));
  };

  const handleFilePick = async (localId: string, file: File | null) => {
    if (!file) return;
    setSubmitError('');
    try {
      const prevDoc = docs.find((d) => d.localId === localId);
      if (prevDoc?.previewUrl) URL.revokeObjectURL(prevDoc.previewUrl);

      const previewUrl = URL.createObjectURL(file);
      const isSheet = /\.(csv|xlsx|xls)$/i.test(file.name);
      const pageCountHint = isSheet ? 1 : await estimatePdfPagesQuick(file);
      const base64 = file.size <= 3 * 1024 * 1024 ? await fileToBase64(file) : undefined;
      let previewRows: Array<Record<string, unknown>> | undefined;
      if (isSheet) {
        try {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          const firstSheet = wb.SheetNames[0];
          if (firstSheet) {
            previewRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' }) as Array<Record<string, unknown>>;
          }
        } catch {
          previewRows = undefined;
        }
      }
      updateDoc(localId, {
        source_mode: isSheet ? 'sheet' : 'ocr',
        fileName: file.name,
        mimeType: file.type || (isSheet ? 'text/csv' : 'application/pdf'),
        fileBase64: base64,
        storage_path: undefined,
        rawFile: file,
        pageCountHint,
        previewUrl,
        previewRows
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? `Could not read "${file.name}": ${err.message}` : 'Could not read uploaded file.');
    }
  };

  const openWhatsappDocPicker = async (localId: string) => {
    setWaPickerDocId(localId);
    setWaPickerPreview(null);
    if (!orgId) return;
    setLoadingWaDocs(true);
    try {
      const res = await fetchWhatsappInbox({ orgId, orgSlug, hasMedia: true, limit: 30 });
      if (res.success) {
        setWaMediaMessages(res.messages || []);
      }
    } finally {
      setLoadingWaDocs(false);
    }
  };

  const handleSelectWhatsappDoc = async (localId: string, att: WhatsappAttachmentItem) => {
    if (!att.storage_path) return;
    const fileName = att.file_name || 'whatsapp_doc.pdf';
    const isSheet = /\.(csv|xlsx|xls)$/i.test(fileName);
    const mimeType = att.mime_type || (isSheet ? 'text/csv' : 'application/pdf');
    let previewUrl: string | undefined;
    if (onGetDocumentUrl) {
      const signed = await onGetDocumentUrl(att.storage_path);
      if (signed) previewUrl = signed;
    }
    updateDoc(localId, {
      source_mode: isSheet ? 'sheet' : 'ocr',
      fileName,
      mimeType,
      storage_path: att.storage_path,
      fileBase64: undefined,
      rawFile: undefined,
      pageCountHint: 1,
      previewUrl,
      previewRows: undefined
    });
    setWaPickerDocId(null);
    setWaPickerPreview(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    onClearExternalError?.();
    const hasOcr = docs.some((d) => d.source_mode === 'ocr');
    const hasSheet = docs.some((d) => d.source_mode === 'sheet');
    onSubmitAudit({
      auditType: flowType,
      sourceMode: hasOcr ? 'ocr' : hasSheet ? 'sheet' : 'manual',
      referenceKey,
      documents: docs.map((d) => ({
        doc_type: d.doc_type,
        source_mode: d.source_mode,
        fileName: d.fileName,
        mimeType: d.mimeType,
        fileBase64: d.fileBase64,
        storage_path: d.storage_path,
        rawFile: d.rawFile,
        page_count: d.pageCountHint,
        rawText: d.rawText,
        extracted_header: d.source_mode === 'manual' ? d.fields : undefined,
        custom_fields: d.customFields
      }))
    });
  };

  const flowChain =
    flowType === 'purchase'
      ? ['PO', 'Invoice', 'Packing List / QC', 'GRN', ...(isEnterprise ? ['E-Way Bill', 'LR'] : [])]
      : ['Sales Order (SO)', 'Work Order (WO)', 'Sales Invoice', 'ERP / Dispatch'];

  return (
    <div className="space-y-5">
      {/* Hero Banner with Readiness Ring */}
      <div
        className={`liquid-glass rounded-2xl p-5 border ${
          flowType === 'purchase'
            ? 'border-cyan-500/25 bg-gradient-to-r from-cyan-500/10 via-[var(--surface)] to-indigo-500/5'
            : 'border-indigo-500/25 bg-gradient-to-r from-indigo-500/10 via-[var(--surface)] to-purple-500/5'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className={`p-2 rounded-xl ${flowType === 'purchase' ? 'bg-cyan-500/15 text-cyan-300' : 'bg-indigo-500/15 text-indigo-300'}`}>
                {flowType === 'purchase' ? <PackageCheck className="w-5 h-5" /> : <Receipt className="w-5 h-5" />}
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  {flowType === 'purchase' ? 'Purchase Audit Verification' : 'Sales Audit Verification'}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
              {flowChain.map((step, i) => (
                <React.Fragment key={step}>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--raised)] border border-[var(--line)] text-slate-200 font-medium">
                    {step}
                  </span>
                  {i < flowChain.length - 1 && <span className="text-slate-500">→</span>}
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-5 shrink-0">
            <RadialProgress
              percent={readinessPct}
              size={72}
              strokeWidth={7}
              tone={readinessPct === 100 ? 'emerald' : 'cyan'}
              label="Docs Ready"
              sublabel={`${docs.length} document(s)`}
            />
          </div>
        </div>
      </div>

      {/* Audit Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="liquid-glass rounded-xl p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex-1 max-w-xs">
            <label className="block text-xs text-slate-400 mb-1">Audit Reference Key</label>
            <input
              type="text"
              value={referenceKey}
              onChange={(e) => {
                const v = e.target.value;
                setReferenceKey(v);
                setIsCustomRef(v.trim() !== '' && v.trim() !== fallbackRef);
              }}
              placeholder={`Auto serial (e.g. ${fallbackRef})`}
              className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={handleResetForm} className="btn-secondary px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button type="button" onClick={addDoc} className="btn-secondary px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Add Document
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {docs.map((doc, idx) => (
            <div key={doc.localId} className="liquid-glass-card rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
                <div className="flex items-center gap-2 flex-1">
                  <span className="w-6 h-6 rounded-md bg-indigo-500/20 text-cyan-300 text-xs font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <select
                    value={doc.doc_type}
                    onChange={(e) => updateDoc(doc.localId, { doc_type: e.target.value })}
                    className="liquid-glass-input rounded-lg px-2.5 py-1.5 text-xs font-medium"
                  >
                    {availableDocTypes.map((dt) => (
                      <option key={dt.code} value={dt.code}>
                        {dt.display_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (doc.previewUrl) URL.revokeObjectURL(doc.previewUrl);
                      updateDoc(doc.localId, {
                        source_mode: 'manual',
                        fileBase64: undefined,
                        fileName: undefined,
                        previewUrl: undefined,
                        previewRows: undefined
                      });
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                      doc.source_mode === 'manual'
                        ? 'bg-indigo-500/20 text-cyan-300 border-indigo-400/40 font-semibold'
                        : 'border-[var(--line)] text-slate-400 hover:text-white'
                    }`}
                  >
                    Manual
                  </button>
                  <button
                    type="button"
                    onClick={() => updateDoc(doc.localId, { source_mode: 'ocr' })}
                    className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                      doc.source_mode !== 'manual'
                        ? 'bg-indigo-500/20 text-cyan-300 border-indigo-400/40 font-semibold'
                        : 'border-[var(--line)] text-slate-400 hover:text-white'
                    }`}
                  >
                    Upload / OCR
                  </button>
                  {docs.length > 1 && (
                    <button type="button" onClick={() => removeDoc(doc.localId)} aria-label="Remove document" className="p-1 text-slate-400 hover:text-rose-400">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {doc.source_mode !== 'manual' ? (
                <div className="space-y-3">
                  <label className="flex flex-col items-center justify-center p-5 rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--raised)]/40 cursor-pointer hover:border-cyan-400/50 transition-colors">
                    <UploadCloud className="w-6 h-6 text-cyan-400 mb-1" />
                    <span className="text-xs font-medium text-white">
                      {doc.fileName ? doc.fileName : 'Drop or select PDF, Image, CSV, or Excel'}
                    </span>
                    <span className="text-[11px] text-slate-400 mt-0.5">
                      {doc.storage_path ? 'Imported from WhatsApp · ready for OCR audit' : 'PDF/Image uses OCR page credits; CSV/XLSX parses directly'}
                    </span>
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls" className="hidden" onChange={(e) => handleFilePick(doc.localId, e.target.files?.[0] || null)} />
                  </label>

                  {orgId && (
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => openWhatsappDocPicker(doc.localId)}
                        className="btn-secondary px-3 py-1.5 rounded-lg text-[11px] inline-flex items-center gap-1.5 text-emerald-300 border-emerald-500/30 hover:border-emerald-400/60"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Import from WhatsApp Inbox
                      </button>
                    </div>
                  )}

                  {doc.fileName && (
                    <div className="p-3 rounded-xl bg-[var(--raised)]/60 border border-[var(--line)] space-y-2">
                      <AuditDocumentPreview
                        fileName={doc.fileName}
                        mimeType={doc.mimeType}
                        previewUrl={doc.previewUrl}
                        sheetRows={doc.previewRows}
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Or paste raw OCR / email document text</label>
                    <textarea
                      rows={3}
                      value={doc.rawText || ''}
                      onChange={(e) => updateDoc(doc.localId, { rawText: e.target.value })}
                      placeholder="Paste raw text from PDF or email for OCR extraction..."
                      className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {visibleInputs.map((field) => (
                    <div key={field.key}>
                      <label className="block text-[11px] text-slate-400 mb-0.5 truncate">{field.label}</label>
                      <input
                        type="text"
                        value={doc.fields[field.key] || ''}
                        onChange={(e) => updateDoc(doc.localId, { fields: { ...doc.fields, [field.key]: e.target.value } })}
                        placeholder={field.placeholder}
                        className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}

                  {(profile.item_schema || []).map((spec) => (
                    <div key={spec.key}>
                      <label className="block text-[11px] text-cyan-300 mb-0.5 truncate">{spec.label} (Custom)</label>
                      <input
                        type="text"
                        value={doc.customFields[spec.key] || ''}
                        onChange={(e) => updateDoc(doc.localId, { customFields: { ...doc.customFields, [spec.key]: e.target.value } })}
                        placeholder={spec.data_type}
                        className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {visibleError && (
          <div
            ref={errorBoxRef}
            role="alert"
            className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/12 text-xs text-rose-200 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-rose-100">Audit could not be completed</p>
                <p className="mt-0.5">{visibleError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSubmitError('');
                onClearExternalError?.();
              }}
              className="px-1 opacity-75 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        )}

        <div className="flex justify-end">
          <button type="submit" disabled={docs.length === 0} className="glass-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2">
            <FileUp className="w-4 h-4" />
            {`Run ${flowType === 'purchase' ? 'Purchase' : 'Sales'} Audit`}
          </button>
        </div>
      </form>

      {waPickerDocId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--p3-line2)] bg-[var(--p3-pop)] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--p3-line)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">Select Document Received on WhatsApp</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loadingWaDocs}
                  onClick={() => openWhatsappDocPicker(waPickerDocId)}
                  className="btn-secondary px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingWaDocs ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWaPickerDocId(null);
                    setWaPickerPreview(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 max-h-[70vh] overflow-y-auto space-y-2.5">
              {loadingWaDocs ? (
                <p className="text-xs text-slate-400 py-6 text-center">Loading received WhatsApp documents…</p>
              ) : waMediaMessages.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No documents received via WhatsApp yet. When a party sends a PDF or image to your connected WhatsApp number, it will appear here.
                </p>
              ) : (
                waMediaMessages.flatMap((m) =>
                  (m.metadata?.attachments || [])
                    .filter((a) => Boolean(a.storage_path))
                    .map((att, idx) => {
                      const key = `${m.id}-${idx}`;
                      const isPrev = waPickerPreview?.key === key;
                      return (
                        <div key={key} className="p-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] space-y-2 text-xs">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-white flex items-center gap-1.5 truncate">
                                <FileText className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                                <span className="truncate">{att.file_name}</span>
                              </p>
                              <p className="text-[11px] text-slate-400">
                                From {m.party_name || m.recipient_phone} ({m.recipient_phone}) · {new Date(m.created_at).toLocaleString()}
                              </p>
                              {att.caption && <p className="text-[11px] text-slate-300 mt-0.5">“{att.caption}”</p>}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {onGetDocumentUrl && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (isPrev) {
                                      setWaPickerPreview(null);
                                      return;
                                    }
                                    const signed = att.storage_path ? await onGetDocumentUrl(att.storage_path) : null;
                                    if (signed) {
                                      setWaPickerPreview({ key, fileName: att.file_name, signedUrl: signed });
                                    }
                                  }}
                                  className="btn-secondary px-2.5 py-1 rounded-lg text-[11px] inline-flex items-center gap-1"
                                >
                                  <Eye className="w-3 h-3" />
                                  {isPrev ? 'Hide' : 'Preview'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleSelectWhatsappDoc(waPickerDocId, att)}
                                className="glass-btn-primary px-3 py-1 rounded-lg text-[11px] font-semibold"
                              >
                                Use Document
                              </button>
                            </div>
                          </div>
                          {isPrev && waPickerPreview && (
                            <AuditDocumentPreview fileName={waPickerPreview.fileName} previewUrl={waPickerPreview.signedUrl} />
                          )}
                        </div>
                      );
                    })
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
