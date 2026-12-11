import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  GitCommit,
  Layers,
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
  AuditRun
} from '../types';
import { ApprovalStatusBadge, AuditStatusBadge, RiskTierBadge } from './AuditStatusBadge';

interface AuditDetailViewProps {
  run: AuditRun;
  documents: AuditDocumentRecord[];
  effectiveDocuments: AuditDocumentRecord[];
  checks: AuditCheck[];
  exceptions: AuditException[];
  approvals: AuditApprovalEvent[];
  gst: AuditGstRecord[];
  onBack: () => void;
  onCorrectDocument: (payload: {
    originalDocumentId: string;
    correctedFields: Record<string, unknown>;
    correctionReason: string;
  }) => Promise<void>;
  onDecide: (payload: {
    decision: 'approve' | 'reject' | 'request_correction';
    reviewerNote: string;
    comments: string;
  }) => Promise<void>;
}

export const AuditDetailView: React.FC<AuditDetailViewProps> = ({
  run,
  documents,
  effectiveDocuments,
  checks,
  exceptions,
  approvals,
  gst,
  onBack,
  onCorrectDocument,
  onDecide
}) => {
  const [viewMode, setViewMode] = useState<'intelligence' | 'raw'>('intelligence');
  const [reviewerNote, setReviewerNote] = useState('');
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);

  const [correctingDocId, setCorrectingDocId] = useState<string>(effectiveDocuments[0]?.id || '');
  const [corrFieldKey, setCorrFieldKey] = useState('party_tax_id');
  const [corrFieldValue, setCorrFieldValue] = useState('');
  const [corrReason, setCorrReason] = useState('');

  const docTypes = effectiveDocuments.map((d) => d.doc_type);
  const requireReviewerNote = Boolean(run.ai_recommendation?.require_reviewer_note);

  const handleDecision = async (decision: 'approve' | 'reject' | 'request_correction') => {
    setBusy(true);
    try {
      await onDecide({ decision, reviewerNote, comments });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingDocId || !corrFieldKey) return;
    setBusy(true);
    try {
      await onCorrectDocument({
        originalDocumentId: correctingDocId,
        correctedFields: { [corrFieldKey]: corrFieldValue },
        correctionReason: corrReason || 'Reviewer correction'
      });
      setCorrFieldValue('');
      setCorrReason('');
    } finally {
      setBusy(false);
    }
  };

  const prefillSuggestion = (sugg: { field?: string; suggested_value?: unknown; doc_type?: string }) => {
    if (sugg.field) setCorrFieldKey(sugg.field);
    if (sugg.suggested_value !== undefined) setCorrFieldValue(String(sugg.suggested_value));
    if (sugg.doc_type) {
      const matchDoc = effectiveDocuments.find((d) => d.doc_type === sugg.doc_type);
      if (matchDoc) setCorrectingDocId(matchDoc.id);
    }
    setCorrReason('Applied AI suggested correction');
  };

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
              <AuditStatusBadge status={run.overall_status} />
              <RiskTierBadge tier={run.risk_tier} />
              <ApprovalStatusBadge
                status={run.approval_status}
                currentLevel={run.current_approval_level}
                requiredLevels={run.required_approval_levels}
              />
              {run.p4_handoff_ready && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold">
                  P4 Lot Handoff Ready
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {run.audit_type.toUpperCase()} AUDIT · Score: <strong className="text-white">{Number(run.audit_score).toFixed(1)}%</strong> · {run.summary}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl p-1 bg-[var(--raised)] border border-[var(--line)] self-start">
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

      {viewMode === 'intelligence' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-white">Critical Issues & Exceptions ({exceptions.length})</h3>
              {exceptions.length === 0 ? (
                <p className="text-xs text-emerald-300">No critical or exception flags raised.</p>
              ) : (
                <div className="space-y-2">
                  {exceptions.map((exc) => (
                    <div
                      key={exc.id}
                      className={`p-3 rounded-lg border text-xs ${
                        exc.severity === 'critical'
                          ? 'bg-red-500/10 border-red-500/40 text-red-200'
                          : exc.severity === 'mismatch'
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>{exc.title}</span>
                        <span className="uppercase text-[10px]">{exc.severity} · {exc.resolution_status}</span>
                      </div>
                      <p className="mt-1 opacity-90">{exc.description}</p>
                    </div>
                  ))}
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

            <form onSubmit={handleApplyCorrection} className="liquid-glass rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <GitCommit className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Append Correction (Beside Original)</h3>
              </div>
              <p className="text-xs text-slate-400">
                Original documents are preserved; submitting appends a new corrected version and re-runs all checks.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select value={correctingDocId} onChange={(e) => setCorrectingDocId(e.target.value)} className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs">
                  {effectiveDocuments.map((d) => (
                    <option key={d.id} value={d.id}>{d.doc_type} ({d.doc_number || 'no number'})</option>
                  ))}
                </select>
                <input type="text" value={corrFieldKey} onChange={(e) => setCorrFieldKey(e.target.value)} placeholder="Field key (e.g. party_tax_id, quantity)" className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs font-mono" />
                <input type="text" required value={corrFieldValue} onChange={(e) => setCorrFieldValue(e.target.value)} placeholder="Corrected value" className="liquid-glass-input rounded-lg px-2.5 py-2 text-xs" />
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input type="text" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Reason for correction" className="liquid-glass-input flex-1 rounded-lg px-2.5 py-2 text-xs" />
                <button type="submit" disabled={busy} className="btn-secondary px-4 py-2 rounded-lg text-xs font-semibold">
                  {busy ? 'Saving…' : 'Append & Re-Verify'}
                </button>
              </div>
            </form>
          </div>

          <div className="space-y-4">
            <div className="liquid-glass rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Human Approval Decision</h3>
              </div>
              <p className="text-xs text-slate-400">
                AI recommends: <strong className="text-white uppercase">{run.ai_recommendation?.recommendation || 'review'}</strong>.
                Approval level {run.current_approval_level} / {run.required_approval_levels}.
              </p>

              {requireReviewerNote && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11px] text-red-200">
                  High-risk Enterprise run: a <strong>reviewer note</strong> is required before approving.
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Reviewer Note {requireReviewerNote ? '(Required for Approve)' : '(Optional)'}
                </label>
                <input type="text" value={reviewerNote} onChange={(e) => setReviewerNote(e.target.value)} placeholder="Risk review / verification note" className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs" />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Comments</label>
                <textarea rows={2} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Decision rationale..." className="liquid-glass-input w-full rounded-lg px-3 py-2 text-xs" />
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => handleDecision('approve')} className="w-full py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {run.required_approval_levels > 1 && run.current_approval_level + 1 < run.required_approval_levels
                    ? `Approve Level ${run.current_approval_level + 1} of ${run.required_approval_levels}`
                    : 'Approve Audit'}
                </button>
                <button type="button" disabled={busy} onClick={() => handleDecision('request_correction')} className="btn-secondary w-full py-2 rounded-lg text-xs font-medium">
                  Request Correction
                </button>
                <button type="button" disabled={busy} onClick={() => handleDecision('reject')} className="w-full py-2 rounded-lg text-xs font-semibold bg-rose-600/80 hover:bg-rose-600 text-white flex items-center justify-center gap-1.5">
                  <XCircle className="w-4 h-4" /> Reject Audit
                </button>
              </div>
            </div>

            {gst.length > 0 && (
              <div className="liquid-glass rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-semibold text-white">Linked GST Checks ({gst.length})</h3>
                {gst.map((g) => (
                  <div key={g.id} className="p-2 rounded bg-[var(--raised)] text-xs flex items-center justify-between">
                    <span>{g.return_type} · {g.invoice_number}</span>
                    <AuditStatusBadge status={g.recon_status === 'matched' ? 'match' : g.recon_status === 'different' ? 'mismatch' : 'missing'} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="liquid-glass rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--line)]">
              <h3 className="text-sm font-semibold text-white">Side-by-Side Field Comparison</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--raised)] text-slate-400 uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-2.5">Field / Rule</th>
                    <th className="px-4 py-2.5">Mode</th>
                    {docTypes.map((dt) => (
                      <th key={dt} className="px-4 py-2.5">{dt}</th>
                    ))}
                    <th className="px-4 py-2.5">Result</th>
                    <th className="px-4 py-2.5">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {checks.map((chk, idx) => (
                    <tr key={chk.id || idx}>
                      <td className="px-4 py-2.5 font-medium text-white">{chk.check_label}</td>
                      <td className="px-4 py-2.5 text-slate-400 uppercase text-[10px]">{chk.comparison_mode}</td>
                      {docTypes.map((dt) => (
                        <td key={dt} className="px-4 py-2.5 text-slate-200 font-mono">
                          {chk.values_by_doc?.[dt] !== undefined ? String(chk.values_by_doc[dt]) : '—'}
                        </td>
                      ))}
                      <td className="px-4 py-2.5"><AuditStatusBadge status={chk.status} /></td>
                      <td className="px-4 py-2.5 text-slate-300">{chk.variance_explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="liquid-glass rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Document Versions (Append-Only: {documents.length})</h3>
              </div>
              {documents.map((doc) => (
                <div key={doc.id} className="p-2.5 rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{doc.doc_type} · {doc.doc_number || '(no number)'}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-200">
                      {doc.is_correction ? 'Correction entry' : doc.source_mode.toUpperCase()}
                    </span>
                  </div>
                  {doc.correction_reason && <p className="text-cyan-300 text-[11px]">Reason: {doc.correction_reason}</p>}
                  <p className="text-[11px] text-slate-400">
                    Party: {doc.party_name || '—'} · Tax ID: {doc.party_tax_id || '—'} · Amount: {doc.total_amount ?? '—'}
                  </p>
                </div>
              ))}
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
