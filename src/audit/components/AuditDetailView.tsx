import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  FileUp,
  GitCommit,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Table2,
  XCircle
} from 'lucide-react';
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
  hasWebhook?: boolean;
  onBack: () => void;
  onCorrectDocument: (payload: {
    originalDocumentId: string;
    docType?: string;
    correctedFields?: Record<string, unknown>;
    correctionReason: string;
    replacementFile?: File;
  }) => Promise<{ ok: boolean; error?: string } | void>;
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
  run,
  documents,
  effectiveDocuments,
  checks,
  exceptions,
  approvals,
  gst,
  masterParties = [],
  counterpartyContact,
  hasWebhook = false,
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
  const [corrFieldKey, setCorrFieldKey] = useState('party_tax_id');
  const [corrFieldValue, setCorrFieldValue] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [prefilledNotice, setPrefilledNotice] = useState('');
  const [correctionFeedback, setCorrectionFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [decisionFeedback, setDecisionFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const correctionFormRef = useRef<HTMLFormElement>(null);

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
  }, [run.id]);

  useEffect(() => {
    if (!correctionFeedback) return;
    const t = window.setTimeout(() => setCorrectionFeedback(null), 6500);
    return () => window.clearTimeout(t);
  }, [correctionFeedback]);

  const docTypes = effectiveDocuments.map((d) => d.doc_type);
  const requireReviewerNote = Boolean(run.ai_recommendation?.require_reviewer_note);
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
    if (decision === 'reject' && !trimmedNote) {
      setDecisionFeedback({
        ok: false,
        text: 'Please enter the mismatch / decision note before rejecting this audit.'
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
    if (corrMode === 'file' && !replacementFile) {
      setCorrectionFeedback({ ok: false, text: 'Choose a corrected PDF, image, or spreadsheet file first.' });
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
          ? { replacementFile: replacementFile || undefined }
          : { correctedFields: { [corrFieldKey]: corrFieldValue } }),
        correctionReason:
          corrReason ||
          (corrMode === 'file' ? `Uploaded revised ${targetDoc?.doc_type || 'document'}` : 'Reviewer correction')
      });
      if (res && !res.ok) {
        setCorrectionFeedback({ ok: false, text: res.error || 'Could not apply correction.' });
      } else {
        setReplacementFile(null);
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

  const uploadedDocs = documents.filter((d) => Boolean(d.file_name || d.storage_path));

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

            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">Stored Source Documents ({uploadedDocs.length})</h3>
                </div>
              </div>
              {uploadedDocs.length === 0 ? (
                <p className="text-xs text-slate-400">No uploaded files attached to this run (manual entry only).</p>
              ) : (
                <div className="space-y-2">
                  {uploadedDocs.map((doc) => (
                    <div key={doc.id} className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{doc.file_name || doc.doc_type}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {doc.doc_type} · {doc.storage_path ? doc.storage_path : 'Metadata only'}
                          </p>
                        </div>
                        {(doc.storage_path || (Array.isArray(doc.line_items) && doc.line_items.length > 0)) && (
                          <button
                            type="button"
                            disabled={loadingPreviewId === doc.id}
                            onClick={() => handleOpenStoredPreview(doc)}
                            className="btn-secondary px-2.5 py-1 rounded-md text-[11px] inline-flex items-center gap-1 shrink-0"
                          >
                            <Eye className="w-3 h-3" />
                            {loadingPreviewId === doc.id ? 'Loading…' : activeDocPreview?.id === doc.id ? 'Hide' : 'View Doc'}
                          </button>
                        )}
                      </div>
                      {activeDocPreview?.id === doc.id && (
                        <AuditDocumentPreview
                          fileName={activeDocPreview.fileName}
                          previewUrl={activeDocPreview.signedUrl}
                          sheetRows={activeDocPreview.rows}
                        />
                      )}
                    </div>
                  ))}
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
                        {replacementFile ? replacementFile.name : 'Choose revised PDF / Image / Excel'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,image/*,.csv,.xlsx,.xls"
                        className="hidden"
                        onChange={(e) => setReplacementFile(e.target.files?.[0] || null)}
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
              <p className="text-xs text-slate-400">
                AI recommends: <strong className="text-white uppercase">{run.ai_recommendation?.recommendation || 'review'}</strong>.
              </p>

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

              {requireReviewerNote && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11px] text-red-200">
                  High-risk Enterprise run: a <strong>reviewer note</strong> is required before approving.
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Decision Note / Reason{' '}
                  <span className="text-rose-300">
                    ({requireReviewerNote ? 'Required to Approve High-Risk or Reject' : 'Required to Reject · Optional to Approve'})
                  </span>
                </label>
                <textarea
                  rows={2}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Enter risk review note (for approve) or mismatch reason (for reject)..."
                  className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>

              {/* Counterparty alert channels on rejection */}
              <div className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-200">
                    Notify {run.audit_type === 'sales' ? 'Customer' : 'Vendor'} on Reject
                    {counterpartyContact?.source && (
                      <span className="ml-1.5 text-[10px] font-normal text-[#8da5d6]">
                        ({counterpartyContact.source})
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] ${hasWebhook ? 'text-cyan-300' : 'text-amber-300'}`}>
                    {hasWebhook ? 'Webhook Active' : 'No Webhook URL'}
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
                        <p className="text-slate-300 break-words">{ev.comments || ev.reviewer_note}</p>
                      )}
                    </div>
                  ))}
                </div>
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
