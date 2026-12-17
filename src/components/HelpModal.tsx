import React, { useEffect } from 'react';
import {
  X,
  HelpCircle,
  RefreshCw,
  Users,
  FileSpreadsheet,
  FileText,
  Building2,
  UploadCloud,
  Send,
  Database,
  Sparkles,
  Flame
} from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartTour: () => void;
  activeModule?: string;
}

const FEATURE_CARDS = [
  {
    name: 'Reorder Pipeline',
    icon: RefreshCw,
    iconColor: 'text-cyan-400',
    iconBg: 'bg-cyan-500/15 border-cyan-500/30',
    description:
      'Shows customers likely to reorder soon based on their purchase intervals, along with predicted order dates and outreach stages.',
    useItTo: 'Launch outreach touchpoints or open the rate modal to send a quote.'
  },
  {
    name: 'Customer Intelligence',
    icon: Users,
    iconColor: 'text-purple-400',
    iconBg: 'bg-purple-500/15 border-purple-500/30',
    description:
      'Displays top-level retention metrics alongside a searchable customer directory with buying frequency, risk level, and preferred SKUs.',
    useItTo: 'Review customer profiles and trigger reorder predictions per account.'
  },
  {
    name: 'Google Sheets Hub',
    icon: FileSpreadsheet,
    iconColor: 'text-emerald-400',
    iconBg: 'bg-emerald-500/15 border-emerald-500/30',
    description:
      'Connects your Google Sheets or uploaded CSV/Excel files for previous orders and contacts, then syncs records into Supabase.',
    useItTo: 'Link order sheets, preview imported rows, and run AI predictions.'
  },
  {
    name: 'Commercial Quotes',
    icon: FileText,
    iconColor: 'text-amber-400',
    iconBg: 'bg-amber-500/15 border-amber-500/30',
    description:
      'Tracks all generated customer quotations from draft through sent and accepted states with line-item totals and validity dates.',
    useItTo: 'Dispatch pending quotes to buyers and mark accepted deals.'
  },
  {
    name: 'Organizations',
    icon: Building2,
    iconColor: 'text-cyan-400',
    iconBg: 'bg-cyan-500/15 border-cyan-500/30',
    description:
      'Manages isolated company workspaces and their dedicated Supabase tables for orders, customers, predictions, and quotes.',
    useItTo: 'Switch between active workspaces or provision a new organization.'
  },
  {
    name: 'File Upload & Spot Rate Input',
    icon: UploadCloud,
    iconColor: 'text-blue-400',
    iconBg: 'bg-blue-500/15 border-blue-500/30',
    description:
      'Drop CSV or Excel spreadsheets directly in Google Sheets Hub or the setup wizard, and enter live spot rates inside the Rate Input popup.',
    useItTo: 'Upload order ledgers quickly and confirm unit rates before quoting.'
  },
  {
    name: 'Integrations (Supabase & n8n)',
    icon: Database,
    iconColor: 'text-emerald-400',
    iconBg: 'bg-emerald-500/15 border-emerald-500/30',
    description:
      'Configures your n8n webhook URL and provides the downloadable workflow template for automated Google Sheets syncing into Supabase.',
    useItTo: 'Check connection status from the top bar or export the n8n template.'
  },
  {
    name: 'Pod Modules & Receivables Recovery',
    icon: Flame,
    iconColor: 'text-amber-400',
    iconBg: 'bg-amber-500/15 border-amber-500/30',
    description:
      'Browse the P1–P6 Operations Pod suite in the sidebar or navbar, and jump directly to the standalone Receivables Recovery workspace.',
    useItTo: 'Explore pod capabilities or open debt collection & reconciliation.'
  }
];

