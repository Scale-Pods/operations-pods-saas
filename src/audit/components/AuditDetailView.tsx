import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  FileDiff,
  FileText,
  FileUp,
  GitCommit,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Table2,
  XCircle
} from 'lucide-react';
import {
  fetchWhatsappInbox,
  sendWhatsappReply,
  type WhatsappAttachmentItem,
  type WhatsappMessageLogItem
} from '../lib/auditWhatsappApi';
import type {
  AuditApprovalEvent,
  AuditCheck,
  AuditDocumentRecord,
  AuditException,
  AuditGstRecord,
  AuditMasterParty,
  AuditRun
} from '../types';
import { exportRunDetailCsv, exportRunDetailJson } from '../lib/auditExport';
import { AuditDocumentPreview } from './AuditDocumentPreview';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge, statusTone } from './AuditStatusBadge';
import { RadialProgress, SegmentedStatusBar } from './AuditVisuals';

interface AuditDetailViewProps {
  orgId?: string;
  orgSlug?: string;
  run: AuditRun;
  documents: AuditDocumentRecord[];
  effectiveDocuments: AuditDocumentRecord[];
  checks: AuditCheck[];
  exceptions: AuditException[];
  approvals: AuditApprovalEvent[];
  gst: AuditGstRecord[];
  masterParties?: AuditMasterParty[];
  counterpartyContact?: {
    party_name?: string;
    party_type?: string;
    party_tax_id?: string;
    email?: string;
    whatsapp_phone?: string;
    source?: string;
  };
  onBack: () => void;
  onCorrectDocument: (payload: {
    originalDocumentId: string;
    docType?: string;
    correctedFields?: Record<string, unknown>;
    correctionReason: string;
    replacementFile?: File;
    whatsappFile?: {
      storage_path: string;
      fileName: string;
      mimeType?: string;
    };
  }) => Promise<{ ok: boolean; background?: boolean; error?: string } | void>;
  onDecide: (payload: {
    decision: 'approve' | 'reject';
    reviewerNote: string;
    rejectionReason?: string;
    comments: string;
    notifyParty?: {
      email?: string;
      whatsapp?: string;
      channels?: Array<'email' | 'whatsapp'>;
    };
  }) => Promise<{ ok: boolean; message?: string; error?: string } | void>;
  onGetDocumentUrl: (storagePath: string) => Promise<string | null>;
}

