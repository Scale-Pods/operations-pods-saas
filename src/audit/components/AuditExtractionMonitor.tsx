import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileSearch,
  Loader2,
  Maximize2,
  Minimize2,
  ShieldCheck,
  UploadCloud,
  X,
  XCircle
} from 'lucide-react';
import type { AuditFlowType, AuditRun } from '../types';
import { AuditStatusBadge } from './AuditStatusBadge';

export interface BackgroundAuditJob {
  id: string;
  kind?: 'execute' | 'reverify';
  auditType: AuditFlowType;
  sourceMode: 'ocr' | 'manual' | 'sheet';
  label: string;
  docs: Array<{ doc_type: string; fileName?: string }>;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'completed' | 'failed';
  minimized: boolean;
  run?: AuditRun;
  error?: string;
}

interface AuditExtractionMonitorProps {
  jobs: BackgroundAuditJob[];
  nowMs: number;
  onMinimize: (jobId: string) => void;
  onExpand: (jobId: string) => void;
  onCancel: (jobId: string) => void;
  onOpenRun: (runId: string, jobId: string) => void;
  onRetryFlow: (flow: AuditFlowType, jobId: string) => void;
  onDismiss: (jobId: string) => void;
}

export const AuditExtractionMonitor: React.FC<AuditExtractionMonitorProps> = ({
  jobs,
  nowMs,
  onMinimize,
  onExpand,
  onCancel,
  onOpenRun,
  onRetryFlow,
  onDismiss
}) => {
  if (jobs.length === 0) return null;

  const expandedJob = jobs.find((j) => j.status === 'running' && !j.minimized);
  const trayJobs = jobs.filter((j) => j.minimized || j.status !== 'running');

  return (
    <>
      {expandedJob && (() => {
        const elapsedSec = Math.max(0, Math.floor((nowMs - expandedJob.startedAt) / 1000));
        const hasOcrDocs = expandedJob.sourceMode === 'ocr';
        const hasSheetDocs = expandedJob.sourceMode === 'sheet';
        const stages = [
          {
            title: 'Preparing & archiving source files',
            detail: `Staging ${expandedJob.docs.length} document(s) for ${expandedJob.auditType === 'purchase' ? 'Purchase' : 'Sales'} audit`,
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
          <div className="fixed inset-0 !m-0 z-[70] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="liquid-glass w-full max-w-lg rounded-2xl border border-cyan-500/30 p-6 space-y-5 shadow-2xl">
              <div className="flex items-start gap-4">
                <div className="relative flex items-center justify-center w-14 h-14 shrink-0">
                  <span className="absolute inset-0 rounded-full border-2 border-cyan-400/25 animate-ping" />
                  <div className="w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-400/40 flex items-center justify-center">
                    <Loader2 className="w-7 h-7 text-cyan-300 animate-spin" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                      {expandedJob.kind === 'reverify'
                        ? 'Revised Document OCR & Re-Verification'
                        : hasOcrDocs
                          ? 'AI Extraction & Audit Running'
                          : 'Verification Running'}
                    </span>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">{elapsedSec}s</span>
                  </div>
                  <h3 className="text-base font-bold text-white mt-0.5 truncate">
                    {expandedJob.kind === 'reverify' ? `Re-Verifying ${expandedJob.label}` : `Verifying ${expandedJob.label}`}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    You can minimize this to run in the background while working on other tabs.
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

              <div className="flex flex-wrap gap-1.5">
                {expandedJob.docs.map((d, i) => (
                  <span
                    key={`${d.doc_type}-${i}`}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--raised)] border border-[var(--line)] text-slate-300"
                  >
                    {d.doc_type}{d.fileName ? ` · ${d.fileName}` : ''}
                  </span>
                ))}
              </div>

              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onCancel(expandedJob.id)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 inline-flex items-center gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5 text-rose-400" /> Cancel
                </button>
                <button
                  type="button"
                  onClick={() => onMinimize(expandedJob.id)}
                  className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-cyan-300" /> Minimize to background
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {trayJobs.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] space-y-2.5">
          {trayJobs.map((job) => {
            const elapsedSec = Math.max(
              0,
              Math.floor(((job.finishedAt || nowMs) - job.startedAt) / 1000)
            );

            if (job.status === 'running') {
              return (
                <div
                  key={job.id}
                  className="rounded-2xl border border-cyan-400/40 bg-[var(--p3-pop)] backdrop-blur-md p-3.5 shadow-2xl space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Loader2 className="w-4 h-4 text-cyan-300 animate-spin shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {job.kind === 'reverify' ? `Re-verifying ${job.label}` : `Extracting ${job.label}`}
                        </p>
                        <p className="text-[11px] text-[#8da5d6] tabular-nums">
                          {job.docs.length} doc(s) · {elapsedSec}s elapsed
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onCancel(job.id)}
                        title="Cancel extraction and stop token usage"
                        className="px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3 h-3 text-rose-400" /> Stop
                      </button>
                      <button
                        type="button"
                        onClick={() => onExpand(job.id)}
                        className="btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Maximize2 className="w-3 h-3 text-cyan-300" /> Expand
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            if (job.status === 'completed' && job.run) {
              return (
                <div
                  key={job.id}
                  role="status"
                  className="rounded-2xl border border-emerald-400/45 bg-[var(--p3-pop)] backdrop-blur-md p-3.5 shadow-2xl space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs font-bold text-white truncate">
                            {job.run.reference_key} {job.kind === 'reverify' ? 'Re-Verified' : 'Ready'}
                          </p>
                          <AuditStatusBadge status={job.run.overall_status} />
                        </div>
                        <p className="text-[11px] text-[#8da5d6] mt-0.5 line-clamp-2">
                          Completed in {elapsedSec}s · Score {Number(job.run.audit_score || 0).toFixed(0)}%
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDismiss(job.id)}
                      aria-label="Dismiss notification"
                      className="text-slate-400 hover:text-white p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenRun(job.run!.id, job.id)}
                      className="glass-btn-primary px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      Open Audit <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={job.id}
                role="alert"
                className="rounded-2xl border border-rose-500/45 bg-[var(--p3-pop)] backdrop-blur-md p-3.5 shadow-2xl space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-rose-100 truncate">
                        {job.label} Failed
                      </p>
                      <p className="text-[11px] text-rose-200/90 mt-0.5 line-clamp-3">
                        {job.error || 'Audit extraction failed.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismiss(job.id)}
                    aria-label="Dismiss error"
                    className="text-rose-300/75 hover:text-white p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      job.kind === 'reverify' && job.run?.id
                        ? onOpenRun(job.run.id, job.id)
                        : onRetryFlow(job.auditType, job.id)
                    }
                    className="btn-secondary px-3 py-1 rounded-lg text-[11px] font-semibold"
                  >
                    {job.kind === 'reverify' && job.run?.id
                      ? 'Back to Audit'
                      : `Back to ${job.auditType === 'purchase' ? 'Purchase' : 'Sales'} Form`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