const P2_FEATURE_CARDS = [
  {
    name: 'Overview & Analytics',
    icon: RefreshCw,
    iconColor: 'text-cyan-400',
    iconBg: 'bg-cyan-500/15 border-cyan-500/30',
    description:
      'Live support KPIs, status and priority distributions, recent tickets, and activity feed.',
    useItTo: 'Monitor ticket volume, and jump straight into recent tickets.'
  },
  {
    name: 'Tickets & Conversation',
    icon: FileText,
    iconColor: 'text-blue-400',
    iconBg: 'bg-blue-500/15 border-blue-500/30',
    description:
      'Filterable ticket queue with escalation/channel badges, full inbound/outbound thread, AI analysis, and internal notes.',
    useItTo: 'Create staff tickets (Email/WhatsApp), reply with consent checks, and manage ticket lifecycle.'
  },
  {
    name: 'Developer Workspace',
    icon: Sparkles,
    iconColor: 'text-purple-400',
    iconBg: 'bg-purple-500/15 border-purple-500/30',
    description:
      'Focused queue for assigned agents and developers to accept/reject assignments, start work, and resolve tickets.',
    useItTo: 'Work assigned tickets.'
  },
  {
    name: 'Customers & Team',
    icon: Users,
    iconColor: 'text-emerald-400',
    iconBg: 'bg-emerald-500/15 border-emerald-500/30',
    description:
      'Manage customer profiles, WhatsApp opt-in / Do Not Contact flags, and organization team roles & availability.',
    useItTo: 'Review flagged customers, invite team members, and manage permissions.'
  },
  {
    name: 'Knowledge Base, Renewals & Campaigns',
    icon: Database,
    iconColor: 'text-amber-400',
    iconBg: 'bg-amber-500/15 border-amber-500/30',
    description:
      'Draft/publish KB articles, track service contracts & renewal reminders, and build segmented retention campaigns.',
    useItTo: 'Publish support articles, schedule renewal reminders, and configure channel settings.'
  }
];

export const HelpModal: React.FC<HelpModalProps> = ({
  isOpen,
  onClose,
  onStartTour,
  activeModule = 'm1_p1'
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl liquid-glass rounded-2xl border border-white/20 shadow-glass-lg overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Top accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600" />

        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <HelpCircle className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h2 id="help-modal-title" className="text-base font-bold text-white">
                Platform Overview
              </h2>
              <p className="text-xs text-slate-300">
                Everything you can do in this app, and where to start.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help dialog"
            className="min-w-[40px] min-h-[40px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto max-h-[80vh] p-6 space-y-6">
          {/* Getting Started */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-cyan-500/25 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <h3 className="section-title">Getting started</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bg)] border border-white/10 space-y-1">
                <p className="font-semibold text-cyan-300">1. Connect your data</p>
                <p className="text-slate-300 leading-relaxed">
                  Open <span className="font-medium text-white">Google Sheets Hub</span> to link sheets or drop CSV/Excel order files.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg)] border border-white/10 space-y-1">
                <p className="font-semibold text-purple-300">2. Sync &amp; run predictions</p>
                <p className="text-slate-300 leading-relaxed">
                  Sync your data to Supabase and start AI prediction to identify upcoming reorders.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg)] border border-white/10 space-y-1">
                <p className="font-semibold text-amber-300">3. Review &amp; send quotes</p>
                <p className="text-slate-300 leading-relaxed">
                  Review due buyers in <span className="font-medium text-white">Reorder Pipeline</span>, enter spot rates, and track deals in <span className="font-medium text-white">Commercial Quotes</span>.
                </p>
              </div>
            </div>
          </div>

          {/* Feature Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(activeModule === 'm1_p2' ? P2_FEATURE_CARDS : FEATURE_CARDS).map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.name}
                  className="p-4 rounded-xl liquid-glass-card space-y-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <div className={`p-2 rounded-lg border ${feature.iconBg}`}>
                      <Icon className={`w-4 h-4 ${feature.iconColor}`} />
                    </div>
                    <h4 className="text-sm font-semibold text-white">{feature.name}</h4>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {feature.description}
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    <span className="font-semibold text-cyan-300">Use it to:</span> {feature.useItTo}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-[var(--raised)] flex flex-wrap items-center justify-between gap-3">
          {/* <button
            type="button"
            onClick={() => {
              onClose();
              onStartTour();
            }}
            className="btn-secondary min-h-[40px] px-4 py-2 text-xs"
          >
            <Send className="w-3.5 h-3.5 text-cyan-400" />
            <span>Take a tour</span>
          </button> */}

          <button
            type="button"
            onClick={onClose}
            className="glass-btn-primary min-h-[40px] px-5 py-2 rounded-xl text-xs"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
