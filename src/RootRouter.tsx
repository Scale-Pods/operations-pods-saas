import React, { useEffect, useState, useCallback } from 'react';
import App from './App';
import { AdminRouter } from './admin/AdminRouter';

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

  if (isAdminPath) {
    return <AdminRouter pathname={pathname} onNavigatePath={navigatePath} />;
  }

  return <App />;
};
