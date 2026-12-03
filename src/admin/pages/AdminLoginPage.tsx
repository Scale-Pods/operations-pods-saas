import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, AlertCircle, ArrowLeft, Loader2, ServerCrash } from 'lucide-react';
import { LiquidBackground } from '../../components/LiquidBackground';
import { adminApi } from '../lib/adminApi';
import { AdminUserSession } from '../types';

interface AdminLoginPageProps {
  onLoginSuccess: (admin: AdminUserSession) => void;
  onAccessDenied: (email: string, message: string) => void;
  onBackToApp: () => void;
  backendUnavailable?: boolean;
  initialMessage?: string | null;
}

export const AdminLoginPage: React.FC<AdminLoginPageProps> = ({
  onLoginSuccess,
  onAccessDenied,
  onBackToApp,
  backendUnavailable,
  initialMessage
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialMessage || null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setErrorCode(undefined);
    setIsSubmitting(true);

    try {
      const res = await adminApi.login(email.trim(), password);
      if (res.ok) {
        onLoginSuccess(res.admin);
        return;
      }

      if (res.status === 403 && res.code === 'NOT_PLATFORM_ADMIN') {
        onAccessDenied(email.trim(), res.error);
        return;
      }

      setErrorCode(res.code);
      setErrorMsg(res.error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen text-slate-100 relative flex items-center justify-center p-4">
      <LiquidBackground />

      <div className="relative z-10 w-full max-w-md liquid-glass rounded-3xl border border-white/15 shadow-glass-lg overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500" />

        <div className="p-7 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[1px] shadow-glass-glow">
              <div className="w-full h-full bg-[#0d121f] rounded-[15px] flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-cyan-400" />
              </div>
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white tracking-tight">Platform Admin Sign In</h1>
              <p className="text-xs text-slate-400">Operations Pod SaaS • Internal Control Plane</p>
            </div>
          </div>

          {backendUnavailable && (
            <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
              <ServerCrash className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-300">Admin Backend Middleware Unavailable</p>
                <p className="mt-0.5 text-amber-100/80">
                  Server-side authentication at <code className="font-mono">/api/admin/auth/login</code> requires running the app via <code className="font-mono">npm run dev</code> or a standalone Node backend.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-rose-300">{errorMsg}</p>
                {errorCode === 'PLATFORM_ADMINS_TABLE_MISSING' && (
                  <p className="mt-1 text-rose-200/80">
                    Execute <code className="font-mono">supabase_platform_admin_setup.sql</code> in Supabase SQL Editor and register your admin user UUID.
                  </p>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Administrator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@company.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl liquid-glass-input text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your Supabase Auth password"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl liquid-glass-input text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 rounded-xl text-xs font-bold glass-btn-primary flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Credentials & Admin Role...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Sign In to Master Dashboard</span>
                </>
              )}
            </button>
          </form>

          <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-slate-400 leading-relaxed">
            Access is verified server-side against Supabase Auth and <code className="text-cyan-300">platform_admins</code> (or <code className="text-cyan-300">app_metadata.platform_role</code>). Standard organization membership does not grant platform-admin access.
          </div>

          <button
            type="button"
            onClick={onBackToApp}
            className="w-full py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white liquid-glass-interactive flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Business Application (/)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
