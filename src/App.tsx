import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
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
  // Token administrativo mantido apenas em memória; persistência entre reloads usa Firebase Auth ou cookie HttpOnly (8h)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(() =>
    resolveRouteFromPathname(window.location.pathname) === 'admin'
  );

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

  // Restaura sessão administrativa automaticamente (Google Firebase Auth ou cookie HttpOnly de 8h)
  useEffect(() => {
    if (route !== 'admin') {
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    let refreshTimer: number | null = null;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (cancelled) return;

      if (user) {
        try {
          const idToken = await user.getIdToken();
          const res = await fetch('/api/admin/google-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ idToken }),
          });
          if (res.ok) {
            const data = await res.json();
            if (!cancelled) {
              // Usa o idToken RS256 do Google para resistir a troca de instâncias serverless na Vercel
              setAdminToken(idToken);
              setAdminEmail(data.email || user.email || null);
              setAuthChecking(false);
            }
            // Renova o token do Google automaticamente a cada 40 minutos (bem antes de expirar)
            if (refreshTimer) window.clearInterval(refreshTimer);
            refreshTimer = window.setInterval(async () => {
              try {
                const current = auth.currentUser;
                if (!current) return;
                const renewed = await current.getIdToken(true);
                if (!cancelled) {
                  setAdminToken(renewed);
                }
              } catch {
                // Mantém o token atual até próxima tentativa
              }
            }, 40 * 60 * 1000);
            return;
          }
          // Se a conta Google não for @hnrengenharia.com, encerra a sessão cliente
          await signOut(auth).catch(() => {});
        } catch {
          // Segue para verificar sessão via cookie HttpOnly
        }
      }

      // Fallback: verifica cookie HttpOnly de login por senha administrativa (válido por 8h)
      try {
        const res = await fetch('/api/admin/session', {
          method: 'GET',
          credentials: 'same-origin',
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data?.token) {
            setAdminToken(data.token);
            setAdminEmail(data.email || null);
            setAuthChecking(false);
            return;
          }
        }
      } catch {
        // Sem sessão ativa
      }

      if (!cancelled) {
        setAuthChecking(false);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (refreshTimer) window.clearInterval(refreshTimer);
    };
  }, [route]);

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
    void fetch('/api/admin/logout', {
      method: 'POST',
      credentials: 'same-origin',
    }).catch(() => {});
    void signOut(auth).catch(() => {});
  }, []);

  if (route === 'candidate') {
    return <CandidatePortal />;
  }

  if (authChecking && !adminToken) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F5F7] p-6">
        <div className="text-sm font-medium text-slate-600">Verificando sessão...</div>
      </div>
    );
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
