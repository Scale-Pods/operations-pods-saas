import React from 'react';
import type { AuditRun } from '../types';

interface RadialProgressProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  sublabel?: string;
  valueText?: string;
  tone?: 'emerald' | 'cyan' | 'amber' | 'rose' | 'indigo';
}

const TONE_COLORS: Record<string, { stroke: string; glow: string; text: string }> = {
  emerald: { stroke: 'var(--p3-grn)', glow: 'rgba(5,150,105,0.32)', text: 'text-emerald-300' },
  cyan: { stroke: 'var(--p3-b2)', glow: 'rgba(47,95,232,0.32)', text: 'text-[#8db4ff]' },
  amber: { stroke: 'var(--p3-amb)', glow: 'rgba(217,119,6,0.32)', text: 'text-amber-300' },
  rose: { stroke: 'var(--p3-red)', glow: 'rgba(220,38,38,0.32)', text: 'text-rose-300' },
  indigo: { stroke: 'var(--p3-b)', glow: 'rgba(47,95,232,0.32)', text: 'text-[#8db4ff]' }
};

export const RadialProgress: React.FC<RadialProgressProps> = ({
  percent,
  size = 92,
  strokeWidth = 8,
  label,
  sublabel,
  valueText,
  tone = 'cyan'
}) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamped / 100) * circumference;
  const palette = TONE_COLORS[tone] || TONE_COLORS.cyan;

  return (
    <div className="flex items-center gap-3.5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--p3-track)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={palette.stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            style={{
              transition: 'stroke-dashoffset 0.55s ease',
              filter: `drop-shadow(0 0 8px ${palette.glow})`
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className={`p3-font-display text-base font-extrabold tabular-nums ${palette.text}`}>
            {valueText ?? `${Math.round(clamped)}%`}
          </span>
        </div>
      </div>

      {(label || sublabel) && (
        <div className="min-w-0">
          {label && <p className="text-xs font-semibold text-white truncate">{label}</p>}
          {sublabel && <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{sublabel}</p>}
        </div>
      )}
    </div>
  );
};

export const ControlHealthRing: React.FC<{ score: number; label?: string }> = ({ score, label = '/100' }) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0));
  const size = 112;
  const strokeWidth = 9;
  const r = 48;
  const circumference = 2 * Math.PI * r;
  const dash = (clamped / 100) * circumference;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
        <defs>
          <linearGradient id="p3HealthGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--p3-b2)" />
            <stop offset="100%" stopColor="var(--p3-b)" />
          </linearGradient>
        </defs>
        <circle cx="56" cy="56" r={r} fill="none" stroke="var(--p3-track)" strokeWidth={strokeWidth} />
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke="url(#p3HealthGrad)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          style={{ filter: 'drop-shadow(0 0 8px var(--p3-chart-glow))', transition: 'stroke-dasharray 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="p3-font-display text-[26px] font-extrabold leading-none tabular-nums text-white">
          {Math.round(clamped)}
        </span>
        <span className="text-[11px] font-medium text-slate-400 mt-0.5">{label}</span>
      </div>
    </div>
  );
};

export const AuditPerformanceChart: React.FC<{
  runs: AuditRun[];
  onSelectRun?: (id: string) => void;
}> = ({ runs, onSelectRun }) => {
  const ordered = runs.slice(0, 14).reverse();
  const W = 760;
  const H = 250;
  const L = 42;
  const R = 744;
  const T = 16;
  const B = 212;

  const yVal = (pct: number) => B - ((B - T) * Math.max(0, Math.min(100, pct))) / 100;

  // Build points from real runs (cleanly abbreviated so prefix hyphens are never left dangling)
  const formatShortRef = (key: string, auditType?: string) => {
    const clean = String(key || '').trim();
    if (!clean) return 'RUN';
    if (clean.length <= 9) return clean;
    const prefix = auditType === 'sales' ? 'S' : auditType === 'purchase' ? 'P' : clean[0];
    const tail = clean.replace(/^[a-zA-Z]+[-_]?/, '').replace(/^-+/, '').slice(-6);
    return `${prefix}·${tail || clean.slice(-5)}`;
  };

  const pts = ordered.map((r, i) => {
    const x = ordered.length <= 1 ? (L + R) / 2 : L + ((R - L) * i) / (ordered.length - 1);
    const score = Number(r.audit_score || 0);
    const riskPenalty = r.overall_status === 'critical' ? 88 : r.overall_status === 'mismatch' ? 65 : r.overall_status === 'partial_match' ? 35 : 8;
    return {
      id: r.id,
      fullRef: r.reference_key,
      ref: formatShortRef(r.reference_key, r.audit_type),
      x,
      yScore: yVal(score),
      yRisk: yVal(riskPenalty),
      score,
      status: r.overall_status
    };
  });

  const scorePoly = pts.map((p) => `${p.x.toFixed(1)},${p.yScore.toFixed(1)}`).join(' ');
  const riskPoly = pts.map((p) => `${p.x.toFixed(1)},${p.yRisk.toFixed(1)}`).join(' ');
  const areaPoly =
    pts.length >= 2
      ? `${pts[0].x.toFixed(1)},${B} ${scorePoly} ${pts[pts.length - 1].x.toFixed(1)},${B}`
      : '';

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label="Audit score and exception risk trend">
        <defs>
          <linearGradient id="p3AreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--p3-chart-area)" stopOpacity="1" />
            <stop offset="100%" stopColor="var(--p3-chart-area)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 25, 50, 75, 100].map((tick) => {
          const y = yVal(tick);
          return (
            <g key={tick}>
              <line x1={L} x2={R} y1={y} y2={y} stroke="var(--p3-chart-grid)" strokeDasharray="4 5" />
              <text x={L - 10} y={y + 4} textAnchor="end" fill="var(--p3-chart-tick)" fontSize="11">
                {tick}%
              </text>
            </g>
          );
        })}

        {pts.length === 0 ? (
          <text x={W / 2} y={H / 2} textAnchor="middle" fill="var(--p3-mut)" fontSize="12">
            No runs yet — upload Purchase or Sales documents to chart verification scores.
          </text>
        ) : (
          <>
            {areaPoly && <polygon points={areaPoly} fill="url(#p3AreaFill)" />}
            {pts.length >= 2 && (
              <>
                <polyline
                  points={scorePoly}
                  fill="none"
                  stroke="var(--p3-chart-line)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ filter: 'drop-shadow(0 0 6px var(--p3-chart-glow))' }}
                />
                <polyline
                  points={riskPoly}
                  fill="none"
                  stroke="var(--p3-chart-risk)"
                  strokeWidth="2.2"
                  strokeDasharray="5 7"
                  strokeLinecap="round"
                />
              </>
            )}

            {pts.map((p) => (
              <g
                key={p.id}
                onClick={() => onSelectRun?.(p.id)}
                className={onSelectRun ? 'cursor-pointer' : undefined}
              >
                <title>{`${p.fullRef}: Score ${Math.round(p.score)}% (${p.status})`}</title>
                <circle
                  cx={p.x}
                  cy={p.yScore}
                  r="4.5"
                  fill={p.status === 'critical' ? 'var(--p3-red)' : p.status === 'partial_match' ? 'var(--p3-amb)' : 'var(--p3-b2)'}
                  stroke="var(--p3-chart-dot-stroke)"
                  strokeWidth="2"
                />
                <text x={p.x} y={B + 22} textAnchor="middle" fill="var(--p3-chart-tick)" fontSize="10.5">
                  {p.ref}
                </text>
              </g>
            ))}
          </>
        )}
      </svg>
    </div>
  );
};

