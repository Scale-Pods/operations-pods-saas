import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileSearch,
  FileUp,
  Loader2,
  Lock,
  PackageCheck,
  Plus,
  Receipt,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { AuditDocumentType, AuditFlowType, AuditProfile, AuditRun } from '../types';
import { AuditDocumentPreview } from './AuditDocumentPreview';
import { ApprovalStatusBadge, AuditStatusBadge } from './AuditStatusBadge';
import { RadialProgress } from './AuditVisuals';

interface DraftDocument {
  localId: string;
  doc_type: string;
  source_mode: 'manual' | 'ocr' | 'sheet';
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
  previewUrl?: string;
  previewRows?: Array<Record<string, unknown>>;
  rawText?: string;
  fields: Record<string, string>;
  customFields: Record<string, string>;
}

interface NewAuditViewProps {
  flowType: AuditFlowType;
  profile: AuditProfile;
  documentTypes: AuditDocumentType[];
  recentRuns: AuditRun[];
  onSelectRun: (runId: string) => void;
  onUpgradeEnterprise: () => Promise<void>;
  onSubmitAudit: (payload: {
    auditType: AuditFlowType;
    sourceMode: 'ocr' | 'manual' | 'sheet';
    referenceKey: string;
    documents: Array<Record<string, unknown>>;
  }) => Promise<void>;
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
      { localId: 'doc-so', doc_type: 'sales_order', source_mode: 'manual', fields: {}, customFields: {} },
      { localId: 'doc-si', doc_type: 'sales_invoice', source_mode: 'manual', fields: {}, customFields: {} }
    ];
  }
  return [
    { localId: 'doc-po', doc_type: 'po', source_mode: 'manual', fields: {}, customFields: {} },
    { localId: 'doc-inv', doc_type: 'invoice', source_mode: 'manual', fields: {}, customFields: {} }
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

export const NewAuditView: React.FC<NewAuditViewProps> = ({
  flowType,
  profile,
  documentTypes,
  recentRuns,
  onSelectRun,
  onUpgradeEnterprise,
  onSubmitAudit
}) => {
  const isEnterprise = profile.plan_tier === 'enterprise';
  const [referenceKey, setReferenceKey] = useState(
    () => `${flowType === 'sales' ? 'SALES' : 'PUR'}-${Date.now().toString().slice(-6)}`
  );
  const [docs, setDocs] = useState<DraftDocument[]>(() => defaultDocsForFlow(flowType));
  const [submitting, setSubmitting] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!submitting) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [submitting]);

  // Reset form cleanly whenever user switches between Purchase Audit and Sales Audit tabs
  useEffect(() => {
    setDocs((prev) => {
      prev.forEach((d) => {
        if (d.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
      return defaultDocsForFlow(flowType);
    });
    setReferenceKey(`${flowType === 'sales' ? 'SALES' : 'PUR'}-${Date.now().toString().slice(-6)}`);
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
      { localId: `doc-${Date.now()}-${prev.length}`, doc_type: defaultCode, source_mode: 'manual', fields: {}, customFields: {} }
    ]);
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
    const prevDoc = docs.find((d) => d.localId === localId);
    if (prevDoc?.previewUrl) URL.revokeObjectURL(prevDoc.previewUrl);

    const previewUrl = URL.createObjectURL(file);
    const base64 = await fileToBase64(file);
    const isSheet = /\.(csv|xlsx|xls)$/i.test(file.name);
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
      previewUrl,
      previewRows
    });
  };

  const loadPreset = (variant: 'clean' | 'critical') => {
    if (flowType === 'sales') {
      setReferenceKey(`SALES-${Date.now().toString().slice(-5)}`);
      setDocs([
        {
          localId: 'p-so',
          doc_type: 'sales_order',
          source_mode: 'manual',
          fields: {
            doc_number: 'SO-2026-88',
            doc_date: '2026-12-09',
            party_name: 'MedCore Pharma Ltd',
            product_description: 'Ascorbic Acid Granules',
            quantity: '1000',
            uom: 'PCS',
            unit_rate: '25',
            total_amount: '25000'
          },
          customFields: {}
        },
        {
          localId: 'p-si',
          doc_type: 'sales_invoice',
          source_mode: 'manual',
          fields: {
            doc_number: 'SINV-440',
            so_number: 'SO-2026-88',
            doc_date: '2026-12-10',
            party_name: 'MedCore Pharma Limited',
            quantity: variant === 'critical' ? '1350' : '1000',
            uom: 'PCS',
            unit_rate: variant === 'critical' ? '28' : '25',
            total_amount: variant === 'critical' ? '37800' : '25000'
          },
          customFields: {}
        }
      ]);
      return;
    }

    setReferenceKey(`PUR-${Date.now().toString().slice(-5)}`);
    setDocs([
      {
        localId: 'p-po',
        doc_type: 'po',
        source_mode: 'manual',
        fields: {
          doc_number: 'PO-101',
          doc_date: '24-May-26',
          party_name: 'Apex Alloys Pvt Ltd',
          party_tax_id: '27AABCA1234F1Z5',
          classification_code: '721420',
          product_description: 'MS Angle',
          quantity: '10',
          uom: 'MT',
          unit_rate: '50000',
          total_amount: '500000'
        },
        customFields: {}
      },
      {
        localId: 'p-inv',
        doc_type: 'invoice',
        source_mode: 'manual',
        fields: {
          doc_number: 'INV-9001',
          doc_date: '24/05/2026',
          party_name: 'Apex Alloys Private Limited',
          party_tax_id: variant === 'critical' ? '29WRONG9999X1Z9' : '27AABCA1234F1Z5',
          traceability_key: `BATCH-${Date.now().toString().slice(-4)}`,
          classification_code: '721420',
          product_description: 'Mild Steel Angle',
          quantity: '10000',
          uom: 'KG',
          unit_rate: variant === 'critical' ? '58' : '50',
          total_amount: variant === 'critical' ? '580000' : '500000'
        },
        customFields: {}
      }
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const hasOcr = docs.some((d) => d.source_mode === 'ocr');
      const hasSheet = docs.some((d) => d.source_mode === 'sheet');
      await onSubmitAudit({
        auditType: flowType,
        sourceMode: hasOcr ? 'ocr' : hasSheet ? 'sheet' : 'manual',
        referenceKey,
        documents: docs.map((d) => ({
          doc_type: d.doc_type,
          source_mode: d.source_mode,
          fileName: d.fileName,
          mimeType: d.mimeType,
          fileBase64: d.fileBase64,
          rawText: d.rawText,
          extracted_header: d.source_mode === 'manual' ? d.fields : undefined,
          custom_fields: d.customFields
        }))
      });
    } finally {
      setSubmitting(false);
    }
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
                <p className="text-xs text-slate-400">
                  {flowType === 'purchase'
                    ? 'Compare supplier bills, POs, warehouse receipts & transport docs with automatic tolerance checks.'
                    : 'Validate Sales Invoices against approved SOs, Work Orders & ERP quantities to prevent over-invoicing.'}
                </p>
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
              required
              value={referenceKey}
              onChange={(e) => setReferenceKey(e.target.value)}
              className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => loadPreset('clean')} className="btn-secondary px-3 py-2 rounded-lg text-xs flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> Clean {flowType === 'purchase' ? 'Purchase' : 'Sales'} Sample
            </button>
            <button type="button" onClick={() => loadPreset('critical')} className="btn-secondary px-3 py-2 rounded-lg text-xs flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-rose-400" /> Critical Mismatch Sample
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
                    <span className="text-[11px] text-slate-400 mt-0.5">PDF/Image uses OCR page credits; CSV/XLSX parses directly</span>
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls" className="hidden" onChange={(e) => handleFilePick(doc.localId, e.target.files?.[0] || null)} />
                  </label>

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

        <div className="flex justify-end">
          <button type="submit" disabled={submitting || docs.length === 0} className="glass-btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2">
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
            {submitting
              ? docs.some((d) => d.source_mode === 'ocr')
                ? 'Running AI OCR & Verifying…'
                : 'Verifying documents…'
              : `Run ${flowType === 'purchase' ? 'Purchase' : 'Sales'} Audit`}
          </button>
        </div>
      </form>

      {/* AI Verification Loading Overlay */}
      {submitting && (() => {
        const hasOcrDocs = docs.some((d) => d.source_mode === 'ocr');
        const hasSheetDocs = docs.some((d) => d.source_mode === 'sheet');
        const stages = [
          {
            title: 'Preparing & archiving source files',
            detail: `Staging ${docs.length} document(s) for ${flowType === 'purchase' ? 'Purchase' : 'Sales'} audit`,
            icon: UploadCloud
          },
          {
            title: hasOcrDocs ? 'AI OCR extraction & schema parsing' : hasSheetDocs ? 'Parsing spreadsheet rows' : 'Normalizing manual entries',
            detail: hasOcrDocs
              ? 'Reading headers, line items, GST breakup, and field evidence'
              : 'Structuring quantities, dates, units, and financial totals',
            icon: Cpu
          },
          {
            title: 'Cross-document verification & tolerances',
            detail: 'Checking GSTIN, identifiers, rates, quantities, taxes, and traceability keys',
            icon: FileSearch
          },
          {
            title: 'Risk scoring & audit trail persistence',
            detail: 'Saving append-only records, exceptions, and firing alerts',
            icon: ShieldCheck
          }
        ];
        const activeStage = Math.min(stages.length - 1, Math.floor(elapsedSec / 2));

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="liquid-glass w-full max-w-lg rounded-2xl border border-cyan-500/30 p-6 space-y-5 shadow-2xl">
              <div className="flex items-center gap-4">
                <div className="relative flex items-center justify-center w-14 h-14 shrink-0">
                  <span className="absolute inset-0 rounded-full border-2 border-cyan-400/25 animate-ping" />
                  <div className="w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-400/40 flex items-center justify-center">
                    <Loader2 className="w-7 h-7 text-cyan-300 animate-spin" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                      {hasOcrDocs ? 'AI Extraction & Audit Running' : 'Verification Running'}
                    </span>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">{elapsedSec}s</span>
                  </div>
                  <h3 className="text-base font-bold text-white mt-0.5 truncate">
                    Verifying {referenceKey}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Please keep this tab open while documents are extracted and cross-checked.
                  </p>
                </div>
              </div>

              <div className="w-full h-1.5 rounded-full bg-[var(--raised)] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400 transition-all duration-700"
                  style={{ width: `${Math.min(92, 24 + activeStage * 22 + (elapsedSec % 2) * 8)}%` }}
                />
              </div>

              <div className="space-y-2">
                {stages.map((st, idx) => {
                  const Icon = st.icon;
                  const done = idx < activeStage;
                  const active = idx === activeStage;
                  return (
                    <div
                      key={st.title}
                      className={`flex items-start gap-3 p-2.5 rounded-xl border transition-colors ${
                        active
                          ? 'bg-cyan-500/10 border-cyan-400/35'
                          : done
                            ? 'bg-emerald-500/5 border-emerald-500/20'
                            : 'bg-[var(--raised)]/40 border-[var(--line)] opacity-55'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : active ? (
                          <Loader2 className="w-4 h-4 text-cyan-300 animate-spin" />
                        ) : (
                          <Icon className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className={`text-xs font-semibold ${active ? 'text-white' : done ? 'text-emerald-200' : 'text-slate-300'}`}>
                          {st.title}
                        </p>
                        <p className="text-[11px] text-slate-400">{st.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {docs.map((d) => (
                  <span
                    key={d.localId}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--raised)] border border-[var(--line)] text-slate-300"
                  >
                    {d.doc_type}{d.fileName ? ` · ${d.fileName}` : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Recent Runs for this flow */}
      {recentRuns.length > 0 && (
        <div className="p3-card pt-4 pb-1 overflow-hidden">
          <div className="px-6 pb-3 border-b border-[var(--p3-line)] flex items-center justify-between">
            <h3 className="p3-font-display text-sm font-bold text-white">
              Recent {flowType === 'purchase' ? 'Purchase' : 'Sales'} Audits
            </h3>
            <span className="text-[11px] text-[#5b76aa]">Click row to inspect</span>
          </div>
          <div className="overflow-x-auto">
            <table className="p3-table min-w-[740px]">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Approval</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {recentRuns.map((r) => {
                  const accent =
                    r.overall_status === 'critical' || r.overall_status === 'mismatch'
                      ? 'crit'
                      : r.overall_status === 'partial_match'
                        ? 'rev'
                        : r.overall_status === 'match'
                          ? 'ok'
                          : 'pend';
                  const score = Math.max(0, Math.min(100, Number(r.audit_score || 0)));
                  return (
                    <tr key={r.id} data-accent={accent} onClick={() => onSelectRun(r.id)} className="cursor-pointer">
                      <td className="p3-font-display text-xs font-bold text-white">{r.reference_key}</td>
                      <td><AuditStatusBadge status={r.overall_status} /></td>
                      <td>
                        <div className="flex items-center gap-2 p3-font-display text-xs font-bold text-white tabular-nums">
                          <span>{score.toFixed(0)}%</span>
                          <div className="w-10 h-1 rounded-full bg-[rgba(120,165,255,0.16)] overflow-hidden">
                            <div className="h-full rounded-full bg-gradient-to-r from-[#2f5fe8] to-[#8db4ff]" style={{ width: `${score}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <ApprovalStatusBadge status={r.approval_status} currentLevel={r.current_approval_level} requiredLevels={r.required_approval_levels} />
                      </td>
                      <td className="text-xs text-[#8da5d6] max-w-xs truncate">{r.summary}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