export const AuditDetailView: React.FC<AuditDetailViewProps> = ({
  orgId = '',
  orgSlug = '',
  run,
  documents,
  effectiveDocuments,
  checks,
  exceptions,
  approvals,
  gst,
  masterParties = [],
  counterpartyContact,
  onBack,
  onCorrectDocument,
  onDecide,
  onGetDocumentUrl
}) => {
  const [viewMode, setViewMode] = useState<'intelligence' | 'raw'>('intelligence');
  const [decisionNote, setDecisionNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<'approve' | 'reject' | null>(null);
  const [activeDocPreview, setActiveDocPreview] = useState<{
    id: string;
    fileName: string;
    signedUrl?: string;
    rows?: Array<Record<string, unknown>>;
  } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [expandedFieldsDocId, setExpandedFieldsDocId] = useState<string | null>(null);
  const [selectedRevisionDocId, setSelectedRevisionDocId] = useState<string>('');

  const matchedParty = React.useMemo(() => {
    for (const d of effectiveDocuments) {
      const tax = String(d.party_tax_id || '').trim().toUpperCase();
      if (tax) {
        const hit = masterParties.find((p) => String(p.tax_id || '').trim().toUpperCase() === tax);
        if (hit) return hit;
      }
      const nm = String(d.party_name || '').trim().toLowerCase();
      if (nm) {
        const hit = masterParties.find((p) => String(p.canonical_name || '').trim().toLowerCase() === nm);
        if (hit) return hit;
      }
    }
    return null;
  }, [effectiveDocuments, masterParties]);

  const [notifyEmail, setNotifyEmail] = useState('');
  const [notifyWhatsapp, setNotifyWhatsapp] = useState('');
  const [sendEmailAlert, setSendEmailAlert] = useState(true);
  const [sendWhatsappAlert, setSendWhatsappAlert] = useState(true);

  useEffect(() => {
    setNotifyEmail(
      String(counterpartyContact?.email || matchedParty?.custom_fields?.contact_email || '')
    );
    setNotifyWhatsapp(
      String(counterpartyContact?.whatsapp_phone || matchedParty?.custom_fields?.whatsapp_phone || '')
    );
  }, [counterpartyContact, matchedParty]);

  const [corrMode, setCorrMode] = useState<'file' | 'field'>('file');
  const [correctingDocId, setCorrectingDocId] = useState<string>(effectiveDocuments[0]?.id || '');
  const [replacementFile, setReplacementFile] = useState<File | null>(null);
  const [selectedWaFile, setSelectedWaFile] = useState<{
    storage_path: string;
    fileName: string;
    mimeType?: string;
  } | null>(null);
  const [corrFieldKey, setCorrFieldKey] = useState('party_tax_id');
  const [corrFieldValue, setCorrFieldValue] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [prefilledNotice, setPrefilledNotice] = useState('');
  const [correctionFeedback, setCorrectionFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [decisionFeedback, setDecisionFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const correctionFormRef = useRef<HTMLFormElement>(null);

  const [waThread, setWaThread] = useState<WhatsappMessageLogItem[]>([]);
  const [waWindowOpen, setWaWindowOpen] = useState(false);
  const [loadingWaThread, setLoadingWaThread] = useState(false);
  const [waReplyText, setWaReplyText] = useState('');
  const [waSendingReply, setWaSendingReply] = useState(false);
  const [waThreadMsg, setWaThreadMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [waPreviewAtt, setWaPreviewAtt] = useState<{
    key: string;
    fileName: string;
    signedUrl: string;
  } | null>(null);
  const [loadingWaPreviewKey, setLoadingWaPreviewKey] = useState<string | null>(null);

  const loadWaThread = useCallback(async () => {
    if (!orgId) return;
    const phone = String(notifyWhatsapp || counterpartyContact?.whatsapp_phone || '').trim();
    setLoadingWaThread(true);
    try {
      const res = await fetchWhatsappInbox({
        orgId,
        orgSlug,
        auditRunId: run.id,
        ...(phone ? { phone } : {}),
        limit: 30
      });
      if (res.success) {
        setWaThread(res.messages || []);
        setWaWindowOpen(Boolean(res.window?.open));
      }
    } finally {
      setLoadingWaThread(false);
    }
  }, [orgId, orgSlug, run.id, notifyWhatsapp, counterpartyContact?.whatsapp_phone]);

  useEffect(() => {
    loadWaThread();
  }, [loadWaThread]);

  useEffect(() => {
    if (!effectiveDocuments.some((d) => d.id === correctingDocId) && effectiveDocuments[0]?.id) {
      setCorrectingDocId(effectiveDocuments[0].id);
    }
  }, [effectiveDocuments, correctingDocId]);

  useEffect(() => {
    if (!prefilledNotice) return;
    const t = window.setTimeout(() => setPrefilledNotice(''), 3500);
    return () => window.clearTimeout(t);
  }, [prefilledNotice]);

  useEffect(() => {
    setDecisionFeedback(null);
    setCorrectionFeedback(null);
    setExpandedFieldsDocId(null);
    setSelectedWaFile(null);
    setWaThreadMsg(null);
    setWaPreviewAtt(null);
  }, [run.id]);

  const docTypes = effectiveDocuments.map((d) => d.doc_type);
  const priorRejectionsCount = Math.max(
    Number(run.metadata?.rejection_count || 0),
    approvals.filter((ev) => ev.event_type === 'rejected').length
  );
  const score = Number(run.audit_score || 0);
  const scoreTone = run.overall_status === 'critical' ? 'rose' : score >= 85 ? 'emerald' : score >= 55 ? 'amber' : 'rose';

  const checkMatch = checks.filter((c) => c.status === 'match').length;
  const checkPartial = checks.filter((c) => c.status === 'partial_match').length;
  const checkMismatch = checks.filter((c) => c.status === 'mismatch').length;
  const checkMissing = checks.filter((c) => c.status === 'missing').length;
  const checkCritical = checks.filter((c) => c.status === 'critical').length;

  const handleDecision = async (decision: 'approve' | 'reject') => {
    const trimmedNote = decisionNote.trim();
    if (!trimmedNote) {
      setDecisionFeedback({
        ok: false,
        text:
          decision === 'approve'
            ? 'Please enter an approval reason before approving this audit.'
            : 'Please enter a rejection reason before rejecting this audit.'
      });
      return;
    }

    setBusy(true);
    setPendingDecision(decision);
    setDecisionFeedback(null);
    try {
      const channels: Array<'email' | 'whatsapp'> = [];
      if (sendEmailAlert) channels.push('email');
      if (sendWhatsappAlert) channels.push('whatsapp');

      const res = await onDecide({
        decision,
        reviewerNote: trimmedNote,
        rejectionReason: decision === 'reject' ? trimmedNote : undefined,
        comments: trimmedNote,
        notifyParty:
          decision === 'reject'
            ? { email: notifyEmail.trim(), whatsapp: notifyWhatsapp.trim(), channels }
            : undefined
      });
      if (res && !res.ok) {
        setDecisionFeedback({ ok: false, text: res.error || 'Decision failed.' });
      } else {
        setDecisionNote('');
        setDecisionFeedback({
          ok: true,
          text: res?.message || (decision === 'approve' ? 'Approval recorded.' : 'Audit rejected & recorded.')
        });
        if (decision === 'reject') {
          void loadWaThread();
        }
      }
    } finally {
      setPendingDecision(null);
      setBusy(false);
    }
  };

  const handleApplyCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingDocId) return;
    if (corrMode === 'field' && (!corrFieldKey || !corrFieldValue.trim())) return;
    if (corrMode === 'file' && !replacementFile && !selectedWaFile) {
      setCorrectionFeedback({ ok: false, text: 'Choose a corrected PDF, image, Excel file, or attach one from WhatsApp first.' });
      return;
    }

    const targetDoc = effectiveDocuments.find((d) => d.id === correctingDocId);
    setBusy(true);
    setCorrectionFeedback(null);
    try {
      const res = await onCorrectDocument({
        originalDocumentId: correctingDocId,
        docType: targetDoc?.doc_type,
        ...(corrMode === 'file'
          ? {
              replacementFile: replacementFile || undefined,
              whatsappFile: !replacementFile && selectedWaFile ? selectedWaFile : undefined
            }
          : { correctedFields: { [corrFieldKey]: corrFieldValue } }),
        correctionReason:
          corrReason ||
          (corrMode === 'file'
            ? selectedWaFile && !replacementFile
              ? `Re-verified from WhatsApp document (${selectedWaFile.fileName})`
              : `Uploaded revised ${targetDoc?.doc_type || 'document'}`
            : 'Reviewer correction')
      });
      if (res && !res.ok) {
        setCorrectionFeedback({ ok: false, text: res.error || 'Could not apply correction.' });
      } else if (res && res.background) {
        setReplacementFile(null);
        setSelectedWaFile(null);
        setCorrReason('');
        setCorrectionFeedback({
          ok: true,
          text: 'Extracting revised document in progress — you can minimize or cancel from the monitor.'
        });
      } else {
        setReplacementFile(null);
        setSelectedWaFile(null);
        setCorrFieldValue('');
        setCorrReason('');
        setCorrectionFeedback({
          ok: true,
          text:
            corrMode === 'file'
              ? 'Revised document extracted, appended beside original, and re-verified. Ready to Approve/Reject.'
              : `Saved correction for "${corrFieldKey}" and re-verified checks. Ready to Approve/Reject.`
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const attachWhatsappDocForReverify = (att: WhatsappAttachmentItem) => {
    if (!att.storage_path) return;
    setCorrMode('file');
    setReplacementFile(null);
    setSelectedWaFile({
      storage_path: att.storage_path,
      fileName: att.file_name || 'whatsapp_doc',
      mimeType: att.mime_type
    });
    if (!corrReason.trim()) {
      setCorrReason(`Received revised document via WhatsApp (${att.file_name || 'attachment'})`);
    }
    setPrefilledNotice(`Attached WhatsApp file: ${att.file_name}`);
    setTimeout(() => {
      correctionFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const handleOpenWaAttachmentPreview = async (key: string, att: WhatsappAttachmentItem) => {
    if (!att.storage_path) return;
    if (waPreviewAtt?.key === key) {
      setWaPreviewAtt(null);
      return;
    }
    setLoadingWaPreviewKey(key);
    try {
      const signedUrl = await onGetDocumentUrl(att.storage_path);
      if (signedUrl) {
        setWaPreviewAtt({ key, fileName: att.file_name || 'whatsapp_doc', signedUrl });
      }
    } finally {
      setLoadingWaPreviewKey(null);
    }
  };

  const handleSendWaReply = async () => {
    const phone = String(notifyWhatsapp || counterpartyContact?.whatsapp_phone || '').trim();
    if (!orgId || !phone || !waReplyText.trim()) return;
    setWaSendingReply(true);
    setWaThreadMsg(null);
    try {
      const res = await sendWhatsappReply({
        orgId,
        orgSlug,
        toPhone: phone,
        auditRunId: run.id,
        partyName: counterpartyContact?.party_name || '',
        textBody: waReplyText.trim()
      });
      if (!res.success) {
        setWaThreadMsg({ ok: false, text: res.error || 'Could not send WhatsApp reply.' });
      } else {
        setWaReplyText('');
        setWaThreadMsg({ ok: true, text: 'WhatsApp reply sent.' });
        await loadWaThread();
      }
    } finally {
      setWaSendingReply(false);
    }
  };

  const prefillSuggestion = (sugg: { field?: string; suggested_value?: unknown; doc_type?: string }) => {
    setCorrMode('field');
    if (sugg.field) setCorrFieldKey(sugg.field);
    if (sugg.suggested_value !== undefined) setCorrFieldValue(String(sugg.suggested_value));
    if (sugg.doc_type) {
      const matchDoc = effectiveDocuments.find((d) => d.doc_type === sugg.doc_type);
      if (matchDoc) setCorrectingDocId(matchDoc.id);
    }
    setCorrReason('Applied AI suggested correction');
    setPrefilledNotice(sugg.field ? `Prefilled ${sugg.field} = ${String(sugg.suggested_value ?? '')}` : 'Prefilled AI suggestion');
    correctionFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleOpenStoredPreview = async (doc: AuditDocumentRecord) => {
    if (activeDocPreview?.id === doc.id) {
      setActiveDocPreview(null);
      return;
    }
    setLoadingPreviewId(doc.id);
    try {
      const signedUrl = doc.storage_path ? await onGetDocumentUrl(doc.storage_path) : null;
      setActiveDocPreview({
        id: doc.id,
        fileName: doc.file_name || `${doc.doc_type}_${doc.doc_number || doc.id.slice(0, 6)}`,
        signedUrl: signedUrl || undefined,
        rows: Array.isArray(doc.line_items) && doc.line_items.length > 0 ? doc.line_items : undefined
      });
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const uploadedDocs = React.useMemo(() => {
    const withFiles = documents.filter((d) => Boolean(d.file_name || d.storage_path || d.is_correction));
    return [...withFiles].sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''));
  }, [documents]);

  const { supersededIds, versionByDocId, revisionPairs } = React.useMemo(() => {
    const sup = new Set(documents.map((d) => d.supersedes_document_id).filter(Boolean) as string[]);
    const byId = new Map(documents.map((d) => [d.id, d]));
    const verMap = new Map<string, number>();
    const countsByType = new Map<string, number>();
    const chronological = [...documents].sort(
      (a, b) => Date.parse(a.created_at || '') - Date.parse(b.created_at || '')
    );
    for (const d of chronological) {
      const key = String(d.doc_type || 'doc').toLowerCase();
      const next = (countsByType.get(key) || 0) + 1;
      countsByType.set(key, next);
      verMap.set(d.id, next);
    }
    const pairs = chronological
      .filter((d) => Boolean(d.supersedes_document_id && byId.has(d.supersedes_document_id)))
      .map((newDoc) => ({
        oldDoc: byId.get(newDoc.supersedes_document_id as string)!,
        newDoc
      }))
      .reverse();
    return { supersededIds: sup, versionByDocId: verMap, revisionPairs: pairs };
  }, [documents]);

  useEffect(() => {
    if (revisionPairs.length > 0 && !revisionPairs.some((p) => p.newDoc.id === selectedRevisionDocId)) {
      setSelectedRevisionDocId(revisionPairs[0].newDoc.id);
    }
  }, [revisionPairs, selectedRevisionDocId]);

  const activeRevision = revisionPairs.find((p) => p.newDoc.id === selectedRevisionDocId) || revisionPairs[0] || null;

  const formatDocFieldEntries = (doc: AuditDocumentRecord) => {
    const header = doc.extracted_header && typeof doc.extracted_header === 'object' ? doc.extracted_header : {};
    const custom = doc.custom_fields && typeof doc.custom_fields === 'object' ? doc.custom_fields : {};
    const entries: Array<{ key: string; label: string; value: string }> = [
      { key: 'file_name', label: 'File Name', value: doc.file_name || '—' },
      { key: 'doc_number', label: 'Document Number', value: String(doc.doc_number || header.doc_number || '—') },
      { key: 'doc_date', label: 'Document Date', value: String(doc.doc_date || header.doc_date || '—') },
      { key: 'party_name', label: 'Party Name', value: String(doc.party_name || header.party_name || '—') },
      { key: 'party_tax_id', label: 'GSTIN / Tax ID', value: String(doc.party_tax_id || header.party_tax_id || '—') },
      { key: 'traceability_key', label: 'Traceability Key', value: String(doc.traceability_key || header.traceability_key || '—') },
      {
        key: 'total_amount',
        label: 'Total Amount',
        value:
          doc.total_amount !== null && doc.total_amount !== undefined
            ? `${doc.currency || 'INR'} ${Number(doc.total_amount).toLocaleString()}`
            : '—'
      },
      { key: 'line_items_count', label: 'Line Items', value: String(Array.isArray(doc.line_items) ? doc.line_items.length : 0) },
      {
        key: 'ocr_confidence',
        label: 'OCR Confidence',
        value:
          doc.ocr_confidence !== null && doc.ocr_confidence !== undefined
            ? `${Math.round(Number(doc.ocr_confidence) * 100)}%`
            : '—'
      }
    ];

    const FIELD_ALIAS_MAP: Record<string, { key: string; label: string }> = {
      document_number: { key: 'doc_number', label: 'Document Number' },
      doc_number: { key: 'doc_number', label: 'Document Number' },
      document_date: { key: 'doc_date', label: 'Document Date' },
      doc_date: { key: 'doc_date', label: 'Document Date' },
      document_date_raw: { key: 'doc_date_raw', label: 'Raw Document Date' },
      doc_date_raw: { key: 'doc_date_raw', label: 'Raw Document Date' },
      party_name: { key: 'party_name', label: 'Party Name' },
      party_tax_id: { key: 'party_tax_id', label: 'GSTIN / Tax ID' },
      traceability_key: { key: 'traceability_key', label: 'Traceability Key' },
      total_amount: { key: 'total_amount', label: 'Total Amount' },
      total_line_quantity: { key: 'quantity', label: 'Quantity' },
      purchase_order_number: { key: 'po_number', label: 'PO Number' },
      po_number: { key: 'po_number', label: 'PO Number' },
      party_order_number: { key: 'po_number', label: 'PO Number' },
      sales_order_number: { key: 'so_number', label: 'SO Number' },
      so_number: { key: 'so_number', label: 'SO Number' },
      eway_bill_number: { key: 'ewb_number', label: 'E-Way Bill Number' },
      ewb_number: { key: 'ewb_number', label: 'E-Way Bill Number' },
      eway_bill_date: { key: 'ewb_date', label: 'E-Way Bill Date' },
      ewb_date: { key: 'ewb_date', label: 'E-Way Bill Date' },
      bank_ifsc: { key: 'bank_ifsc', label: 'Bank IFSC' },
      ifsc: { key: 'bank_ifsc', label: 'Bank IFSC' },
      bank_account_no: { key: 'bank_account_no', label: 'Bank Account No' },
      bank_account_number: { key: 'bank_account_no', label: 'Bank Account No' },
      weigh_slip_no: { key: 'weigh_slip_no', label: 'Weigh Slip No' },
      weigh_slip_number: { key: 'weigh_slip_no', label: 'Weigh Slip No' },
      buyer_state: { key: 'receiver_state', label: 'Buyer / Receiver State' },
      receiver_state: { key: 'receiver_state', label: 'Buyer / Receiver State' }
    };
    const seenKeys = new Set(entries.map((e) => e.key));
    const pushExtra = (rawKey: string, val: unknown) => {
      if (val === undefined || val === null || typeof val === 'object') return;
      const str = String(val).trim();
      if (!str) return;
      const norm = rawKey.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (norm === 'currency' || norm === 'ocr_confidence') return;
      const mapped = FIELD_ALIAS_MAP[norm] || { key: norm, label: rawKey.replace(/_/g, ' ') };
      if (seenKeys.has(mapped.key)) return;
      seenKeys.add(mapped.key);
      entries.push({ key: mapped.key, label: mapped.label, value: str });
    };

    for (const [k, v] of Object.entries(header)) {
      pushExtra(k, v);
    }
    for (const [k, v] of Object.entries(custom)) {
      pushExtra(k, v);
    }
    return entries;
  };

  const revisionDiffRows = React.useMemo(() => {
    if (!activeRevision) return [];
    const oldEntries = formatDocFieldEntries(activeRevision.oldDoc);
    const newEntries = formatDocFieldEntries(activeRevision.newDoc);
    const oldMap = new Map(oldEntries.map((e) => [e.key, e]));
    const newMap = new Map(newEntries.map((e) => [e.key, e]));
    const keys = [...new Set([...oldEntries.map((e) => e.key), ...newEntries.map((e) => e.key)])];
    return keys.map((key) => {
      const o = oldMap.get(key);
      const n = newMap.get(key);
      const oldVal = o?.value ?? '—';
      const newVal = n?.value ?? '—';
      return {
        key,
        label: n?.label || o?.label || key,
        oldVal,
        newVal,
        changed: oldVal !== newVal
      };
    });
  }, [activeRevision]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className="btn-secondary px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-white font-mono">{run.reference_key}</h2>
              {run.metadata?.extracted_reference_key && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 font-mono">
                  Doc · {run.metadata.extracted_reference_key}
                </span>
              )}
              {run.metadata?.is_duplicate_extracted_key && (
                <span className="p3-chip crit">Duplicate Extracted Key</span>
              )}
              <AuditStatusBadge status={run.overall_status} />
              <RiskTierBadge tier={run.risk_tier} />
              <ApprovalStatusBadge
                status={run.approval_status}
                currentLevel={run.current_approval_level}
                requiredLevels={run.required_approval_levels}
                rejectionCount={priorRejectionsCount}
              />
              {priorRejectionsCount > 0 && run.approval_status !== 'rejected' && (
                <span className="p3-chip crit font-semibold">
                  Rejected {priorRejectionsCount}× previously
                </span>
              )}
              {run.p4_handoff_ready && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold">
                  P4 Lot Handoff Ready
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{run.audit_type.toUpperCase()} AUDIT · {run.summary}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start">
          <button
            type="button"
            onClick={() => exportRunDetailCsv({ run, effectiveDocuments, checks, exceptions })}
            className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => exportRunDetailJson({ run, documents, effectiveDocuments, checks, exceptions, approvals, gst })}
            className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
          <div className="inline-flex rounded-xl p-1 bg-[var(--raised)] border border-[var(--line)]">
            <button
              type="button"
              onClick={() => setViewMode('intelligence')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${viewMode === 'intelligence' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Intelligence View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${viewMode === 'raw' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              <Table2 className="w-3.5 h-3.5" /> Raw Data View
            </button>
          </div>
        </div>
      </div>

      {/* Visual Score + Check Summary Strip */}
      <div className="liquid-glass rounded-2xl p-5 border border-indigo-500/20 grid grid-cols-1 md:grid-cols-3 gap-5 items-center">
        <RadialProgress
          percent={score}
          size={92}
          strokeWidth={9}
          tone={scoreTone}
          label="Overall Audit Score"
          sublabel={`${effectiveDocuments.length} effective doc(s) · ${checks.length} checks`}
        />

        <div className="md:col-span-2 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">Cross-Document Check Breakdown</span>
            <span className="text-slate-400 tabular-nums">
              Approval Progress: {run.current_approval_level} / {run.required_approval_levels} level(s)
            </span>
          </div>
          <SegmentedStatusBar
            segments={[
              { key: 'match', label: 'Matched', count: checkMatch, colorClass: 'bg-emerald-500', dotClass: 'bg-emerald-400' },
              { key: 'partial', label: 'Within Tolerance', count: checkPartial, colorClass: 'bg-amber-400', dotClass: 'bg-amber-400' },
              { key: 'mismatch', label: 'Mismatch', count: checkMismatch, colorClass: 'bg-orange-400', dotClass: 'bg-orange-400' },
              { key: 'missing', label: 'Missing', count: checkMissing, colorClass: 'bg-purple-400', dotClass: 'bg-purple-400' },
              { key: 'critical', label: 'Critical', count: checkCritical, colorClass: 'bg-rose-500', dotClass: 'bg-rose-500' }
            ]}
          />
        </div>
      </div>

      {viewMode === 'intelligence' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-white">Critical Issues & Exceptions ({exceptions.length})</h3>
              {exceptions.length === 0 ? (
                <p className="text-xs text-emerald-300">No critical or exception flags raised.</p>
              ) : (
                <div className="space-y-2">
                  {exceptions.map((exc) => {
                    const tone = statusTone(exc.severity);
                    const cardStyle =
                      tone === 'crit'
                        ? 'bg-rose-500/10 border-rose-500/35 border-l-[3px] border-l-[#ff5a6e] text-rose-100'
                        : tone === 'mis'
                          ? 'bg-orange-500/10 border-orange-500/35 border-l-[3px] border-l-[#fb923c] text-orange-100'
                          : tone === 'miss'
                            ? 'bg-purple-500/10 border-purple-500/35 border-l-[3px] border-l-[#c084fc] text-purple-100'
                            : 'bg-amber-500/10 border-amber-500/35 border-l-[3px] border-l-[#f5b83d] text-amber-100';
                    return (
                      <div key={exc.id} className={`p-3 rounded-lg border text-xs ${cardStyle}`}>
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>{exc.title}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <AuditStatusBadge status={exc.severity} />
                            <span className="uppercase text-[10px] opacity-80">{exc.resolution_status}</span>
                          </div>
                        </div>
                        <p className="mt-1 opacity-90">{exc.description}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-white">
                Variances & AI Suggested Corrections ({checks.filter((c) => c.status !== 'match').length})
              </h3>
              {checks.filter((c) => c.status !== 'match').length === 0 ? (
                <p className="text-xs text-emerald-300">All field-by-field checks matched cleanly.</p>
              ) : (
                <div className="space-y-2">
                  {checks
                    .filter((c) => c.status !== 'match')
                    .map((chk, i) => (
                      <div key={chk.id || i} className="p-3 rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{chk.check_label}</span>
                          <AuditStatusBadge status={chk.status} />
                        </div>
                        <p className="text-slate-300">{chk.variance_explanation}</p>
                        {chk.ai_suggested_correction?.field && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--line)]">
                            <span className="text-cyan-300">
                              Suggested: set <code>{chk.ai_suggested_correction.field}</code> ={' '}
                              <strong>{String(chk.ai_suggested_correction.suggested_value ?? '')}</strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => prefillSuggestion(chk.ai_suggested_correction)}
                              className="px-2 py-1 rounded bg-indigo-500/20 text-cyan-300 hover:bg-indigo-500/30 text-[11px]"
                            >
                              Prefill correction
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </div>

            {activeRevision && (
              <div className="liquid-glass rounded-xl p-4 space-y-3 border border-cyan-500/25">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <FileDiff className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-white">
                      Old vs Revised Document Diff ({revisionPairs.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {revisionPairs.length > 1 && (
                      <select
                        value={activeRevision.newDoc.id}
                        onChange={(e) => setSelectedRevisionDocId(e.target.value)}
                        className="liquid-glass-input rounded-lg px-2 py-1 text-[11px]"
                      >
                        {revisionPairs.map((pair) => (
                          <option key={pair.newDoc.id} value={pair.newDoc.id}>
                            {pair.newDoc.doc_type.toUpperCase()} · v{versionByDocId.get(pair.oldDoc.id) || 1} → v{versionByDocId.get(pair.newDoc.id) || 2}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 font-semibold">
                      {revisionDiffRows.filter((r) => r.changed && r.key !== 'file_name' && r.key !== 'ocr_confidence').length} field(s) changed
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-300 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 font-mono">
                    Old v{versionByDocId.get(activeRevision.oldDoc.id) || 1}: {activeRevision.oldDoc.file_name || activeRevision.oldDoc.doc_number || 'Original'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 font-mono">
                    New v{versionByDocId.get(activeRevision.newDoc.id) || 2}: {activeRevision.newDoc.file_name || activeRevision.newDoc.doc_number || 'Revised'}
                  </span>
                  {activeRevision.newDoc.correction_reason && (
                    <span className="text-slate-400">· {activeRevision.newDoc.correction_reason}</span>
                  )}
                </div>
                <div className="overflow-x-auto rounded-lg border border-[var(--line)]">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-[var(--raised)] text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="px-2.5 py-2 border-b border-[var(--line)]">Field</th>
                        <th className="px-2.5 py-2 border-b border-[var(--line)]">Old (v{versionByDocId.get(activeRevision.oldDoc.id) || 1})</th>
                        <th className="px-2.5 py-2 border-b border-[var(--line)]">New (v{versionByDocId.get(activeRevision.newDoc.id) || 2})</th>
                        <th className="px-2.5 py-2 border-b border-[var(--line)]">Diff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {revisionDiffRows.map((row) => (
                        <tr
                          key={row.key}
                          className={`border-b border-[var(--line)] last:border-b-0 ${row.changed ? 'bg-cyan-500/[0.06]' : ''}`}
                        >
                          <td className="px-2.5 py-1.5 font-medium text-slate-300 capitalize whitespace-nowrap">{row.label}</td>
                          <td className={`px-2.5 py-1.5 font-mono max-w-[180px] truncate ${row.changed ? 'text-amber-200/90' : 'text-slate-400'}`}>
                            {row.oldVal}
                          </td>
                          <td className={`px-2.5 py-1.5 font-mono max-w-[180px] truncate ${row.changed ? 'text-emerald-300 font-semibold' : 'text-slate-300'}`}>
                            {row.newVal}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            {row.changed ? (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/35 text-[10px] font-semibold">
                                Changed
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500">Same</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">Stored Source Documents ({uploadedDocs.length})</h3>
                </div>
                {supersededIds.size > 0 && (
                  <span className="text-[11px] text-slate-400">
                    {effectiveDocuments.length} active · {supersededIds.size} superseded
                  </span>
                )}
              </div>
              {uploadedDocs.length === 0 ? (
                <p className="text-xs text-slate-400">No uploaded files attached to this run (manual entry only).</p>
              ) : (
                <div className="space-y-2">
                  {uploadedDocs.map((doc) => {
                    const isSuperseded = supersededIds.has(doc.id);
                    const verNum = versionByDocId.get(doc.id) || 1;
                    const fieldsOpen = expandedFieldsDocId === doc.id;
                    const docFields = fieldsOpen ? formatDocFieldEntries(doc) : [];
                    return (
                      <div
                        key={doc.id}
                        className={`p-2.5 rounded-lg border space-y-2 ${
                          isSuperseded
                            ? 'bg-[var(--raised)]/40 border-[var(--line)] opacity-75'
                            : 'bg-[var(--raised)] border-cyan-500/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded bg-[var(--p3-well)] border border-[var(--p3-line)] text-[var(--p3-tx)] font-mono text-[10px] font-semibold">
                                v{verNum}
                              </span>
                              {isSuperseded ? (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                                  Old · Replaced
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-semibold">
                                  Latest · Active
                                </span>
                              )}
                              {doc.is_correction && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 text-[10px]">
                                  Revised Upload
                                </span>
                              )}
                              <p className={`font-semibold truncate ${isSuperseded ? 'text-slate-300 line-through' : 'text-white'}`}>
                                {doc.file_name || doc.doc_type}
                              </p>
                            </div>
                            <p className="text-[11px] text-slate-400 truncate">
                              {doc.doc_type.toUpperCase()}
                              {doc.doc_number ? ` · ${doc.doc_number}` : ''}
                              {doc.ocr_confidence !== null && doc.ocr_confidence !== undefined
                                ? ` · ${Math.round(Number(doc.ocr_confidence) * 100)}% OCR`
                                : ''}
                              {doc.created_at ? ` · ${new Date(doc.created_at).toLocaleString()}` : ''}
                            </p>
                            {doc.is_correction && doc.correction_reason && (
                              <p className="text-[11px] text-cyan-300/90 truncate">Note: {doc.correction_reason}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setExpandedFieldsDocId(fieldsOpen ? null : doc.id)}
                              className="btn-ghost px-2 py-1 rounded-md text-[11px] border border-[var(--line)] text-slate-200 hover:text-cyan-200"
                            >
                              {fieldsOpen ? 'Hide Fields' : 'Extracted Fields'}
                            </button>
                            {(doc.storage_path || (Array.isArray(doc.line_items) && doc.line_items.length > 0)) && (
                              <button
                                type="button"
                                disabled={loadingPreviewId === doc.id}
                                onClick={() => handleOpenStoredPreview(doc)}
                                className="btn-secondary px-2.5 py-1 rounded-md text-[11px] inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                {loadingPreviewId === doc.id ? 'Loading…' : activeDocPreview?.id === doc.id ? 'Hide' : 'View Doc'}
                              </button>
                            )}
                          </div>
                        </div>
                        {fieldsOpen && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-[var(--line)] text-[11px]">
                            {docFields.map((f) => (
                              <div key={f.key} className="p-1.5 rounded bg-black/20 border border-[var(--line)]/60">
                                <div className="text-[10px] uppercase text-slate-400">{f.label}</div>
                                <div className="font-mono text-slate-100 truncate" title={f.value}>
                                  {f.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        {activeDocPreview?.id === doc.id && (
                          <AuditDocumentPreview
                            fileName={activeDocPreview.fileName}
                            previewUrl={activeDocPreview.signedUrl}
                            sheetRows={activeDocPreview.rows}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              ref={correctionFormRef}
              onSubmit={handleApplyCorrection}
              className={`liquid-glass rounded-xl p-4 space-y-3 transition-all ${
                prefilledNotice ? 'ring-2 ring-cyan-400/70 bg-cyan-500/[0.06]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <GitCommit className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">Append Correction & Re-Verify (Same Audit)</h3>
                </div>
                <div className="flex items-center gap-1.5">
                  {prefilledNotice && (
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 font-semibold">
                      {prefilledNotice}
                    </span>
                  )}
                  <div className="inline-flex rounded-lg p-0.5 bg-[var(--raised)] border border-[var(--line)] text-[11px]">
                    <button
                      type="button"
                      onClick={() => setCorrMode('file')}
                      className={`px-2.5 py-1 rounded-md font-medium ${corrMode === 'file' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      Upload Corrected File
                    </button>
                    <button
                      type="button"
                      onClick={() => setCorrMode('field')}
                      className={`px-2.5 py-1 rounded-md font-medium ${corrMode === 'field' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      Quick Field Edit
                    </button>
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Original documents stay untouched. Upload a revised file or edit a field — checks re-run immediately and reopen Approve/Reject right here.
              </p>

              {corrMode === 'file' ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select value={correctingDocId} onChange={(e) => setCorrectingDocId(e.target.value)} className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs">
                      {effectiveDocuments.map((d) => (
                        <option key={d.id} value={d.id}>
                          Replace {d.doc_type} ({d.doc_number || 'no number'})
                        </option>
                      ))}
                    </select>
                    <label className="liquid-glass-input rounded-lg px-3 py-2 text-xs flex items-center justify-between gap-2 cursor-pointer hover:border-cyan-400/50">
                      <span className="truncate text-slate-200 inline-flex items-center gap-1.5">
                        <FileUp className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        {replacementFile
                          ? replacementFile.name
                          : selectedWaFile
                            ? `WhatsApp: ${selectedWaFile.fileName}`
                            : 'Choose revised PDF / Image / Excel'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,image/*,.csv,.xlsx,.xls"
                        className="hidden"
                        onChange={(e) => {
                          setSelectedWaFile(null);
                          setReplacementFile(e.target.files?.[0] || null);
                        }}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select value={correctingDocId} onChange={(e) => setCorrectingDocId(e.target.value)} className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs">
                    {effectiveDocuments.map((d) => (
                      <option key={d.id} value={d.id}>{d.doc_type} ({d.doc_number || 'no number'})</option>
                    ))}
                  </select>
                  <input type="text" value={corrFieldKey} onChange={(e) => setCorrFieldKey(e.target.value)} placeholder="Field key (e.g. party_tax_id, quantity)" className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs font-mono" />
                  <input type="text" required value={corrFieldValue} onChange={(e) => setCorrFieldValue(e.target.value)} placeholder="Corrected value" className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs" />
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input type="text" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Reason / note for replacement or edit" className="liquid-glass-input flex-1 rounded-lg px-2.5 py-2 text-xs" />
                <button type="submit" disabled={busy} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold shrink-0">
                  {busy ? 'Re-Verifying…' : corrMode === 'file' ? 'Upload & Re-Verify' : 'Append & Re-Verify'}
                </button>
              </div>
              {correctionFeedback && (
                <div
                  className={`p-2 rounded-lg border text-[11px] ${
                    correctionFeedback.ok
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
                  }`}
                >
                  {correctionFeedback.text}{' '}
                  {correctionFeedback.ok && (
                    <>
                      Current status: <strong>{run.overall_status}</strong> ({score.toFixed(0)}%).
                    </>
                  )}
                </div>
              )}
            </form>
          </div>

          <div className="space-y-4">
            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">Human Approval Decision</h3>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {priorRejectionsCount > 0 && run.approval_status !== 'rejected' && (
                    <span className="p3-chip crit text-[10.5px]">Rejected {priorRejectionsCount}× previously</span>
                  )}
                  <ApprovalStatusBadge
                    status={run.approval_status}
                    currentLevel={run.current_approval_level}
                    requiredLevels={run.required_approval_levels}
                    rejectionCount={priorRejectionsCount}
                  />
                </div>
              </div>

              {/* Stepper for multi-level approvals */}
              <div className="flex items-center gap-1.5">
                {Array.from({ length: run.required_approval_levels }).map((_, idx) => {
                  const done = run.current_approval_level > idx || run.approval_status === 'approved';
                  return (
                    <div
                      key={idx}
                      className={`flex-1 h-1.5 rounded-full ${done ? 'bg-emerald-400' : 'bg-[var(--raised)]'}`}
                      title={`Level ${idx + 1}`}
                    />
                  );
                })}
              </div>

              {run.approval_status === 'rejected' && (
                <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-[11px] text-rose-100 space-y-1">
                  <div className="flex items-center justify-between gap-2 font-semibold text-rose-200">
                    <span className="inline-flex items-center gap-1.5">
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      Currently Rejected ({priorRejectionsCount || 1}×)
                    </span>
                    {run.metadata?.last_rejected_at && (
                      <span className="text-[10px] font-normal text-rose-200/80">
                        {new Date(run.metadata.last_rejected_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {run.metadata?.last_rejection_reason && (
                    <p className="text-rose-100/90 break-words">
                      <strong>Reason:</strong> {run.metadata.last_rejection_reason}
                    </p>
                  )}
                  <p className="text-[10px] text-rose-200/80">
                    Awaiting revised documents — upload a replacement file on the left to re-verify, then approve.
                  </p>
                </div>
              )}

              {run.approval_status === 'approved' && (
                <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-[11px] text-emerald-100 flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  Audit Approved ({run.current_approval_level}/{run.required_approval_levels} level{run.required_approval_levels > 1 ? 's' : ''})
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Decision Reason <span className="text-rose-300">(Required)</span>
                </label>
                <textarea
                  rows={2}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Enter approval reason (to approve) or rejection reason (to reject)..."
                  className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>

              {/* Counterparty alert channels on rejection */}
              <div className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-200">
                    Notify {run.audit_type === 'sales' ? 'Customer' : 'Vendor'} on Reject
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={sendEmailAlert} onChange={(e) => setSendEmailAlert(e.target.checked)} className="rounded border-slate-600" />
                    <Mail className="w-3 h-3 text-cyan-400 shrink-0" />
                    <input
                      type="email"
                      value={notifyEmail}
                      onChange={(e) => setNotifyEmail(e.target.value)}
                      placeholder="Party email address"
                      className="liquid-glass-input flex-1 rounded px-2 py-1 text-[11px]"
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={sendWhatsappAlert} onChange={(e) => setSendWhatsappAlert(e.target.checked)} className="rounded border-slate-600" />
                    <MessageSquare className="w-3 h-3 text-emerald-400 shrink-0" />
                    <input
                      type="text"
                      value={notifyWhatsapp}
                      onChange={(e) => setNotifyWhatsapp(e.target.value)}
                      placeholder="WhatsApp (+91...)"
                      className="liquid-glass-input flex-1 rounded px-2 py-1 text-[11px] font-mono"
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDecision('approve')}
                  className="w-full py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white flex items-center justify-center gap-1.5"
                >
                  {pendingDecision === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  {pendingDecision === 'approve'
                    ? 'Recording Approval…'
                    : run.required_approval_levels > 1 && run.current_approval_level + 1 < run.required_approval_levels
                      ? `Approve Level ${run.current_approval_level + 1} of ${run.required_approval_levels}`
                      : 'Approve Audit'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDecision('reject')}
                  className={`w-full py-2 rounded-lg text-xs font-semibold disabled:opacity-60 flex items-center justify-center gap-1.5 ${
                    run.approval_status === 'rejected'
                      ? 'bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200'
                      : 'bg-rose-600/80 hover:bg-rose-600 text-white'
                  }`}
                >
                  {pendingDecision === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                  {pendingDecision === 'reject'
                    ? 'Rejecting & Notifying…'
                    : run.approval_status === 'rejected'
                      ? 'Re-Reject & Send Another Notice'
                      : 'Reject & Notify Party'}
                </button>
                {decisionFeedback && (
                  <div
                    className={`p-2 rounded-lg border text-[11px] text-center ${
                      decisionFeedback.ok
                        ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-200'
                        : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    {!decisionFeedback.ok && <AlertTriangle className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />}
                    {decisionFeedback.text}
                  </div>
                )}
              </div>
            </div>

            {approvals.length > 0 && (
              <div className="liquid-glass rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white uppercase tracking-wider">Audit & Approval Trail ({approvals.length})</h3>
                  {priorRejectionsCount > 0 && (
                    <span className="text-[10.5px] font-semibold text-rose-300">{priorRejectionsCount} rejection(s)</span>
                  )}
                </div>
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {approvals.slice(0, 15).map((ev) => (
                    <div
                      key={ev.id}
                      className={`p-2 rounded-lg border text-[11px] space-y-0.5 ${
                        ev.event_type === 'rejected'
                          ? 'bg-rose-500/10 border-rose-500/35'
                          : 'bg-[var(--raised)] border-[var(--line)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-semibold uppercase ${ev.event_type === 'rejected' ? 'text-rose-300' : 'text-cyan-300'}`}>
                          {ev.event_type}
                        </span>
                        <span className="text-[10px] text-slate-400">{new Date(ev.created_at).toLocaleTimeString()}</span>
                      </div>
                      <p className="text-slate-300">{ev.actor_name || 'System'} · {ev.decision}</p>
                      {(ev.comments || ev.reviewer_note) && (
                        <p className="text-slate-300 break-words">
                          <span className="font-semibold text-slate-200">
                            {ev.event_type === 'rejected' ? 'Rejection reason:' : 'Approval reason:'}
                          </span>{' '}
                          {ev.comments || ev.reviewer_note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {orgId && (
              <div className="liquid-glass rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                    WhatsApp Replies &amp; Docs ({waThread.length})
                  </h3>
                  <button
                    type="button"
                    disabled={loadingWaThread}
                    onClick={loadWaThread}
                    className="btn-secondary px-2 py-0.5 rounded text-[10.5px] inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-2.5 h-2.5 ${loadingWaThread ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {waThread.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    No WhatsApp replies or documents received for this counterparty yet.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {waThread.map((m) => {
                      const atts = Array.isArray(m.metadata?.attachments) ? m.metadata.attachments : [];
                      return (
                        <div
                          key={m.id}
                          className={`p-2 rounded-lg border text-[11px] space-y-1.5 ${
                            m.direction === 'inbound'
                              ? 'bg-emerald-500/10 border-emerald-500/30'
                              : 'bg-[var(--raised)] border-[var(--line)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`font-semibold uppercase text-[10px] ${m.direction === 'inbound' ? 'text-emerald-300' : 'text-cyan-300'}`}>
                              {m.direction === 'inbound' ? `Reply · ${m.party_name || m.recipient_phone}` : `Sent · ${m.delivery_state}`}
                            </span>
                            <span className="text-[10px] text-slate-400">{new Date(m.created_at).toLocaleString()}</span>
                          </div>
                          {m.message_body && (
                            <p className="text-slate-200 whitespace-pre-wrap break-words">{m.message_body}</p>
                          )}
                          {atts.map((att, idx) => {
                            const key = `${m.id}-${idx}`;
                            const isPreviewOpen = waPreviewAtt?.key === key;
                            return (
                              <div key={key} className="space-y-1.5">
                                <div className="p-1.5 rounded bg-black/25 border border-[var(--line)] flex items-center justify-between gap-1.5">
                                  <span className="inline-flex items-center gap-1 text-slate-200 truncate">
                                    <FileText className="w-3 h-3 text-cyan-300 shrink-0" />
                                    <span className="truncate">{att.file_name}</span>
                                  </span>
                                  {att.storage_path ? (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={loadingWaPreviewKey === key}
                                        onClick={() => handleOpenWaAttachmentPreview(key, att)}
                                        className="btn-secondary px-1.5 py-0.5 rounded text-[10px] inline-flex items-center gap-1"
                                      >
                                        <Eye className="w-2.5 h-2.5" />
                                        {isPreviewOpen ? 'Hide' : 'View'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => attachWhatsappDocForReverify(att)}
                                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 hover:bg-cyan-500/30"
                                      >
                                        Use &amp; Re-Verify
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[10px] text-rose-300 shrink-0">{att.download_error || 'Unavailable'}</span>
                                  )}
                                </div>
                                {isPreviewOpen && waPreviewAtt && (
                                  <AuditDocumentPreview fileName={waPreviewAtt.fileName} previewUrl={waPreviewAtt.signedUrl} />
                                )}
                              </div>
                            );
                          })}
                          {m.error_detail && <p className="text-[10px] text-rose-300">{m.error_detail}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}

                {Boolean(notifyWhatsapp || counterpartyContact?.whatsapp_phone) && (
                  <div className="pt-1 border-t border-[var(--line)] space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>24h customer reply window:</span>
                      <span className={waWindowOpen ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                        {waWindowOpen ? 'Open (free-form enabled)' : 'Closed (use Reject button to send template)'}
                      </span>
                    </div>
                    {waWindowOpen && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={waReplyText}
                          onChange={(e) => setWaReplyText(e.target.value)}
                          placeholder="Reply via WhatsApp..."
                          className="liquid-glass-input flex-1 rounded px-2 py-1 text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={waSendingReply || !waReplyText.trim()}
                          onClick={handleSendWaReply}
                          className="glass-btn-primary px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1"
                        >
                          {waSendingReply ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                          Send
                        </button>
                      </div>
                    )}
                    {waThreadMsg && (
                      <p className={`text-[10.5px] ${waThreadMsg.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {waThreadMsg.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {gst.length > 0 && (
              <div className="liquid-glass rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-semibold text-white">Linked GST Checks ({gst.length})</h3>
                {gst.map((g) => (
                  <div key={g.id} className="p-2 rounded bg-[var(--raised)] text-xs flex items-center justify-between">
                    <span>{g.return_type} · {g.invoice_number}</span>
                    <AuditStatusBadge status={g.recon_status === 'matched' ? 'match' : g.recon_status === 'different' ? 'different' : 'missing'} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p3-card pt-4 pb-2 overflow-hidden">
            <div className="px-6 pb-3 border-b border-[var(--p3-line)] flex items-center justify-between">
              <h3 className="p3-font-display text-sm font-bold text-white">Side-by-Side Field Comparison</h3>
              <span className="text-[11px] text-[#5b76aa]">{checks.length} checks</span>
            </div>
            <div className="overflow-x-auto">
              <table className="p3-table min-w-[780px]">
                <thead>
                  <tr>
                    <th>Field / Rule</th>
                    <th>Mode</th>
                    {docTypes.map((dt) => (
                      <th key={dt}>{dt}</th>
                    ))}
                    <th>Result</th>
                    <th>Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {checks.map((chk, idx) => {
                    const accent = statusTone(chk.status);
                    return (
                      <tr key={chk.id || idx} data-accent={accent}>
                        <td className="font-semibold text-white text-xs">{chk.check_label}</td>
                        <td className="text-[#5b76aa] uppercase text-[10.5px] font-bold">{chk.comparison_mode}</td>
                        {docTypes.map((dt) => (
                          <td key={dt} className="text-slate-200 font-mono text-xs">
                            {chk.values_by_doc?.[dt] !== undefined ? String(chk.values_by_doc[dt]) : '—'}
                          </td>
                        ))}
                        <td><AuditStatusBadge status={chk.status} /></td>
                        <td className="text-xs text-[#8da5d6]">{chk.variance_explanation}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Row-by-row Extracted Line Items per Effective Document */}
          <div className="liquid-glass rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Extracted Line Items (Row-by-Row)</h3>
              <span className="text-[11px] text-slate-400">
                {effectiveDocuments.reduce((acc, d) => acc + (Array.isArray(d.line_items) ? d.line_items.length : 0), 0)} total item row(s)
              </span>
            </div>
            {effectiveDocuments.every((d) => !Array.isArray(d.line_items) || d.line_items.length === 0) ? (
              <p className="text-xs text-slate-400">No itemized table rows extracted for these documents (header totals only).</p>
            ) : (
              <div className="space-y-4">
                {effectiveDocuments
                  .filter((d) => Array.isArray(d.line_items) && d.line_items.length > 0)
                  .map((doc) => {
                    const items = doc.line_items;
                    const first = items[0] || {};
                    const isStandardOcr =
                      first.item_description !== undefined || first.hsn_sac !== undefined || first.unit_price !== undefined;
                    const stdCols: Array<{ key: string; label: string }> = [
                      { key: 'line_number', label: '#' },
                      { key: 'item_description', label: 'Description' },
                      { key: 'hsn_sac', label: 'HSN/SAC' },
                      { key: 'traceability_key', label: 'Batch/Lot' },
                      { key: 'quantity', label: 'Qty' },
                      { key: 'unit', label: 'Unit' },
                      { key: 'unit_price', label: 'Rate' },
                      { key: 'taxable_value', label: 'Taxable' },
                      { key: 'tax_rate', label: 'Tax %' },
                      { key: 'cgst', label: 'CGST' },
                      { key: 'sgst', label: 'SGST' },
                      { key: 'igst', label: 'IGST' },
                      { key: 'total_amount', label: 'Total' },
                      { key: 'page', label: 'Pg' }
                    ];
                    const cols = isStandardOcr
                      ? stdCols
                      : Object.keys(first)
                          .slice(0, 12)
                          .map((k) => ({ key: k, label: k }));

                    return (
                      <div key={doc.id} className="rounded-xl border border-[var(--line)] overflow-hidden">
                        <div className="px-3 py-2 bg-[var(--raised)]/80 border-b border-[var(--line)] flex items-center justify-between text-xs">
                          <span className="font-semibold text-white">
                            {doc.doc_type} · {doc.doc_number || doc.file_name || doc.id.slice(0, 6)}
                          </span>
                          <span className="text-[11px] text-cyan-300 tabular-nums">{items.length} row(s)</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="p3-table min-w-[760px]">
                            <thead>
                              <tr>
                                {cols.map((c) => (
                                  <th key={c.key} className="whitespace-nowrap">{c.label}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {items.map((row, rIdx) => (
                                <tr key={rIdx} data-accent="pend">
                                  {cols.map((c) => (
                                    <td key={c.key} className="text-xs text-slate-200 font-mono whitespace-nowrap">
                                      {row[c.key] !== undefined && row[c.key] !== null && String(row[c.key]) !== ''
                                        ? String(row[c.key])
                                        : '—'}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="liquid-glass rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Document Versions (Append-Only: {documents.length})</h3>
              </div>
              {documents.map((doc, dIdx) => {
                const src = doc.source_data as Record<string, any> | undefined;
                const prevDoc = doc.supersedes_document_id
                  ? documents.find((p) => p.id === doc.supersedes_document_id)
                  : undefined;
                const hdr = (doc.extracted_header || {}) as Record<string, unknown>;
                const prevHdr = (prevDoc?.extracted_header || {}) as Record<string, unknown>;
                const diffEntries = prevDoc
                  ? Object.keys({ ...prevHdr, ...hdr })
                      .filter((k) => String(prevHdr[k] ?? '') !== String(hdr[k] ?? ''))
                      .map((k) => ({ key: k, before: prevHdr[k], after: hdr[k] }))
                  : [];
                const diag = src?.diagnostics as
                  | {
                      unreadable_fields?: string[];
                      ambiguous_fields?: string[];
                      conflicting_values?: Array<{ field?: string; note?: string }>;
                      extraction_warnings?: string[];
                    }
                  | undefined;
                const evidenceEntries = src?.field_evidence
                  ? Object.entries(src.field_evidence as Record<string, { raw_value?: string | null; confidence?: number; page?: number; status?: string; source_snippet?: string }>)
                  : [];

                return (
                  <div key={doc.id} className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {doc.doc_type} · {doc.doc_number || '(no number)'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {doc.ocr_confidence !== null && doc.ocr_confidence !== undefined && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-cyan-300 tabular-nums">
                            OCR {(Number(doc.ocr_confidence) * 100).toFixed(0)}%
                          </span>
                        )}
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded ${
                            doc.is_correction ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30' : 'bg-slate-700 text-slate-200'
                          }`}
                        >
                          {doc.is_correction ? `Correction v${dIdx + 1}` : `Original (${doc.source_mode.toUpperCase()})`}
                        </span>
                      </div>
                    </div>
                    {doc.correction_reason && <p className="text-cyan-300 text-[11px]">Reason: {doc.correction_reason}</p>}
                    <p className="text-[11px] text-slate-400">
                      Party: {doc.party_name || '—'} · Tax ID: {doc.party_tax_id || '—'} · Amount: {doc.total_amount ?? '—'}
                      {hdr.quantity !== undefined && hdr.quantity !== '' ? ` · Qty: ${String(hdr.quantity)} ${String(hdr.uom || '')}` : ''}
                      {hdr.unit_rate !== undefined && hdr.unit_rate !== '' ? ` · Rate: ${String(hdr.unit_rate)}` : ''}
                      {doc.traceability_key ? ` · Key: ${doc.traceability_key}` : ''}
                    </p>
                    {diffEntries.length > 0 && (
                      <div className="p-2 rounded bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-100 space-y-0.5">
                        {diffEntries.map((df) => (
                          <div key={df.key} className="font-mono">
                            <span className="text-cyan-300">{df.key}</span>:{' '}
                            <span className="line-through text-rose-300/80">{String(df.before ?? '—')}</span>{' '}
                            → <span className="text-emerald-300 font-semibold">{String(df.after ?? '—')}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {src?.document_metadata?.detected_document_type && (
                      <p className="text-[10px] text-slate-400">
                        Detected: <span className="text-slate-200">{String(src.document_metadata.detected_document_type)}</span>
                        {src.document_metadata.detected_document_subtype ? ` (${String(src.document_metadata.detected_document_subtype)})` : ''}
                        {' · '}Pages: {doc.page_count || 1}
                      </p>
                    )}
                    {diag && ((diag.unreadable_fields?.length || 0) > 0 || (diag.ambiguous_fields?.length || 0) > 0 || (diag.conflicting_values?.length || 0) > 0) && (
                      <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 space-y-0.5">
                        {diag.unreadable_fields && diag.unreadable_fields.length > 0 && (
                          <p>Unreadable: {diag.unreadable_fields.join(', ')}</p>
                        )}
                        {diag.ambiguous_fields && diag.ambiguous_fields.length > 0 && (
                          <p>Ambiguous: {diag.ambiguous_fields.join(', ')}</p>
                        )}
                        {diag.conflicting_values?.map((c, idx) => (
                          <p key={idx}>Conflict ({c.field || 'value'}): {c.note || 'Multiple values printed'}</p>
                        ))}
                      </div>
                    )}
                    {evidenceEntries.length > 0 && (
                      <details className="text-[11px] text-slate-300">
                        <summary className="cursor-pointer text-cyan-300 hover:text-cyan-200">
                          Field Evidence ({evidenceEntries.length} fields)
                        </summary>
                        <div className="mt-1.5 max-h-40 overflow-auto space-y-1 pl-2 border-l border-[var(--line)]">
                          {evidenceEntries.slice(0, 16).map(([k, ev]) => (
                            <div key={k} className="text-[10px] text-slate-300">
                              <span className="font-mono text-white">{k}</span>: {ev.raw_value ?? 'null'}{' '}
                              <span className="text-slate-400">
                                ({ev.status || 'extracted'}, p.{ev.page || 1}, {Math.round(Number(ev.confidence || 0) * 100)}%)
                              </span>
                              {ev.source_snippet && <span className="text-slate-500"> — “{ev.source_snippet}”</span>}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                    {doc.storage_path && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--line)]">
                        <span className="text-[10px] text-slate-400 font-mono truncate">{doc.storage_path}</span>
                        <button
                          type="button"
                          disabled={loadingPreviewId === doc.id}
                          onClick={() => handleOpenStoredPreview(doc)}
                          className="text-[11px] text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 shrink-0"
                        >
                          <Eye className="w-3 h-3" />
                          {loadingPreviewId === doc.id ? 'Loading…' : activeDocPreview?.id === doc.id ? 'Hide' : 'View File'}
                        </button>
                      </div>
                    )}
                    {activeDocPreview?.id === doc.id && (
                      <AuditDocumentPreview
                        fileName={activeDocPreview.fileName}
                        previewUrl={activeDocPreview.signedUrl}
                        sheetRows={activeDocPreview.rows}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="liquid-glass rounded-xl p-4 space-y-2.5">
              <h3 className="text-sm font-semibold text-white">Approval & Audit Event Trail ({approvals.length})</h3>
              {approvals.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white uppercase text-[11px]">{ev.event_type}</span>
                    <span className="text-[11px] text-slate-400">{new Date(ev.created_at).toLocaleString()}</span>
                  </div>
                  <p className="text-slate-300">Actor: {ev.actor_name || 'System'} ({ev.actor_role || 'operator'}) · Decision: {ev.decision}</p>
                  {ev.reviewer_note && <p className="text-amber-300 text-[11px]">Reviewer note: {ev.reviewer_note}</p>}
                  {ev.comments && <p className="text-slate-400 text-[11px]">{ev.comments}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
