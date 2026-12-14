import React from 'react';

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
  emerald: { stroke: '#10b981', glow: 'rgba(16,185,129,0.35)', text: 'text-emerald-300' },
  cyan: { stroke: '#06b6d4', glow: 'rgba(6,182,212,0.35)', text: 'text-cyan-300' },
  amber: { stroke: '#f59e0b', glow: 'rgba(245,158,11,0.35)', text: 'text-amber-300' },
  rose: { stroke: '#f43f5e', glow: 'rgba(244,63,94,0.35)', text: 'text-rose-300' },
  indigo: { stroke: '#6366f1', glow: 'rgba(99,102,241,0.35)', text: 'text-indigo-300' }
};

export const RadialProgress: React.FC<RadialProgressProps> = ({
  percent,
  size = 88,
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
            stroke="rgba(148,163,184,0.16)"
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
              filter: `drop-shadow(0 0 6px ${palette.glow})`
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className={`text-sm font-bold tabular-nums ${palette.text}`}>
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
        <div className="h-3 w-full rounded-full bg-[var(--raised)] flex items-center justify-center">
          <span className="sr-only">{emptyLabel}</span>
        </div>
      ) : (
        <div className="h-3 w-full rounded-full bg-[var(--raised)] overflow-hidden flex gap-0.5 p-0.5">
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
    if (status === 'critical') return 'from-red-500 to-rose-400';
    if (status === 'mismatch') return 'from-rose-500 to-amber-500';
    if (status === 'partial_match') return 'from-amber-500 to-yellow-400';
    if ((value ?? 0) >= 85 || status === 'match') return 'from-emerald-500 to-cyan-400';
    return 'from-indigo-500 to-cyan-400';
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
            <div className="w-full max-w-[34px] flex-1 flex items-end bg-[var(--raised)]/60 rounded-lg p-0.5 overflow-hidden">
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