export interface StatusSegment {
  key: string;
  label: string;
  count: number;
  colorClass: string;
  dotClass: string;
}

export const SegmentedStatusBar: React.FC<{ segments: StatusSegment[]; emptyLabel?: string }> = ({
  segments,
  emptyLabel = 'No records yet'
}) => {
  const total = segments.reduce((acc, s) => acc + s.count, 0);

  return (
    <div className="space-y-3">
      {total === 0 ? (
        <div className="h-2.5 w-full rounded-full bg-[var(--p3-track)] flex items-center justify-center">
          <span className="sr-only">{emptyLabel}</span>
        </div>
      ) : (
        <div className="h-2.5 w-full rounded-full bg-[var(--p3-track)] overflow-hidden flex gap-0.5 p-0.5">
          {segments
            .filter((s) => s.count > 0)
            .map((seg) => (
              <div
                key={seg.key}
                title={`${seg.label}: ${seg.count} (${Math.round((seg.count / total) * 100)}%)`}
                className={`h-full rounded-full transition-all duration-500 ${seg.colorClass}`}
                style={{ width: `${(seg.count / total) * 100}%` }}
              />
            ))}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px]">
        {segments.map((seg) => (
          <div key={seg.key} className="flex items-center gap-1.5 text-slate-300">
            <span className={`w-2 h-2 rounded-full ${seg.dotClass}`} />
            <span>{seg.label}</span>
            <span className="font-semibold text-white tabular-nums">{seg.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export interface ColumnBarItem {
  id: string;
  label: string;
  value: number;
  sublabel?: string;
  status?: string;
}

export const MiniColumnChart: React.FC<{
  items: ColumnBarItem[];
  maxValue?: number;
  onSelect?: (id: string) => void;
}> = ({ items, maxValue = 100, onSelect }) => {
  if (items.length === 0) {
    return (
      <div className="h-32 flex items-center justify-center text-xs text-slate-500">
        Run audits to visualize score trends.
      </div>
    );
  }

  const barTone = (status?: string, value?: number) => {
    if (status === 'critical') return 'from-[#ff5a6e] to-rose-400';
    if (status === 'mismatch') return 'from-[#fb923c] to-orange-300';
    if (status === 'missing') return 'from-[#c084fc] to-purple-300';
    if (status === 'partial_match') return 'from-[#f5b83d] to-yellow-300';
    if ((value ?? 0) >= 85 || status === 'match') return 'from-[#2f5fe8] to-[#8db4ff]';
    return 'from-[#4d7cff] to-cyan-300';
  };

  return (
    <div className="h-36 flex items-end gap-2 pt-4">
      {items.map((item) => {
        const pct = Math.max(8, Math.min(100, (item.value / maxValue) * 100));
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect?.(item.id)}
            title={`${item.label}: ${Math.round(item.value)}% (${item.sublabel || ''})`}
            className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1.5 group"
          >
            <span className="text-[10px] font-semibold tabular-nums text-slate-400 group-hover:text-white transition-colors">
              {Math.round(item.value)}%
            </span>
            <div className="w-full max-w-[34px] flex-1 flex items-end bg-[var(--p3-track)] rounded-lg p-0.5 overflow-hidden">
              <div
                className={`w-full rounded-md bg-gradient-to-t ${barTone(item.status, item.value)} transition-all duration-500 group-hover:brightness-110`}
                style={{ height: `${pct}%` }}
              />
            </div>
            <span className="text-[10px] text-slate-400 truncate w-full text-center font-mono">
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
