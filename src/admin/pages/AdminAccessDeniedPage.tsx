import React from 'react';
import { ShieldAlert, ArrowLeft, LogOut } from 'lucide-react';
import { LiquidBackground } from '../../components/LiquidBackground';

interface AdminAccessDeniedPageProps {
  userEmail?: string;
  reason?: string;
  onLogout: () => void;
  onBackToApp: () => void;
}

export const AdminAccessDeniedPage: React.FC<AdminAccessDeniedPageProps> = ({
  userEmail,
  reason,
  onLogout,
  onBackToApp
}) => (
  <div className="min-h-screen text-slate-100 relative flex items-center justify-center p-4">
    <LiquidBackground />

    <div className="relative z-10 w-full max-w-md liquid-glass rounded-3xl border border-rose-500/30 shadow-glass-lg overflow-hidden">
      <div className="h-1.5 w-full bg-gradient-to-r from-rose-500 to-amber-500" />
      <div className="p-7 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
          <ShieldAlert className="w-6 h-6" />
        </div>

        <div>
          <h1 className="text-lg font-extrabold text-white">Platform Admin Access Denied</h1>
          <p className="text-xs text-slate-400 mt-1">
            {userEmail ? (
              <>
                Account <strong className="text-white">{userEmail}</strong> is authenticated, but does not hold platform-admin privileges.
              </>
            ) : (
              'Your account does not hold platform-admin privileges.'
            )}
          </p>
        </div>

        {reason && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-200">
            {reason}
          </div>
        )}

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Ordinary organization roles in <code className="text-cyan-300">crr_organization_members</code> do not grant access to the Platform Admin Panel. Contact a Super Admin to register your account in <code className="text-cyan-300">platform_admins</code>.
        </p>

        <div className="flex flex-col sm:flex-row gap-2 pt-2">
          <button
            onClick={onBackToApp}
            className="flex-1 py-2.5 rounded-xl text-xs font-semibold liquid-glass-interactive text-slate-200 flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
            <span>Business App (/)</span>
          </button>
          <button
            onClick={onLogout}
            className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30 flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Try Another Account</span>
          </button>
        </div>
      </div>
    </div>
  </div>
);
