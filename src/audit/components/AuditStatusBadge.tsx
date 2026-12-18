import React from 'react';
import type { AuditApprovalStatus, AuditCheckStatus, AuditOverallStatus, AuditRiskTier } from '../types';

export type P3StatusTone = 'ok' | 'rev' | 'mis' | 'crit' | 'miss' | 'pend';

const STATUS_STYLES: Record<string, { label: string; tone: P3StatusTone }> = {
  match: { label: 'Match', tone: 'ok' },
  matched: { label: 'Matched', tone: 'ok' },
  partial_match: { label: 'Review', tone: 'rev' },
  warning: { label: 'Warning', tone: 'rev' },
  different: { label: 'Different', tone: 'rev' },
  mismatch: { label: 'Mismatch', tone: 'mis' },
  critical: { label: 'Critical', tone: 'crit' },
  held_quota: { label: 'Held (Quota)', tone: 'pend' },
  pending: { label: 'Pending', tone: 'pend' },
  missing: { label: 'Missing', tone: 'miss' }
};

export function statusTone(status: string): P3StatusTone {
  return (STATUS_STYLES[status] || STATUS_STYLES.pending).tone;
}

export const AuditStatusBadge: React.FC<{ status: AuditOverallStatus | AuditCheckStatus | string }> = ({ status }) => {
  const cfg = STATUS_STYLES[status] || STATUS_STYLES.pending;
  return <span className={`p3-chip ${cfg.tone}`}>{cfg.label}</span>;
};

export const RiskTierBadge: React.FC<{ tier: AuditRiskTier | string }> = ({ tier }) => {
  const tone = tier === 'high' ? 'crit' : tier === 'medium' ? 'rev' : 'ok';
  const label = tier === 'high' ? 'High Risk' : tier === 'medium' ? 'Medium Risk' : 'Low Risk';
  return <span className={`p3-chip ${tone}`}>{label}</span>;
};

export const ApprovalStatusBadge: React.FC<{
  status: AuditApprovalStatus | string;
  currentLevel?: number;
  requiredLevels?: number;
  rejectionCount?: number;
}> = ({ status, currentLevel = 0, requiredLevels = 1, rejectionCount = 0 }) => {
  const tone =
    status === 'approved'
      ? 'ok'
      : status === 'rejected'
        ? 'crit'
        : status === 'correction_requested'
          ? 'rev'
          : 'pend';

  const label =
    status === 'approved'
      ? 'Approved'
      : status === 'rejected'
        ? rejectionCount > 0
          ? `Rejected (${rejectionCount}×)`
          : 'Rejected'
        : status === 'correction_requested'
          ? 'Correction Req'
          : requiredLevels > 1
            ? `Pending L${Math.min(requiredLevels, currentLevel + 1)}/${requiredLevels}`
            : 'Pending Approval';

  return <span className={`p3-chip ${tone}`}>{label}</span>;
};
