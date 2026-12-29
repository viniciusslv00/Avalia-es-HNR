import React, { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { auth } from '../firebase';
import type { AdminAuthStatus } from '../lib/types';

interface AdminAuthViewProps {
  onAuthenticated: (token: string, email?: string | null) => void;
  onNavigateCandidate: () => void;
}

const DEFAULT_DOMAIN = 'hnrengenharia.com';

function GoogleLogo() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function AdminAuthView({ onAuthenticated, onNavigateCandidate }: AdminAuthViewProps) {
  const [status, setStatus] = useState<AdminAuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [authMode, setAuthMode] = useState<'google' | 'password'>('google');
  const [googleLoading, setGoogleLoading] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowedDomain = status?.allowedGoogleDomain || DEFAULT_DOMAIN;

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth-status')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          throw new Error('API_UNAVAILABLE');
        }
        return (await res.json()) as AdminAuthStatus;
      })
      .then((data: AdminAuthStatus) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        if (active) {
          setError(
            'Não foi possível conectar ao servidor da API (/api/admin/auth-status). Verifique se o backend está ativo no ambiente de hospedagem.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleGoogleLogin() {
    setError(null);
    setGoogleLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        hd: allowedDomain,
        prompt: 'select_account',
      });
      const credential = await signInWithPopup(auth, provider);
      const idToken = await credential.user.getIdToken(true);

      const res = await fetch('/api/admin/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        await signOut(auth).catch(() => {});
        setError(
          data.error ||
            `Acesso permitido apenas para contas Google do domínio @${allowedDomain}.`
        );
        return;
      }

      // Usa o idToken RS256 assinado pelo Google para validar em qualquer instância serverless sem deslogar
      onAuthenticated(idToken, data.email);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError(null);
      } else if (code === 'auth/popup-blocked') {
        setError('O navegador bloqueou a janela de login do Google. Libere pop-ups para este site e tente novamente.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          `Este domínio (${window.location.hostname}) ainda não está autorizado no Firebase Auth. Adicione-o em Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError('O login com Google ainda não está ativado no Firebase Authentication.');
      } else {
        setError('Não foi possível concluir o login com Google. Tente novamente.');
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint = status?.needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const body = status?.needsSetup ? { password, confirmPassword } : { password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsSetup && status) {
          setStatus({ ...status, needsSetup: true });
        }
        setError(data.error || 'Falha na autenticação.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token, null);
    } catch {
      setError('Erro de comunicação com o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
      <header className="w-full bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer truncate"
          >
            Avaliações - HNR Engenharia
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <span className="text-slate-900 whitespace-nowrap shrink-0">Painel do Administrador</span>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onNavigateCandidate}
              className="px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] cursor-pointer"
            >
              Área do avaliado
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
          <div className="lg:col-span-6 bg-[#0F172A] text-white rounded-xl p-6 sm:p-8 md:p-10 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-300 tracking-wide mb-3">
                Conformidade Técnica NR-13
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-balance">
                Gestão segura de avaliações para operadores de caldeiras
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-slate-300 max-w-md">
                Acesso administrativo protegido por conta corporativa Google. Cadastro com validação
                de CPF, senhas geradas no servidor, sorteio e correção sem exposição do gabarito ao
                navegador e pesquisa de satisfação anônima.
              </p>
            </div>

            <div className="mt-8 sm:mt-10 pt-6 border-t border-slate-800 space-y-3 text-sm text-slate-300">
              <div className="flex items-center justify-between gap-4">
                <span>Domínio autorizado</span>
                <span className="font-mono text-white font-medium text-xs sm:text-sm">
                  @{allowedDomain}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Questões por tentativa</span>
                <span className="font-mono tabular-nums text-white font-medium">20 sorteadas</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Critério de aprovação</span>
                <span className="font-mono tabular-nums text-white font-medium">70%</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Limiar da pesquisa anônima</span>
                <span className="font-mono tabular-nums text-white font-medium">Mín. 5 respostas</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 md:p-10 flex flex-col justify-center">
            {loadingStatus ? (
              <div className="space-y-4">
                <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                <div className="h-12 w-full bg-slate-100 rounded animate-pulse mt-6" />
              </div>
            ) : authMode === 'google' ? (
              <>
                <div className="flex items-center gap-2.5 text-[#0369A1] mb-3">
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  <span className="text-sm font-semibold">Acesso corporativo</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Entrar no painel
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Entre com sua conta Google corporativa{' '}
                  <strong className="font-mono text-slate-900">@{allowedDomain}</strong> para
                  gerenciar avaliados, acompanhar resultados e atualizar o banco de questões.
                </p>

                <div className="mt-7 space-y-4">
                  <button
                    type="button"
                    disabled={googleLoading}
                    onClick={handleGoogleLogin}
                    className="w-full h-12 px-4 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] cursor-pointer"
                  >
                    <GoogleLogo />
                    {googleLoading ? 'Validando conta Google...' : 'Entrar com Google'}
                  </button>

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 break-words"
                    >
                      {error}
                    </div>
                  )}
                </div>

                <div className="mt-7 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
                  <span>Validação criptográfica realizada no servidor.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setAuthMode('password');
                    }}
                    className="text-[#0369A1] hover:underline font-medium whitespace-nowrap text-left sm:text-right cursor-pointer"
                  >
                    Usar senha administrativa
                  </button>
                </div>
              </>
            ) : status?.needsSetup ? (
              <>
                <div className="flex items-center gap-2.5 text-[#0369A1] mb-3">
                  <KeyRound className="w-5 h-5" aria-hidden="true" />
                  <span className="text-sm font-semibold">Primeiro acesso por senha</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Defina a senha de administrador
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  A variável{' '}
                  <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                    ADMIN_PASSWORD
                  </code>{' '}
                  não foi definida. Cadastre uma senha alternativa (mínimo 8 caracteres) — ela será
                  salva apenas como hash.
                </p>

                <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="setup-password"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Nova senha de administrador
                    </label>
                    <div className="relative">
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                        maxLength={128}
                        autoComplete="new-password"
                        placeholder="Mínimo 8 caracteres"
                        className="w-full h-11 px-3.5 pr-11 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-confirm"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Confirmar senha
                    </label>
                    <input
                      id="setup-confirm"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Repita a senha"
                      className="w-full h-11 px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                    />
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Salvando...' : 'Definir senha e acessar painel'}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthMode('google');
                  }}
                  className="mt-5 text-xs font-medium text-[#0369A1] hover:underline text-left cursor-pointer"
                >
                  Voltar para login com Google (@{allowedDomain})
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2.5 text-slate-700 mb-3">
                  <Lock className="w-5 h-5 text-[#0369A1]" aria-hidden="true" />
                  <span className="text-sm font-semibold">Acesso por senha</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Entrar com senha administrativa
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Informe a senha de administrador configurada neste ambiente.
                </p>

                <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="admin-password"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Senha do administrador
                    </label>
                    <div className="relative">
                      <input
                        id="admin-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        autoComplete="current-password"
                        placeholder="Digite a senha administrativa"
                        className="w-full h-11 px-3.5 pr-11 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Verificando...' : 'Entrar no painel'}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthMode('google');
                  }}
                  className="mt-5 text-xs font-medium text-[#0369A1] hover:underline text-left cursor-pointer"
                >
                  Voltar para login com Google (@{allowedDomain})
                </button>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
