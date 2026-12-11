import React from 'react';
import type { AuditApprovalStatus, AuditCheckStatus, AuditOverallStatus, AuditRiskTier } from '../types';

const STATUS_STYLES: Record<string, { label: string; cls: string }> = {
  match: { label: 'Match', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  partial_match: { label: 'Partial Match', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  mismatch: { label: 'Mismatch', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  critical: { label: 'Critical', cls: 'bg-red-600/25 text-red-200 border-red-500/60 font-bold' },
  held_quota: { label: 'Held (Quota)', cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  pending: { label: 'Pending', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  missing: { label: 'Missing', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' }
};

export const AuditStatusBadge: React.FC<{ status: AuditOverallStatus | AuditCheckStatus | string }> = ({ status }) => {
  const cfg = STATUS_STYLES[status] || STATUS_STYLES.pending;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] border whitespace-nowrap ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
};

export const RiskTierBadge: React.FC<{ tier: AuditRiskTier | string }> = ({ tier }) => {
  const map: Record<string, string> = {
    low: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    medium: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    high: 'bg-red-500/20 text-red-200 border-red-500/50 font-semibold'
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] border uppercase ${map[tier] || map.low}`}>
      {tier} risk
    </span>
  );
};

export const ApprovalStatusBadge: React.FC<{
  status: AuditApprovalStatus | string;
  currentLevel?: number;
  requiredLevels?: number;
}> = ({ status, currentLevel = 0, requiredLevels = 1 }) => {
  const map: Record<string, string> = {
    approved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    rejected: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    correction_requested: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    pending: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    pending_l1: 'bg-indigo-500/15 text-cyan-300 border-indigo-500/30',
    pending_l2: 'bg-indigo-500/15 text-cyan-300 border-indigo-500/30',
    pending_l3: 'bg-indigo-500/15 text-cyan-300 border-indigo-500/30'
  };
  const label =
    status === 'approved'
      ? 'Approved'
      : status === 'rejected'
        ? 'Rejected'
        : status === 'correction_requested'
          ? 'Correction Requested'
          : requiredLevels > 1
            ? `Pending L${Math.min(requiredLevels, currentLevel + 1)}/${requiredLevels}`
            : 'Pending Approval';

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] border whitespace-nowrap ${map[status] || map.pending}`}>
      {label}
    </span>
  );
};
