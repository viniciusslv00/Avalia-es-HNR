import { useCallback, useEffect, useState } from 'react';
import { AdminAuthView } from './components/AdminAuthView';
import { AdminDashboard } from './components/AdminDashboard';
import { CandidatePortal } from './components/CandidatePortal';
import { testFirestoreConnection } from './firebase';

type RoutePath = 'admin' | 'candidate';

function resolveRouteFromPathname(pathname: string): RoutePath {
  return pathname.startsWith('/prova') ? 'candidate' : 'admin';
}

export default function App() {
  const [route, setRoute] = useState<RoutePath>(() =>
    resolveRouteFromPathname(window.location.pathname)
  );
  // Token administrativo mantido estritamente em memória (nunca salvo em localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRouteFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((target: RoutePath) => {
    const path = target === 'candidate' ? '/prova' : '/';
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(target);
  }, []);

  if (route === 'candidate') {
    return <CandidatePortal />;
  }

  if (!adminToken) {
    return (
      <AdminAuthView
        onAuthenticated={(token) => setAdminToken(token)}
        onNavigateCandidate={() => navigate('candidate')}
      />
    );
  }

  return (
    <AdminDashboard
      token={adminToken}
      onLogout={() => setAdminToken(null)}
      onNavigateCandidate={() => navigate('candidate')}
    />
  );
}
