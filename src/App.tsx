import { useCallback, useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import { AdminAuthView } from './components/AdminAuthView';
import { AdminDashboard } from './components/AdminDashboard';
import { CandidatePortal } from './components/CandidatePortal';
import { auth, testFirestoreConnection } from './firebase';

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
  const [adminEmail, setAdminEmail] = useState<string | null>(null);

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

  const handleAdminLogout = useCallback(() => {
    setAdminToken(null);
    setAdminEmail(null);
    void signOut(auth).catch(() => {
      // Logout local já realizado; falha ao limpar sessão Firebase pode ser ignorada com segurança
    });
  }, []);

  if (route === 'candidate') {
    return <CandidatePortal />;
  }

  if (!adminToken) {
    return (
      <AdminAuthView
        onAuthenticated={(token, email) => {
          setAdminToken(token);
          setAdminEmail(email ?? null);
        }}
        onNavigateCandidate={() => navigate('candidate')}
      />
    );
  }

  return (
    <AdminDashboard
      token={adminToken}
      adminEmail={adminEmail}
      onLogout={handleAdminLogout}
      onNavigateCandidate={() => navigate('candidate')}
    />
  );
}
