import React, { useEffect, useState, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { adminApi } from './lib/adminApi';
import { AdminRoute, AdminUserSession } from './types';
import { AdminLayout } from './components/AdminLayout';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminAccessDeniedPage } from './pages/AdminAccessDeniedPage';
import { AdminOverviewPage } from './pages/AdminOverviewPage';
import { AdminOrganizationsPage } from './pages/AdminOrganizationsPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { AdminCustomersPage } from './pages/AdminCustomersPage';
import { AdminOrdersPage } from './pages/AdminOrdersPage';
import { AdminPredictionsPage } from './pages/AdminPredictionsPage';
import { AdminOutreachPage } from './pages/AdminOutreachPage';
import { AdminQuotationsPage } from './pages/AdminQuotationsPage';
import { AdminImportsPage } from './pages/AdminImportsPage';
import { AdminIntegrationsPage } from './pages/AdminIntegrationsPage';
import { AdminUploadP2Page } from './pages/AdminUploadP2Page';
import { AdminLogsPage } from './pages/AdminLogsPage';
import { LiquidBackground } from '../components/LiquidBackground';

const VALID_ADMIN_ROUTES = new Set<AdminRoute>([
  '/admin',
  '/admin/login',
  '/admin/access-denied',
  '/admin/organizations',
  '/admin/users',
  '/admin/customers',
  '/admin/orders',
  '/admin/predictions',
  '/admin/outreach',
  '/admin/quotations',
  '/admin/imports',
  '/admin/integrations',
  '/admin/upload-p2',
  '/admin/logs'
]);

function normalizeAdminPath(pathname: string): AdminRoute {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  if (VALID_ADMIN_ROUTES.has(trimmed as AdminRoute)) {
    return trimmed as AdminRoute;
  }
  return '/admin';
}

interface AdminRouterProps {
  pathname: string;
  onNavigatePath: (path: string) => void;
}

export const AdminRouter: React.FC<AdminRouterProps> = ({ pathname, onNavigatePath }) => {
  const currentRoute = normalizeAdminPath(pathname);

  const [authState, setAuthState] = useState<
    'loading' | 'unauthenticated' | 'forbidden' | 'authenticated'
  >('loading');
  const [admin, setAdmin] = useState<AdminUserSession | null>(null);
  const [deniedInfo, setDeniedInfo] = useState<{ email: string; reason: string } | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const verifySession = useCallback(async () => {
    setAuthState('loading');
    setBackendUnavailable(false);
    setSessionError(null);

    const res = await adminApi.checkSession();
    if (res.ok && res.isAdmin && res.admin) {
      setAdmin(res.admin);
      setAuthState('authenticated');
      return;
    }

    if (!res.ok) {
      if (res.backendUnavailable) {
        setBackendUnavailable(true);
        setAuthState('unauthenticated');
        return;
      }
      if (res.status === 403 && res.code === 'NOT_PLATFORM_ADMIN') {
        setDeniedInfo({ email: '', reason: res.error });
        setAuthState('forbidden');
        return;
      }
      if (res.status === 503) {
        setSessionError(res.error);
      }
    }

    setAdmin(null);
    setAuthState('unauthenticated');
  }, []);

  useEffect(() => {
    verifySession();
  }, [verifySession]);

  const handleLogout = async () => {
    await adminApi.logout();
    setAdmin(null);
    setDeniedInfo(null);
    setAuthState('unauthenticated');
    onNavigatePath('/admin/login');
  };

  const handleExitToBusinessApp = () => {
    onNavigatePath('/');
  };

  if (authState === 'loading') {
    return (
      <div className="min-h-screen text-slate-100 relative flex items-center justify-center">
        <LiquidBackground />
        <div className="relative z-10 p-6 rounded-2xl liquid-glass border border-white/15 flex items-center gap-3 text-xs">
          <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
          <span className="font-semibold text-white">Verifying Platform Administrator session...</span>
        </div>
      </div>
    );
  }

  if (authState === 'forbidden' || currentRoute === '/admin/access-denied') {
    return (
      <AdminAccessDeniedPage
        userEmail={deniedInfo?.email}
        reason={deniedInfo?.reason}
        onLogout={handleLogout}
        onBackToApp={handleExitToBusinessApp}
      />
    );
  }

  if (authState !== 'authenticated' || !admin) {
    if (currentRoute !== '/admin/login') {
      // Ensure URL reflects login gate for unauthorized direct URL navigation
      if (window.location.pathname !== '/admin/login') {
        window.history.replaceState({}, '', '/admin/login');
      }
    }
    return (
      <AdminLoginPage
        backendUnavailable={backendUnavailable}
        initialMessage={sessionError}
        onLoginSuccess={(verifiedAdmin) => {
          setAdmin(verifiedAdmin);
          setAuthState('authenticated');
          onNavigatePath('/admin');
        }}
        onAccessDenied={(email, message) => {
          setDeniedInfo({ email, reason: message });
          setAuthState('forbidden');
          onNavigatePath('/admin/access-denied');
        }}
        onBackToApp={handleExitToBusinessApp}
      />
    );
  }

  // Authenticated admin landing on /admin/login redirects to /admin
  const activePage: AdminRoute = currentRoute === '/admin/login' ? '/admin' : currentRoute;

  const renderPage = () => {
    switch (activePage) {
      case '/admin':
        return <AdminOverviewPage onNavigate={(r) => onNavigatePath(r)} />;
      case '/admin/organizations':
        return <AdminOrganizationsPage />;
      case '/admin/users':
        return <AdminUsersPage />;
      case '/admin/customers':
        return <AdminCustomersPage />;
      case '/admin/orders':
        return <AdminOrdersPage />;
      case '/admin/predictions':
        return <AdminPredictionsPage />;
      case '/admin/outreach':
        return <AdminOutreachPage />;
      case '/admin/quotations':
        return <AdminQuotationsPage />;
      case '/admin/imports':
        return <AdminImportsPage />;
      case '/admin/integrations':
        return <AdminIntegrationsPage />;
      case '/admin/upload-p2':
        return <AdminUploadP2Page />;
      case '/admin/logs':
        return <AdminLogsPage />;
      default:
        return <AdminOverviewPage onNavigate={(r) => onNavigatePath(r)} />;
    }
  };

  return (
    <AdminLayout
      currentRoute={activePage}
      onNavigate={(r) => onNavigatePath(r)}
      onExitToBusinessApp={handleExitToBusinessApp}
      onLogout={handleLogout}
      admin={admin}
    >
      {renderPage()}
    </AdminLayout>
  );
};
