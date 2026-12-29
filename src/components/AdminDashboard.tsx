import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  History,
  KeyRound,
  LogOut,
  MessageSquareHeart,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { formatDateTimeBr, isValidCpfClient, maskCpfInput } from '../lib/cpf';
import type { AdminCandidateRow, AdminOverview } from '../lib/types';
import { AdminQuestionBankTab } from './AdminQuestionBankTab';
import { AdminSurveyTab } from './AdminSurveyTab';

interface AdminDashboardProps {
  token: string;
  adminEmail?: string | null;
  onLogout: () => void;
  onNavigateCandidate: () => void;
}

type AdminTab = 'users' | 'questions' | 'survey';

const STATUS_LABELS: Record<AdminCandidateRow['status'], string> = {
  nao_iniciou: 'Não iniciou',
  em_andamento: 'Em andamento',
  concluiu: 'Concluiu',
};

export function AdminDashboard({
  token,
  adminEmail,
  onLogout,
  onNavigateCandidate,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [candidates, setCandidates] = useState<AdminCandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'nao_iniciou' | 'em_andamento' | 'concluiu'>('all');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modal de cadastro/edição
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formCpf, setFormCpf] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);

  // Modal de histórico
  const [historyTarget, setHistoryTarget] = useState<AdminCandidateRow | null>(null);

  // Modal de exclusão
  const [deleteTarget, setDeleteTarget] = useState<AdminCandidateRow | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const loadOverview = useCallback(async () => {
    const res = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      onLogout();
      return;
    }
    const data: AdminOverview = await res.json();
    setOverview(data);
  }, [token, onLogout]);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);

      const res = await fetch(`/api/admin/candidates?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      setCandidates(data.candidates || []);
    } catch {
      showToast('error', 'Não foi possível carregar a lista de usuários.');
    } finally {
      setLoading(false);
    }
  }, [token, search, statusFilter, onLogout, showToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadCandidates();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadCandidates]);

  function openCreateModal() {
    setEditingId(null);
    setFormName('');
    setFormCpf('');
    setFormError(null);
    setFormOpen(true);
  }

  async function openEditModal(row: AdminCandidateRow) {
    setFormError(null);
    try {
      const res = await fetch(`/api/admin/candidates/${row.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Erro ao carregar dados do usuário.');
        return;
      }
      setEditingId(row.id);
      setFormName(data.fullName);
      setFormCpf(data.cpfFormatted);
      setFormOpen(true);
    } catch {
      showToast('error', 'Falha ao consultar dados para edição.');
    }
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (formName.trim().length < 3) {
      setFormError('Informe o nome completo (mínimo 3 caracteres).');
      return;
    }
    if (!isValidCpfClient(formCpf)) {
      setFormError('CPF inválido. Confira os números e dígitos verificadores.');
      return;
    }

    setFormSubmitting(true);
    try {
      const isEdit = Boolean(editingId);
      const url = isEdit ? `/api/admin/candidates/${editingId}` : '/api/admin/candidates';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ fullName: formName.trim(), cpf: formCpf }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Não foi possível salvar o usuário.');
        return;
      }

      setFormOpen(false);
      await Promise.all([loadCandidates(), loadOverview()]);

      if (!isEdit) {
        showToast(
          'success',
          `Usuário "${data.candidate.fullName}" cadastrado. A senha está visível na coluna Senha.`
        );
      } else {
        showToast('success', 'Usuário atualizado com sucesso.');
      }
    } catch {
      setFormError('Erro de comunicação com o servidor.');
    } finally {
      setFormSubmitting(false);
    }
  }

  async function handleResetPassword(row: AdminCandidateRow) {
    try {
      const res = await fetch(`/api/admin/candidates/${row.id}/reset-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Falha ao gerar nova senha.');
        return;
      }
      showToast('success', `Nova senha gerada para ${row.fullName} e atualizada na tabela.`);
      await loadCandidates();
    } catch {
      showToast('error', 'Erro ao gerar nova senha.');
    }
  }

  async function handleAllowRetake(row: AdminCandidateRow) {
    try {
      const res = await fetch(`/api/admin/candidates/${row.id}/allow-retake`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Não foi possível liberar nova tentativa.');
        return;
      }
      showToast(
        'success',
        `Nova tentativa liberada para ${row.fullName} (total permitido: ${data.allowedAttempts}).`
      );
      await Promise.all([loadCandidates(), loadOverview()]);
    } catch {
      showToast('error', 'Erro ao liberar nova tentativa.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/api/admin/candidates/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) {
        const data = await res.json();
        showToast('error', data.error || 'Não foi possível excluir o usuário.');
        return;
      }
      showToast('success', `Usuário "${deleteTarget.fullName}" removido.`);
      setDeleteTarget(null);
      await Promise.all([loadCandidates(), loadOverview()]);
    } catch {
      showToast('error', 'Erro ao excluir usuário.');
    }
  }

  async function handleExportResultsCsv() {
    try {
      const res = await fetch('/api/admin/export-csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'resultados-nr13.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('success', 'Arquivo CSV exportado com sucesso.');
    } catch {
      showToast('error', 'Erro ao exportar resultados.');
    }
  }

  async function handleCopyExamLink() {
    const examUrl = `${window.location.origin}/prova`;
    try {
      await navigator.clipboard.writeText(examUrl);
      setCopiedLink(true);
      showToast('success', `Link da área da prova copiado: ${examUrl}`);
      window.setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      showToast('error', `Copie o link manualmente: ${examUrl}`);
    }
  }

  async function handleCopyRowPassword(rowId: string, pwd: string) {
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedRowId(rowId);
      window.setTimeout(() => {
        setCopiedRowId((curr) => (curr === rowId ? null : curr));
      }, 2000);
    } catch {
      showToast('error', 'Não foi possível copiar a senha.');
    }
  }

  const navItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'users', label: 'Usuários', icon: Users },
    { id: 'questions', label: 'Banco de Questões', icon: Database },
    { id: 'survey', label: 'Satisfação', icon: MessageSquareHeart },
  ];

  const tabBreadcrumb =
    activeTab === 'users'
      ? 'Usuários e resultados'
      : activeTab === 'questions'
        ? 'Banco de questões'
        : 'Pesquisa de satisfação';

  return (
    <div className="min-h-screen flex bg-[#F4F5F7]">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#0F172A] text-slate-300 border-r border-slate-800">
        <div className="h-16 px-5 flex items-center border-b border-slate-800">
          <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0 truncate">
            Avaliações - HNR Engenharia
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1" aria-label="Navegação administrativa">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full h-10 px-3 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0369A1] text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <button
            type="button"
            onClick={handleCopyExamLink}
            className="w-full h-10 px-3 rounded-lg text-sm font-medium text-white bg-[#0369A1] hover:bg-[#075985] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedLink ? (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            {copiedLink ? 'Link copiado' : 'Compartilhar prova'}
          </button>
          <button
            type="button"
            onClick={onNavigateCandidate}
            className="w-full h-10 px-3 rounded-lg text-sm font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-800 transition-colors text-left whitespace-nowrap shrink-0 cursor-pointer"
          >
            Abrir página da prova
          </button>
          {(adminEmail || overview?.adminEmail) && (
            <p
              className="px-1 pb-1 text-xs text-slate-400 truncate"
              title={adminEmail || overview?.adminEmail || ''}
            >
              {adminEmail || overview?.adminEmail}
            </p>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="w-full h-10 px-3 rounded-lg text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-sm font-bold text-slate-900 whitespace-nowrap shrink-0 truncate max-w-[180px]">
              Avaliações - HNR Engenharia
            </span>
            <div className="hidden sm:flex items-center gap-2 text-sm text-slate-500 truncate">
              <span>Administração</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-900 font-medium">{tabBreadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyExamLink}
              className="h-10 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              ) : (
                <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{copiedLink ? 'Link copiado' : 'Link da prova'}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden h-10 px-3 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sair
            </button>
            {activeTab === 'users' && (
              <button
                type="button"
                onClick={openCreateModal}
                className="h-10 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                Novo usuário
              </button>
            )}
          </div>
        </header>

        {/* Mobile Tabs */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-9 px-3 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-[#0369A1] text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {toast && (
            <div
              role="status"
              className={`p-3.5 rounded-lg border text-sm flex items-center justify-between gap-4 ${
                toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Fechar aviso"
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'users' && (
            <>
              {/* Aviso crítico caso o ambiente serverless esteja sem banco compartilhado */}
              {overview && overview.persistenceMode === 'ephemeral_tmp' && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-sm text-amber-950 space-y-1.5">
                  <p className="font-semibold">
                    Armazenamento temporário ativo (dados não compartilhados entre computadores)
                  </p>
                  <p className="leading-relaxed">
                    Na Vercel, o diretório temporário local não é mantido entre acessos diferentes.
                    Para que todos os computadores vejam os mesmos usuários, senhas e resultados,
                    conecte um banco <strong>Upstash Redis / Vercel KV</strong> no painel de Storage
                    da Vercel e adicione as variáveis{' '}
                    <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">KV_REST_API_URL</code>{' '}
                    e{' '}
                    <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">KV_REST_API_TOKEN</code>{' '}
                    (ou{' '}
                    <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">UPSTASH_REDIS_REST_URL</code>{' '}
                    e{' '}
                    <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">UPSTASH_REDIS_REST_TOKEN</code>),
                    e depois faça um novo deploy.
                  </p>
                </div>
              )}

              {/* Aviso caso ADMIN_PASSWORD não esteja definida via env (e não esteja logado por Google) */}
              {overview && !overview.adminPasswordFromEnv && !(adminEmail || overview.adminEmail) && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
                  <strong>Configuração recomendada:</strong> antes de publicar, defina a variável de
                  ambiente <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">ADMIN_PASSWORD</code> no painel de segredos do ambiente. Ela sempre terá prioridade sobre a senha inicial.
                </div>
              )}

              {/* KPIs */}
              {overview && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Usuários cadastrados</p>
                    <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                      {overview.totalCandidates}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      {overview.notStarted} não iniciaram · {overview.inProgress} em andamento
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Provas concluídas</p>
                    <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                      {overview.completedUsers}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      {overview.completedAttemptsTotal} tentativa(s) finalizada(s)
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Taxa de aprovação</p>
                    <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                      {overview.approvalRate !== null
                        ? `${overview.approvalRate.toFixed(1).replace('.', ',')}%`
                        : '—'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Média:{' '}
                      <span className="font-mono tabular-nums">
                        {overview.averageScore !== null
                          ? `${overview.averageScore.toFixed(1).replace('.', ',')}%`
                          : '—'}
                      </span>{' '}
                      (corte: 70%)
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Pesquisa anônima</p>
                    <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                      {overview.surveyResponsesCount} / {overview.surveyThreshold}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {overview.surveyUnlocked
                        ? 'Relatório liberado'
                        : 'Bloqueada até 5 respostas'}
                    </p>
                  </div>
                </div>
              )}

              {/* Tabela de usuários */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
                    <div className="relative flex-1 max-w-sm">
                      <Search
                        className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar por nome ou CPF..."
                        className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                      />
                    </div>

                    <div
                      className="flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto"
                      role="group"
                      aria-label="Filtrar por status"
                    >
                      {(
                        [
                          { id: 'all', label: 'Todos' },
                          { id: 'nao_iniciou', label: 'Não iniciou' },
                          { id: 'em_andamento', label: 'Em andamento' },
                          { id: 'concluiu', label: 'Concluiu' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStatusFilter(tab.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            statusFilter === tab.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportResultsCsv}
                    className="h-10 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    Exportar CSV
                  </button>
                </div>

                {loading ? (
                  <div className="p-6 space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
                    ))}
                  </div>
                ) : candidates.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm font-medium text-slate-900">
                      {search || statusFilter !== 'all'
                        ? 'Nenhum usuário encontrado com esse filtro.'
                        : 'Nenhum avaliado cadastrado ainda.'}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Cadastre os operadores com nome completo e CPF para gerar as senhas de acesso.
                    </p>
                    {!search && statusFilter === 'all' && (
                      <button
                        type="button"
                        onClick={openCreateModal}
                        className="mt-5 h-10 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        Cadastrar primeiro usuário
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[1040px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-3 px-4">Nome completo</th>
                          <th className="py-3 px-4">CPF</th>
                          <th className="py-3 px-4">Senha</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Nota</th>
                          <th className="py-3 px-4">Última data</th>
                          <th className="py-3 px-4 text-right">Tentativas</th>
                          <th className="py-3 px-4 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {candidates.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900">{row.fullName}</div>
                              {row.isLocked && (
                                <p className="text-xs text-red-700 font-medium mt-0.5">
                                  Login bloqueado temporariamente
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-600 text-xs whitespace-nowrap">
                              {row.cpfObscured}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {row.password ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <code className="font-mono text-xs font-semibold text-slate-900 select-all">
                                    {row.password}
                                  </code>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyRowPassword(row.id, row.password!)}
                                    title="Copiar senha"
                                    aria-label={`Copiar senha de ${row.fullName}`}
                                    className="h-7 w-7 rounded flex items-center justify-center text-slate-400 hover:text-[#0369A1] hover:bg-slate-100 cursor-pointer"
                                  >
                                    {copiedRowId === row.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span
                                  className="text-xs text-slate-400"
                                  title="Clique em Gerar nova senha para exibir"
                                >
                                  —
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold ${
                                  row.status === 'concluiu'
                                    ? 'text-emerald-700'
                                    : row.status === 'em_andamento'
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {STATUS_LABELS[row.status]}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              {row.latestScore !== null ? (
                                <span
                                  className={
                                    row.latestPassed
                                      ? 'text-emerald-700 font-semibold'
                                      : 'text-red-700 font-semibold'
                                  }
                                >
                                  {row.latestScore.toFixed(1).replace('.', ',')}%
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 font-mono tabular-nums">
                              {formatDateTimeBr(row.lastDate)}
                            </td>
                            <td className="py-3 px-4 text-right text-xs font-mono tabular-nums text-slate-700">
                              {row.attemptsCount} / {row.allowedAttempts}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleAllowRetake(row)}
                                  disabled={row.status === 'em_andamento'}
                                  title={
                                    row.status === 'em_andamento'
                                      ? 'Aguarde a conclusão da tentativa em andamento'
                                      : 'Liberar nova tentativa'
                                  }
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-slate-600 hover:text-[#0369A1] hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                  aria-label={`Liberar nova tentativa para ${row.fullName}`}
                                >
                                  <RotateCcw className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleResetPassword(row)}
                                  title="Gerar nova senha"
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-slate-600 hover:text-[#0369A1] hover:bg-slate-100 cursor-pointer"
                                  aria-label={`Gerar nova senha para ${row.fullName}`}
                                >
                                  <KeyRound className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setHistoryTarget(row)}
                                  disabled={row.history.length === 0}
                                  title="Ver histórico de tentativas"
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-slate-600 hover:text-[#0369A1] hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                  aria-label={`Ver histórico de ${row.fullName}`}
                                >
                                  <History className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(row)}
                                  title="Editar usuário"
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                  aria-label={`Editar ${row.fullName}`}
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(row)}
                                  title="Excluir usuário"
                                  className="h-8 w-8 rounded-md flex items-center justify-center text-slate-600 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                                  aria-label={`Excluir ${row.fullName}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'questions' && (
            <AdminQuestionBankTab
              token={token}
              onUnauthorized={onLogout}
              onBankUpdated={loadOverview}
            />
          )}

          {activeTab === 'survey' && (
            <AdminSurveyTab token={token} onUnauthorized={onLogout} />
          )}
        </main>
      </div>

      {/* Modal Cadastro / Edição */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between gap-4">
              <h3 id="user-modal-title" className="text-lg font-bold text-slate-900">
                {editingId ? 'Editar usuário' : 'Cadastrar usuário'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Fechar"
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {editingId
                ? 'Atualize o nome completo ou CPF do avaliado.'
                : 'A senha aleatória de 8 caracteres será gerada automaticamente e exibida na coluna Senha da tabela.'}
            </p>

            <form onSubmit={handleSaveUser} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="candidate-name"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Nome completo
                </label>
                <input
                  id="candidate-name"
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex.: Maria Aparecida Souza"
                  className="w-full h-11 px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                />
              </div>

              <div>
                <label
                  htmlFor="candidate-cpf"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  CPF
                </label>
                <input
                  id="candidate-cpf"
                  type="text"
                  inputMode="numeric"
                  required
                  value={formCpf}
                  onChange={(e) => setFormCpf(maskCpfInput(e.target.value))}
                  placeholder="000.000.000-00"
                  className="w-full h-11 px-3.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                />
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  {formError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="h-10 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 cursor-pointer"
                >
                  {formSubmitting ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Cadastrar e gerar senha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Histórico */}
      {historyTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 id="history-modal-title" className="text-lg font-bold text-slate-900">
                  Histórico de tentativas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {historyTarget.fullName} ·{' '}
                  <span className="font-mono tabular-nums">{historyTarget.cpfObscured}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                aria-label="Fechar"
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {historyTarget.history.map((att) => (
                <div key={att.attemptNumber} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Tentativa {att.attemptNumber} ·{' '}
                      <span className="font-normal text-slate-600">
                        {att.status === 'completed' ? 'Concluída' : 'Em andamento'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Início: {formatDateTimeBr(att.startedAt)}
                      {att.finishedAt ? ` · Fim: ${formatDateTimeBr(att.finishedAt)}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    {att.score !== null && att.score !== undefined ? (
                      <>
                        <p
                          className={`text-sm font-bold font-mono tabular-nums ${
                            att.passed ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {att.score.toFixed(1).replace('.', ',')}%
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          {att.correctCount}/{att.totalQuestions} · {att.passed ? 'Aprovado' : 'Reprovado'}
                        </p>
                      </>
                    ) : (
                      <span className="text-xs text-amber-700 font-medium">Em aberto</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmação de Exclusão */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 id="delete-modal-title" className="text-lg font-bold text-slate-900">
              Excluir usuário?
            </h3>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              O cadastro de <strong>{deleteTarget.fullName}</strong> e seu histórico de tentativas
              serão removidos permanentemente. As respostas da pesquisa de satisfação permanecem
              preservadas por serem anônimas.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="h-10 px-4 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
