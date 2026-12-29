import React from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  UserCheck,
  ShoppingCart,
  Sparkles,
  MessageSquare,
  FileText,
  UploadCloud,
  PlugZap,
  FileUp,
  ScrollText,
  ShieldCheck,
  LogOut,
  ArrowLeft,
  X
} from 'lucide-react';
import { AdminRoute, AdminUserSession } from '../types';

interface AdminSidebarProps {
  currentRoute: AdminRoute;
  onNavigate: (route: AdminRoute) => void;
  onExitToBusinessApp: () => void;
  onLogout: () => void;
  admin: AdminUserSession;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { route: AdminRoute; label: string; icon: React.FC<{ className?: string }> }[] = [
  { route: '/admin', label: 'Overview', icon: LayoutDashboard },
  { route: '/admin/organizations', label: 'Organizations', icon: Building2 },
  { route: '/admin/users', label: 'Users & Access', icon: Users },
  { route: '/admin/customers', label: 'Customers & Contacts', icon: UserCheck },
  { route: '/admin/orders', label: 'Orders', icon: ShoppingCart },
  { route: '/admin/predictions', label: 'Predictions', icon: Sparkles },
  { route: '/admin/outreach', label: 'Outreach', icon: MessageSquare },
  { route: '/admin/quotations', label: 'Quotations', icon: FileText },
  { route: '/admin/imports', label: 'Data Imports', icon: UploadCloud },
  { route: '/admin/integrations', label: 'Integrations', icon: PlugZap },
  { route: '/admin/upload-p2', label: 'Upload for P2', icon: FileUp },
  { route: '/admin/logs', label: 'Activity Logs', icon: ScrollText }
];

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  currentRoute,
  onNavigate,
  onExitToBusinessApp,
  onLogout,
  admin,
  mobileOpen,
  onCloseMobile
}) => {
  const handleSelect = (route: AdminRoute) => {
    onNavigate(route);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-72 shrink-0 liquid-glass border-r border-white/15 flex flex-col transition-transform duration-300 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-1 w-full bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500" />

        {/* Brand */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[1px] shadow-glass-glow">
              <div className="w-full h-full bg-[#0d121f] rounded-[10px] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm tracking-tight text-white">PLATFORM ADMIN</span>
              </div>
              <p className="text-xs text-cyan-300 font-semibold uppercase tracking-wider">
                Master Control Panel
              </p>
            </div>
          </div>

          <button
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1 text-xs">
          <p className="px-3 pb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            Platform Visibility
          </p>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentRoute === item.route;
            return (
              <button
                key={item.route}
                onClick={() => handleSelect(item.route)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium transition-all ${
                  isActive
                    ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/20 text-cyan-300 border border-cyan-400/40 shadow-glass-inset font-bold'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-cyan-400' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer: Authenticated Admin & Controls */}
        <div className="p-4 border-t border-white/10 bg-[#0d1322]/80 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-500/20 text-purple-300 border border-purple-400/30 flex items-center justify-center font-bold text-xs uppercase shrink-0">
              {(admin.email || 'PA').slice(0, 2)}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{admin.email}</p>
              <p className="text-xs text-emerald-300 uppercase tracking-wider font-semibold">
                {admin.role} • {admin.verifiedVia === 'platform_admins_table' ? 'DB Verified' : 'Token Verified'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={onExitToBusinessApp}
              className="px-2.5 py-2 rounded-xl text-xs font-semibold liquid-glass-interactive text-slate-300 hover:text-white flex items-center justify-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
              <span>User App</span>
            </button>
            <button
              onClick={onLogout}
              className="px-2.5 py-2 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 flex items-center justify-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
