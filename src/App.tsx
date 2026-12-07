/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { AppRoute } from './types/cbt';
import { HomePage } from './pages/HomePage';
import { ExamPage } from './pages/ExamPage';
import { ResultPage } from './pages/ResultPage';
import { GuruPage } from './pages/GuruPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { testConnection } from './lib/firebase';
import { ensureDefaultExamData } from './lib/firestoreSync';

function resolveRoute(pathname: string): AppRoute {
  if (pathname === '/exam') return '/exam';
  if (pathname === '/result') return '/result';
  if (pathname === '/guru') return '/guru';
  return '/';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => {
    if (typeof window === 'undefined') return '/';
    return resolveRoute(window.location.pathname);
  });

  useEffect(() => {
    void testConnection();
    void ensureDefaultExamData();

    const handlePopState = () => {
      setRoute(resolveRoute(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  return (
    <ErrorBoundary>
      {route === '/exam' ? (
        <ExamPage onNavigate={navigate} />
      ) : route === '/result' ? (
        <ResultPage onNavigate={navigate} />
      ) : route === '/guru' ? (
        <GuruPage onNavigate={navigate} />
      ) : (
        <HomePage onNavigate={navigate} />
      )}
    </ErrorBoundary>
  );
}
