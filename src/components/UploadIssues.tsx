import React, { useEffect, useRef } from 'react';
import { XCircle, AlertTriangle, Info, X } from 'lucide-react';
import type { UploadIssue } from '../../shared/uploadIssues.mjs';

const STYLE = {
  error: { Icon: XCircle, box: 'bg-rose-500/10 border-rose-500/30', accent: 'text-rose-300', label: 'Not imported' },
  warning: { Icon: AlertTriangle, box: 'bg-amber-500/10 border-amber-500/30', accent: 'text-amber-300', label: 'Please check' },
  info: { Icon: Info, box: 'bg-cyan-500/10 border-cyan-500/30', accent: 'text-cyan-300', label: 'Good to know' }
};
const ORDER = { error: 0, warning: 1, info: 2 };

interface Props {
  issues: UploadIssue[];
  onDismiss: () => void;
}

/** What went wrong with an upload, why, and the steps to fix it. */
export const UploadIssues: React.FC<Props> = ({ issues, onDismiss }) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (issues.some(i => i.severity !== 'info')) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [issues]);

  if (issues.length === 0) return null;

  const sorted = [...issues].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const count = (s: UploadIssue['severity']) => issues.filter(i => i.severity === s).length;
  const summary = [
    count('error') && `${count('error')} to fix`,
    count('warning') && `${count('warning')} to check`,
    count('info') && `${count('info')} note${count('info') === 1 ? '' : 's'}`
  ].filter(Boolean).join(' · ');

  return (
    <div ref={ref} role="alert" className="liquid-glass rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">Upload report</h3>
          <p className="helper-text">{summary}</p>
        </div>
        <button type="button" onClick={onDismiss} aria-label="Close upload report" className="btn-ghost p-1.5">
          <X className="w-4 h-4" />
        </button>
      </div>

      <ul className="space-y-2 max-h-[60vh] overflow-y-auto">
        {sorted.map((issue, i) => {
          const { Icon, box, accent, label } = STYLE[issue.severity];
          return (
            <li key={`${issue.file}-${issue.title}-${i}`} className={`rounded-xl border p-3 ${box}`}>
              <div className="flex items-start gap-2.5">
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${accent}`} />
                <div className="min-w-0 space-y-1.5 text-xs">
                  <p className={`font-semibold ${accent}`}>
                    {label}: <span className="break-all">{issue.file}</span>
                  </p>
                  <p className="text-sm font-semibold text-white">{issue.title}</p>
                  <p className="text-slate-300 break-words">
                    <span className="font-semibold">Why: </span>
                    {issue.reason}
                  </p>
                  {issue.steps.length > 0 && (
                    <div className="text-slate-300">
                      <p className="font-semibold">How to fix:</p>
                      <ol className="list-decimal pl-5 space-y-0.5">
                        {issue.steps.map(step => <li key={step} className="break-words">{step}</li>)}
                      </ol>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
