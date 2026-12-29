import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { AdminAuthStatus } from '../lib/types';

interface AdminAuthViewProps {
  onAuthenticated: (token: string) => void;
  onNavigateCandidate: () => void;
}

export function AdminAuthView({ onAuthenticated, onNavigateCandidate }: AdminAuthViewProps) {
  const [status, setStatus] = useState<AdminAuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint = status?.needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const body = status?.needsSetup ? { password, confirmPassword } : { password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
      onAuthenticated(data.token);
    } catch {
      setError('Erro de comunicação com o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
      <header className="w-full bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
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
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] cursor-pointer"
            >
              Área do avaliado
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 bg-[#0F172A] text-white rounded-xl p-8 md:p-10 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-300 tracking-wide mb-3">
                Conformidade Técnica NR-13
              </p>
              <h1 className="text-3xl font-bold tracking-tight leading-tight text-balance">
                Gestão segura de avaliações para operadores de caldeiras
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-slate-300 max-w-md">
                Acesso administrativo protegido. Cadastro com validação de CPF, senhas geradas no
                servidor, sorteio e correção sem exposição do gabarito ao navegador e pesquisa de
                satisfação anônima.
              </p>
            </div>

            <div className="mt-10 pt-6 border-t border-slate-800 space-y-3 text-sm text-slate-300">
              <div className="flex items-center justify-between gap-4">
                <span>Questões por tentativa</span>
                <span className="font-mono tabular-nums text-white font-medium">20 sorteadas</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Critério de aprovação</span>
                <span className="font-mono tabular-nums text-white font-medium">70%</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Proteção de gabarito</span>
                <span className="text-white font-medium">Exclusivo no servidor</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Limiar da pesquisa anônima</span>
                <span className="font-mono tabular-nums text-white font-medium">Mín. 5 respostas</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-8 md:p-10 flex flex-col justify-center">
            {loadingStatus ? (
              <div className="space-y-4">
                <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                <div className="h-11 w-full bg-slate-100 rounded animate-pulse mt-6" />
                <div className="h-11 w-full bg-slate-100 rounded animate-pulse" />
              </div>
            ) : status?.needsSetup ? (
              <>
                <div className="flex items-center gap-2.5 text-[#0369A1] mb-3">
                  <KeyRound className="w-5 h-5" aria-hidden="true" />
                  <span className="text-sm font-semibold">Primeiro acesso administrativo</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Defina a senha de administrador
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  A variável <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">ADMIN_PASSWORD</code> ainda não foi definida neste ambiente. Cadastre uma senha inicial (mínimo 8 caracteres) — ela será salva apenas como hash e este formulário ficará bloqueado após o envio.
                </p>

                <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                    className="w-full h-11 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] cursor-pointer"
                  >
                    {submitting ? 'Salvando...' : 'Definir senha e acessar painel'}
                  </button>
                </form>

                <p className="mt-5 text-xs text-slate-500 leading-relaxed">
                  Antes de publicar o site, configure também a variável <code className="font-mono">ADMIN_PASSWORD</code> no painel de segredos do ambiente. Ela sempre terá prioridade sobre a senha inicial.
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2.5 text-slate-700 mb-3">
                  <Lock className="w-5 h-5 text-[#0369A1]" aria-hidden="true" />
                  <span className="text-sm font-semibold">Acesso restrito</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Entrar no painel
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Informe a senha de administrador para gerenciar avaliados, acompanhar resultados e
                  atualizar o banco de questões.
                </p>

                <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                    className="w-full h-11 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] cursor-pointer"
                  >
                    {submitting ? 'Verificando...' : 'Entrar no painel'}
                  </button>
                </form>

                <div className="mt-6 pt-5 border-t border-slate-200 flex items-center gap-2 text-xs text-slate-500">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>
                    {status?.envConfigured
                      ? 'Senha validada diretamente pela variável de ambiente do servidor.'
                      : 'Nenhuma informação de usuários ou resultados é exibida sem autenticação.'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
