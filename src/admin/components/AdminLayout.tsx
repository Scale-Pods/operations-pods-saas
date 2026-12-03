import React, { useState } from 'react';
import { Menu, ShieldCheck, LogOut } from 'lucide-react';
import { LiquidBackground } from '../../components/LiquidBackground';
import { AdminSidebar } from './AdminSidebar';
import { AdminRoute, AdminUserSession } from '../types';

interface AdminLayoutProps {
  currentRoute: AdminRoute;
  onNavigate: (route: AdminRoute) => void;
  onExitToBusinessApp: () => void;
  onLogout: () => void;
  admin: AdminUserSession;
  children: React.ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  currentRoute,
  onNavigate,
  onExitToBusinessApp,
  onLogout,
  admin,
  children
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen text-slate-100 relative flex">
      <LiquidBackground />

      <AdminSidebar
        currentRoute={currentRoute}
        onNavigate={onNavigate}
        onExitToBusinessApp={onExitToBusinessApp}
        onLogout={onLogout}
        admin={admin}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Top bar for mobile + global admin indicator */}
        <header className="sticky top-0 z-30 liquid-glass border-b border-white/10 px-4 lg:px-8 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl liquid-glass-interactive text-slate-300"
              title="Open Admin Navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-white">Operations Pod SaaS</span>
              <span className="text-slate-500">/</span>
              <span className="font-mono text-cyan-300">{currentRoute}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Platform-Wide Access
            </span>
            <button
              onClick={onLogout}
              className="lg:hidden px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto space-y-6 pb-16">
          {children}
        </main>
      </div>
    </div>
  );
};
