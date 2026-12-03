import React from 'react';
import {
  Search,
  RefreshCw,
  AlertCircle,
  Inbox,
  X,
  Info,
  Building2
} from 'lucide-react';

interface AdminPageHeaderProps {
  title: string;
  subtitle: string;
  badge?: string;
  actions?: React.ReactNode;
}

export const AdminPageHeader: React.FC<AdminPageHeaderProps> = ({
  title,
  subtitle,
  badge,
  actions
}) => (
  <div className="p-5 rounded-2xl liquid-glass border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div>
      <div className="flex items-center gap-2.5 flex-wrap">
        <h1 className="text-lg md:text-xl font-extrabold text-white tracking-tight">{title}</h1>
        {badge && (
          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            {badge}
          </span>
        )}
      </div>
      <p className="text-xs text-slate-400 mt-1">{subtitle}</p>
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
  </div>
);

interface FilterOption {
  label: string;
  value: string;
}

interface AdminFilterBarProps {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  orgFilter?: string;
  onOrgFilterChange?: (val: string) => void;
  organizations?: { id: string; organization_name: string }[];
  extraFilters?: {
    label: string;
    value: string;
    onChange: (val: string) => void;
    options: FilterOption[];
  }[];
  onRefresh?: () => void;
  isLoading?: boolean;
  rightContent?: React.ReactNode;
}

export const AdminFilterBar: React.FC<AdminFilterBarProps> = ({
  search,
  onSearchChange,
  searchPlaceholder = 'Search records...',
  orgFilter,
  onOrgFilterChange,
  organizations,
  extraFilters,
  onRefresh,
  isLoading,
  rightContent
}) => (
  <div className="p-3.5 rounded-2xl liquid-glass border border-white/10 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
    <div className="relative flex-1 min-w-[220px] max-w-md">
      <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
      <input
        type="text"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={searchPlaceholder}
        className="w-full pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
      />
    </div>

    <div className="flex flex-wrap items-center gap-2">
      {organizations && onOrgFilterChange && (
        <div className="flex items-center gap-1.5">
          <Building2 className="w-3.5 h-3.5 text-cyan-400 hidden sm:block" />
          <select
            value={orgFilter || 'all'}
            onChange={(e) => onOrgFilterChange(e.target.value)}
            className="liquid-glass-input px-3 py-2 rounded-xl text-xs cursor-pointer"
          >
            <option value="all">All Organizations</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.organization_name}
              </option>
            ))}
          </select>
        </div>
      )}

      {extraFilters?.map((f) => (
        <select
          key={f.label}
          aria-label={f.label}
          value={f.value}
          onChange={(e) => f.onChange(e.target.value)}
          className="liquid-glass-input px-3 py-2 rounded-xl text-xs cursor-pointer"
        >
          {f.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ))}

      {rightContent}

      {onRefresh && (
        <button
          onClick={onRefresh}
          disabled={isLoading}
          className="px-3 py-2 rounded-xl text-xs font-semibold liquid-glass-interactive text-slate-200 flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      )}
    </div>
  </div>
);

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

interface AdminDataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  isLoading?: boolean;
  error?: string | null;
  emptyTitle?: string;
  emptySubtitle?: string;
  onRowClick?: (row: T) => void;
}

export function AdminDataTable<T>({
  columns,
  rows,
  rowKey,
  isLoading,
  error,
  emptyTitle = 'No records found',
  emptySubtitle = 'Adjust your filters or wait for organizations to generate activity.',
  onRowClick
}: AdminDataTableProps<T>) {
  if (error) {
    return (
      <div className="p-6 rounded-2xl liquid-glass border border-rose-500/30 bg-rose-500/10 flex items-start gap-3 text-xs text-rose-200">
        <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold text-rose-300">Failed to load records</p>
          <p className="mt-1 text-rose-200/80">{error}</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="p-6 rounded-2xl liquid-glass border border-white/10 space-y-3">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-10 rounded-xl bg-white/[0.04] animate-pulse" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="p-10 rounded-2xl liquid-glass border border-dashed border-white/15 flex flex-col items-center justify-center text-center">
        <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 mb-3">
          <Inbox className="w-6 h-6" />
        </div>
        <p className="text-sm font-bold text-white">{emptyTitle}</p>
        <p className="text-xs text-slate-400 mt-1 max-w-md">{emptySubtitle}</p>
      </div>
    );
  }

  return (
    <div className="liquid-glass rounded-2xl border border-white/10 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-300">
          <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10 font-bold">
            <tr>
              {columns.map((col) => (
                <th key={col.key} className={`py-3.5 px-4 ${col.align === 'right' ? 'text-right' : ''}`}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.map((row, idx) => (
              <tr
                key={rowKey(row, idx)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`transition-colors ${
                  onRowClick ? 'cursor-pointer hover:bg-cyan-500/[0.06]' : 'hover:bg-white/[0.03]'
                }`}
              >
                {columns.map((col) => (
                  <td key={col.key} className={`py-3 px-4 align-top ${col.align === 'right' ? 'text-right' : ''}`}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface AdminDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export const AdminDetailDrawer: React.FC<AdminDetailDrawerProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-xl h-full liquid-glass border-l border-white/15 shadow-glass-lg flex flex-col">
        <div className="h-1 w-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600" />
        <div className="px-6 py-4 border-b border-white/10 flex items-start justify-between gap-3 bg-white/[0.02]">
          <div>
            <h2 className="text-base font-bold text-white">{title}</h2>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            title="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs text-slate-200">{children}</div>
      </div>
    </div>
  );
};

export const StatusBadge: React.FC<{ value?: string | null; tone?: 'cyan' | 'emerald' | 'amber' | 'rose' | 'purple' | 'slate' }> = ({
  value,
  tone
}) => {
  const label = value || 'unknown';
  const norm = label.toLowerCase();
  const resolvedTone =
    tone ||
    (norm.includes('active') ||
    norm.includes('connected') ||
    norm.includes('success') ||
    norm.includes('confirmed') ||
    norm.includes('healthy') ||
    norm.includes('delivered') ||
    norm.includes('completed') ||
    norm.includes('mapped')
      ? 'emerald'
      : norm.includes('overdue') ||
        norm.includes('error') ||
        norm.includes('fail') ||
        norm.includes('denied') ||
        norm.includes('high') ||
        norm.includes('declining') ||
        norm.includes('stop')
      ? 'rose'
      : norm.includes('pending') || norm.includes('interest') || norm.includes('warning') || norm.includes('medium')
      ? 'amber'
      : norm.includes('growing') || norm.includes('quote') || norm.includes('admin')
      ? 'purple'
      : norm.includes('upcoming') || norm.includes('outreach') || norm.includes('whatsapp')
      ? 'cyan'
      : 'slate');

  const clsMap = {
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    purple: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    cyan: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    slate: 'bg-white/10 text-slate-300 border-white/15'
  };

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${clsMap[resolvedTone]}`}>
      {label.replace(/_/g, ' ')}
    </span>
  );
};

export const IntegrationPendingBanner: React.FC<{ title: string; message: string }> = ({ title, message }) => (
  <div className="p-4 rounded-2xl liquid-glass border border-amber-500/30 bg-amber-500/10 flex items-start gap-3 text-xs">
    <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
    <div>
      <p className="font-bold text-amber-300">{title}</p>
      <p className="text-slate-300 mt-0.5 leading-relaxed">{message}</p>
    </div>
  </div>
);

export const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
};
