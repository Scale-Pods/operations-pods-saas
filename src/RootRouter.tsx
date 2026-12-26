import React, { useEffect, useState, useCallback } from 'react';
import App from './App';
import { AdminRouter } from './admin/AdminRouter';
import { AuditApp } from './audit/AuditApp';
import { P4App } from './inventory/P4App';
import { P2InstagramCallback } from './components/customerCare/P2InstagramCallback';

export const RootRouter: React.FC = () => {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigatePath = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAuditPath = pathname === '/p3' || pathname.startsWith('/p3/');

  if (pathname === '/p4' || pathname.startsWith('/p4/')) {
    return <P4App onNavigatePath={navigatePath} />;
  }

  if (isAdminPath) {
    return <AdminRouter pathname={pathname} onNavigatePath={navigatePath} />;
  }

  if (isAuditPath) {
    return <AuditApp onNavigatePath={navigatePath} />;
  }

  if (pathname === '/instagram/callback') {
    return (
      <P2InstagramCallback
        onDone={() => {
          window.history.replaceState({}, '', '/?ig_oauth=done');
          setPathname('/');
        }}
      />
    );
  }

  return <App />;
};
