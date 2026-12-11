import React, { useMemo, useState } from 'react';
import { FileUp, Plus, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import type { AuditDocumentType, AuditFlowType, AuditProfile } from '../types';

interface DraftDocument {
  localId: string;
  doc_type: string;
  source_mode: 'manual' | 'ocr' | 'sheet';
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
  rawText?: string;
  fields: Record<string, string>;
  customFields: Record<string, string>;
}

interface NewAuditViewProps {
  profile: AuditProfile;
  documentTypes: AuditDocumentType[];
  onSubmitAudit: (payload: {
    auditType: AuditFlowType;
    sourceMode: 'ocr' | 'manual' | 'sheet';
    referenceKey: string;
    documents: Array<Record<string, unknown>>;
  }) => Promise<void>;
}

const STANDARD_INPUTS: Array<{ key: string; label: string; placeholder: string }> = [
  { key: 'doc_number', label: 'Document Number', placeholder: 'e.g. INV-1024 / PO-88' },
  { key: 'doc_date', label: 'Date', placeholder: '2026-05-24 or 24-May-26' },
  { key: 'invoice_number', label: 'Linked Invoice No.', placeholder: 'If EWB / LR / GRN' },
  { key: 'so_number', label: 'Linked SO / Order No.', placeholder: 'If Sales Audit' },
  { key: 'party_name', label: 'Supplier / Customer Name', placeholder: 'e.g. Apex Alloys Pvt Ltd' },
  { key: 'party_tax_id', label: 'Tax ID / GSTIN', placeholder: 'e.g. 27AABCA1234F1Z5' },
  { key: 'traceability_key', label: 'Batch / Lot / Heat Key', placeholder: 'e.g. BATCH-778' },
  { key: 'classification_code', label: 'HSN / SKU Class Code', placeholder: 'e.g. 721420' },
  { key: 'product_description', label: 'Product / Description', placeholder: 'e.g. Mild Steel Angle' },
  { key: 'quantity', label: 'Quantity', placeholder: 'e.g. 10000' },
  { key: 'uom', label: 'Unit (UOM)', placeholder: 'KG, MT, PCS, L' },
  { key: 'weight', label: 'Weight', placeholder: 'Optional weight' },
  { key: 'unit_rate', label: 'Unit Rate', placeholder: 'e.g. 50' },
  { key: 'total_amount', label: 'Total Amount', placeholder: 'e.g. 500000' },
  { key: 'vehicle_number', label: 'Vehicle Number', placeholder: 'If E-Way / LR' },
  { key: 'bill_to', label: 'Bill-To Location', placeholder: 'Office address / city' },
  { key: 'ship_to', label: 'Ship-To Location', placeholder: 'Warehouse / site' }
];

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
  profile,
  documentTypes,
  onSubmitAudit
}) => {
  const isEnterprise = profile.plan_tier === 'enterprise';
  const [auditType, setAuditType] = useState<AuditFlowType>('purchase');
  const [referenceKey, setReferenceKey] = useState(() => `AUD-${Date.now().toString().slice(-6)}`);
  const [submitting, setSubmitting] = useState(false);

  const availableDocTypes = useMemo(() => {
    return documentTypes.filter((dt) => {
      if (!dt.is_active) return false;
      if (dt.flow !== 'both' && dt.flow !== auditType) return false;
      if (dt.min_plan === 'enterprise' && !isEnterprise) return false;
      return true;
    });
  }, [documentTypes, auditType, isEnterprise]);

  const [docs, setDocs] = useState<DraftDocument[]>([
    { localId: 'doc-1', doc_type: 'po', source_mode: 'manual', fields: {}, customFields: {} },
    { localId: 'doc-2', doc_type: 'invoice', source_mode: 'manual', fields: {}, customFields: {} }
  ]);

  const addDoc = () => {
    const defaultCode = availableDocTypes[0]?.code || 'invoice';
    setDocs((prev) => [
      ...prev,
      { localId: `doc-${Date.now()}-${prev.length}`, doc_type: defaultCode, source_mode: 'manual', fields: {}, customFields: {} }
    ]);
  };

  const removeDoc = (localId: string) => setDocs((prev) => prev.filter((d) => d.localId !== localId));

  const updateDoc = (localId: string, patch: Partial<DraftDocument>) => {
    setDocs((prev) => prev.map((d) => (d.localId === localId ? { ...d, ...patch } : d)));
  };

  const handleFilePick = async (localId: string, file: File | null) => {
    if (!file) return;
    const base64 = await fileToBase64(file);
    const isSheet = /\.(csv|xlsx|xls)$/i.test(file.name);
    updateDoc(localId, {
      source_mode: isSheet ? 'sheet' : 'ocr',
      fileName: file.name,
      mimeType: file.type || (isSheet ? 'text/csv' : 'application/pdf'),
      fileBase64: base64
    });
  };

  const loadSamplePreset = (preset: 'clean_purchase' | 'mismatch_purchase' | 'pharma_sales') => {
    if (preset === 'pharma_sales') {
      setAuditType('sales');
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
            quantity: '1350',
            uom: 'PCS',
            unit_rate: '25',
            total_amount: '33750'
          },
          customFields: {}
        }
      ]);
      return;
    }

    setAuditType('purchase');
    setReferenceKey(`PUR-${Date.now().toString().slice(-5)}`);
    const badTax = preset === 'mismatch_purchase';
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
          party_tax_id: badTax ? '29WRONG9999X1Z9' : '27AABCA1234F1Z5',
          traceability_key: `BATCH-${Date.now().toString().slice(-4)}`,
          classification_code: '721420',
          product_description: 'Mild Steel Angle',
          quantity: '10000',
          uom: 'KG',
          unit_rate: badTax ? '58' : '50',
          total_amount: badTax ? '580000' : '500000'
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
        auditType,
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

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="liquid-glass rounded-xl p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Run Document Verification Audit</h2>
            <p className="text-xs text-slate-400">
              Upload documents (OCR / CSV / XLSX) or enter fields manually — both run through identical validation rules.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => loadSamplePreset('clean_purchase')} className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" /> Clean Purchase Demo
            </button>
            <button type="button" onClick={() => loadSamplePreset('mismatch_purchase')} className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-rose-400" /> Critical Mismatch Demo
            </button>
            {isEnterprise && (
              <button type="button" onClick={() => loadSamplePreset('pharma_sales')} className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" /> Over-Invoicing Sales Demo
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Audit Flow</label>
            <select value={auditType} onChange={(e) => setAuditType(e.target.value as AuditFlowType)} className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs">
              <option value="purchase">Purchase Audit (Inbound)</option>
              <option value="sales" disabled={!isEnterprise}>
                Sales Audit (Outbound) {!isEnterprise ? '· Enterprise Only' : ''}
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Audit Reference Key</label>
            <input type="text" required value={referenceKey} onChange={(e) => setReferenceKey(e.target.value)} className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs font-mono" />
          </div>

          <div className="flex items-end">
            <button type="button" onClick={addDoc} className="btn-secondary w-full py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Add Document to Compare
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {docs.map((doc, idx) => (
          <div key={doc.localId} className="liquid-glass rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1">
                <span className="text-xs font-bold text-cyan-300">Doc #{idx + 1}</span>
                <select value={doc.doc_type} onChange={(e) => updateDoc(doc.localId, { doc_type: e.target.value })} className="liquid-glass-input rounded-lg px-2.5 py-1.5 text-xs font-medium">
                  {availableDocTypes.map((dt) => (
                    <option key={dt.code} value={dt.code}>{dt.display_name}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateDoc(doc.localId, { source_mode: 'manual', fileBase64: undefined, fileName: undefined })}
                  className={`px-2 py-1 rounded text-[11px] border ${doc.source_mode === 'manual' ? 'bg-indigo-500/20 text-cyan-300 border-indigo-500/40' : 'border-[var(--line)] text-slate-400'}`}
                >
                  Manual
                </button>
                <button
                  type="button"
                  onClick={() => updateDoc(doc.localId, { source_mode: 'ocr' })}
                  className={`px-2 py-1 rounded text-[11px] border ${doc.source_mode !== 'manual' ? 'bg-indigo-500/20 text-cyan-300 border-indigo-500/40' : 'border-[var(--line)] text-slate-400'}`}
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
                <label className="flex flex-col items-center justify-center p-5 rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--raised)]/50 cursor-pointer hover:border-cyan-400/50 transition-colors">
                  <UploadCloud className="w-6 h-6 text-cyan-400 mb-1" />
                  <span className="text-xs font-medium text-white">
                    {doc.fileName ? doc.fileName : 'Drop or select PDF, Image, CSV, or Excel'}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-0.5">
                    PDF/Image uses OCR page credits; CSV/XLSX extracts directly
                  </span>
                  <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls" className="hidden" onChange={(e) => handleFilePick(doc.localId, e.target.files?.[0] || null)} />
                </label>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Or paste raw OCR / email document text</label>
                  <textarea rows={3} value={doc.rawText || ''} onChange={(e) => updateDoc(doc.localId, { rawText: e.target.value })} placeholder="Paste raw text from PDF or email for OCR extraction..." className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs" />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {STANDARD_INPUTS.map((field) => (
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
          <FileUp className="w-4 h-4" />
          {submitting ? 'Verifying documents…' : 'Run Verification Audit'}
        </button>
      </div>
    </form>
  );
};
