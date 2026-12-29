import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  LogOut,
  Mail,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatDateTimeBr, isValidCpfClient, maskCpfInput } from '../lib/cpf';
import {
  SURVEY_CRITERIA,
  type ActiveAttempt,
  type AttemptHistoryItem,
  type AttemptReviewResponse,
  type CandidateState,
  type OptionKey,
} from '../lib/types';

type RatingKey = (typeof SURVEY_CRITERIA)[number]['key'];
type ReviewFilter = 'all' | 'wrong' | 'correct';

const SUPPORT_EMAIL = 'engenharia@hnrengenharia.com';
const RETAKE_MESSAGE =
  'Prova já realizada, para nova tentativa contate o suporte através do E-mail: engenharia@hnrengenharia.com';

export function CandidatePortal() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<CandidateState | null>(null);
  const [loadingState, setLoadingState] = useState(false);

  // Login
  const [cpf, setCpf] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [lgpdAccepted, setLgpdAccepted] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Prova ativa
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttempt | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, OptionKey>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [examError, setExamError] = useState<string | null>(null);
  const [startingExam, setStartingExam] = useState(false);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);

  // Resultado recém-concluído e pesquisa anônima obrigatória
  const [latestResult, setLatestResult] = useState<AttemptHistoryItem | null>(null);
  const [surveyAttemptId, setSurveyAttemptId] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Partial<Record<RatingKey, number>>>({});
  const [comment, setComment] = useState('');
  const [surveySubmitting, setSurveySubmitting] = useState(false);
  const [surveyError, setSurveyError] = useState<string | null>(null);
  const [surveyDone, setSurveyDone] = useState(false);

  // Revisão das questões respondidas
  const [reviewData, setReviewData] = useState<AttemptReviewResponse | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  const handleLogout = useCallback(() => {
    setToken(null);
    setState(null);
    setActiveAttempt(null);
    setAnswers({});
    setCurrentIdx(0);
    setLatestResult(null);
    setSurveyAttemptId(null);
    setSurveyDone(false);
    setRatings({});
    setComment('');
    setPassword('');
    setLoginError(null);
    setExamError(null);
    setReviewData(null);
    setReviewError(null);
    setReviewFilter('all');
  }, []);

  const loadState = useCallback(
    async (bearer: string) => {
      setLoadingState(true);
      setExamError(null);
      try {
        const res = await fetch('/api/candidate/state', {
          headers: { Authorization: `Bearer ${bearer}` },
        });
        if (res.status === 401) {
          handleLogout();
          return null;
        }
        const data: CandidateState = await res.json();
        setState(data);
        if (data.activeAttempt) {
          setActiveAttempt(data.activeAttempt);
          setAnswers(data.activeAttempt.answers || {});
          setSurveyAttemptId(null);
          setReviewData(null);
          const firstUnanswered = data.activeAttempt.questions.findIndex(
            (q) => !(data.activeAttempt!.answers || {})[q.questionId]
          );
          setCurrentIdx(firstUnanswered >= 0 ? firstUnanswered : 0);
        } else {
          setActiveAttempt(null);
          setAnswers({});
          if (data.pendingSurveyAttemptId) {
            setSurveyAttemptId(data.pendingSurveyAttemptId);
            setReviewData(null);
          } else {
            setSurveyAttemptId(null);
          }
        }
        return data;
      } catch {
        setExamError('Erro ao carregar dados da avaliação. Recarregue a página.');
        return null;
      } finally {
        setLoadingState(false);
      }
    },
    [handleLogout]
  );

  useEffect(() => {
    if (token) {
      loadState(token);
    }
  }, [token, loadState]);

  async function handleOpenReview(attemptId: string) {
    if (!token) return;
    setReviewLoading(true);
    setReviewError(null);
    setExamError(null);
    setReviewFilter('all');
    try {
      const res = await fetch(`/api/candidate/attempts/${encodeURIComponent(attemptId)}/review`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setReviewError(data.error || 'Não foi possível carregar a revisão das questões.');
        return;
      }
      setReviewData(data as AttemptReviewResponse);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setReviewError('Erro de comunicação ao carregar a revisão. Tente novamente.');
    } finally {
      setReviewLoading(false);
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);

    if (!lgpdAccepted) {
      setLoginError('Confirme a ciência do aviso de privacidade (LGPD) antes de entrar.');
      return;
    }
    if (!isValidCpfClient(cpf)) {
      setLoginError('CPF inválido. Verifique os dígitos informados.');
      return;
    }

    setLoggingIn(true);
    try {
      const res = await fetch('/api/candidate/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cpf, password, lgpdAccepted }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || 'Não foi possível realizar o login.');
        return;
      }
      setPassword('');
      setToken(data.token);
    } catch {
      setLoginError('Erro de comunicação com o servidor. Tente novamente.');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleStartExam() {
    if (!token) return;
    setStartingExam(true);
    setExamError(null);
    setLatestResult(null);
    setSurveyDone(false);
    setReviewData(null);
    try {
      const res = await fetch('/api/candidate/start-exam', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setExamError(data.error || 'Não foi possível iniciar a avaliação.');
        return;
      }
      setActiveAttempt(data.activeAttempt);
      setAnswers(data.activeAttempt.answers || {});
      const firstUnanswered = data.activeAttempt.questions.findIndex(
        (q: { questionId: string }) => !(data.activeAttempt.answers || {})[q.questionId]
      );
      setCurrentIdx(firstUnanswered >= 0 ? firstUnanswered : 0);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setExamError('Falha ao iniciar a prova. Tente novamente.');
    } finally {
      setStartingExam(false);
    }
  }

  async function handleSelectAnswer(questionId: string, option: OptionKey) {
    if (!token || !activeAttempt) return;
    setExamError(null);
    const previous = answers[questionId];
    setAnswers((prev) => ({ ...prev, [questionId]: option }));
    setSavingQuestionId(questionId);

    try {
      const res = await fetch('/api/candidate/answer', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ questionId, option }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) {
        const data = await res.json();
        setAnswers((prev) => {
          const copy = { ...prev };
          if (previous) copy[questionId] = previous;
          else delete copy[questionId];
          return copy;
        });
        setExamError(data.error || 'Não foi possível salvar esta resposta.');
      }
    } catch {
      setAnswers((prev) => {
        const copy = { ...prev };
        if (previous) copy[questionId] = previous;
        else delete copy[questionId];
        return copy;
      });
      setExamError('Sem conexão para salvar a resposta. Verifique sua internet e marque novamente.');
    } finally {
      setSavingQuestionId((curr) => (curr === questionId ? null : curr));
    }
  }

  async function handleConfirmFinishExam() {
    if (!token) return;
    setSubmittingExam(true);
    setExamError(null);
    try {
      const res = await fetch('/api/candidate/finish-exam', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setShowFinishModal(false);
        setExamError(data.error || 'Não foi possível finalizar a avaliação.');
        return;
      }
      setShowFinishModal(false);
      setActiveAttempt(null);
      setAnswers({});
      setLatestResult(data.result);
      setSurveyAttemptId(data.result.id);
      await loadState(token);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setShowFinishModal(false);
      setExamError('Erro de comunicação ao enviar a prova. Suas respostas estão salvas; tente novamente.');
    } finally {
      setSubmittingExam(false);
    }
  }

  async function handleSubmitSurvey(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !surveyAttemptId) return;
    setSurveyError(null);

    const missing = SURVEY_CRITERIA.find((c) => !ratings[c.key]);
    if (missing) {
      setSurveyError(`Avalie o item "${missing.label}" com uma nota de 1 a 5.`);
      return;
    }

    setSurveySubmitting(true);
    try {
      const res = await fetch('/api/candidate/survey', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          attemptId: surveyAttemptId,
          clarity: ratings.clarity,
          adequacy: ratings.adequacy,
          usability: ratings.usability,
          timePace: ratings.timePace,
          environment: ratings.environment,
          leadershipSupport: ratings.leadershipSupport,
          workUtility: ratings.workUtility,
          comment: comment.trim(),
        }),
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setSurveyError(data.error || 'Não foi possível registrar a pesquisa.');
        return;
      }
      setSurveyDone(true);
      setSurveyAttemptId(null);
      setRatings({});
      setComment('');
      if (data.result) {
        setLatestResult(data.result as AttemptHistoryItem);
      }
      await loadState(token);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setSurveyError('Erro de comunicação ao enviar a pesquisa.');
    } finally {
      setSurveySubmitting(false);
    }
  }

  // Cabeçalho unificado sem link para Admin
  const header = (
    <header className="w-full bg-white border-b border-slate-200 sticky top-0 z-30">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
        <span className="text-sm sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 truncate">
          Avaliações - HNR Engenharia
        </span>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-sm font-medium text-slate-600 whitespace-nowrap shrink-0">
            {activeAttempt
              ? `Tentativa ${activeAttempt.attemptNumber}`
              : reviewData
                ? `Revisão · Tentativa ${reviewData.attemptNumber}`
                : 'Portal do Avaliado'}
          </span>

          {token ? (
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3 sm:px-3.5 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              Sair
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );

  // =========================================================
  // TELA 1: LOGIN DO AVALIADO (COM AVISO LGPD)
  // =========================================================
  if (!token) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
        {header}
        <main className="flex-1 flex items-center justify-center px-3.5 sm:px-6 py-6 sm:py-10">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Acessar avaliação NR-13
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Entre com seu CPF e a senha individual fornecida pelo administrador.
            </p>

            <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="login-cpf"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  CPF
                </label>
                <input
                  id="login-cpf"
                  type="text"
                  inputMode="numeric"
                  required
                  value={cpf}
                  onChange={(e) => setCpf(maskCpfInput(e.target.value))}
                  placeholder="000.000.000-00"
                  autoComplete="username"
                  className="w-full h-11 px-3.5 text-base sm:text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Senha
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha de 8 caracteres"
                    autoComplete="current-password"
                    className="w-full h-11 px-3.5 pr-11 text-base sm:text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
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

              {/* Aviso de Privacidade LGPD */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <ShieldCheck className="w-4 h-4 text-[#0369A1] shrink-0" aria-hidden="true" />
                  <span>Aviso de Privacidade (LGPD)</span>
                </div>
                <p>
                  Coletamos apenas o necessário para a avaliação técnica obrigatória (NR-13): nome
                  completo, CPF e registro das suas tentativas. Sua senha é protegida por hash e a
                  pesquisa de satisfação ao final é totalmente anônima e desvinculada do seu
                  cadastro.
                </p>
                <label className="flex items-start gap-2.5 pt-1 text-slate-800 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lgpdAccepted}
                    onChange={(e) => setLgpdAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0369A1] focus:ring-[#0369A1] shrink-0"
                  />
                  <span>Li e estou ciente do uso dos meus dados para esta avaliação.</span>
                </label>
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="break-words">{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loggingIn}
                className="w-full h-11 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loggingIn ? 'Entrando...' : 'Entrar'}
              </button>

              <p className="text-xs text-slate-500 text-center">
                Após 5 tentativas incorretas, o acesso é bloqueado temporariamente por 15 minutos.
              </p>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // =========================================================
  // CARREGANDO ESTADO DO AVALIADO
  // =========================================================
  if (loadingState && !state) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
        {header}
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-2xl space-y-4">
            <div className="h-8 w-52 bg-slate-200 rounded animate-pulse" />
            <div className="h-48 w-full bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        </main>
      </div>
    );
  }

  // =========================================================
  // TELA 2: PROVA EM ANDAMENTO (RETOMÁVEL E RESPONSIVA)
  // =========================================================
  if (activeAttempt) {
    const total = activeAttempt.totalQuestions;
    const answeredCount = activeAttempt.questions.filter((q) => Boolean(answers[q.questionId])).length;
    const allAnswered = answeredCount === total;
    const currentQuestion = activeAttempt.questions[currentIdx];
    const selectedOpt = answers[currentQuestion.questionId];

    return (
      <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
        {header}
        <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
          {/* Progresso e navegador */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 sm:space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <span className="font-semibold text-slate-900">
                Questão {currentIdx + 1} de {total}
              </span>
              <span className="text-slate-600 font-mono tabular-nums text-xs sm:text-sm">
                {answeredCount}/{total} respondidas
                {savingQuestionId ? ' · Salvando...' : ' · Salvo'}
              </span>
            </div>

            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0369A1] transition-all duration-200"
                style={{ width: `${(answeredCount / total) * 100}%` }}
              />
            </div>

            {/* Navegador responsivo: 5 colunas no celular, 10 no tablet, 20 no desktop */}
            <div
              className="grid grid-cols-5 sm:grid-cols-10 md:grid-cols-20 gap-1.5"
              role="navigation"
              aria-label="Navegação entre questões"
            >
              {activeAttempt.questions.map((q, idx) => {
                const isCurrent = idx === currentIdx;
                const isAnswered = Boolean(answers[q.questionId]);
                return (
                  <button
                    key={q.questionId}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    aria-label={`Questão ${idx + 1}${isAnswered ? ' (respondida)' : ' (não respondida)'}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`h-10 sm:h-9 rounded-md text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#0369A1] text-white ring-2 ring-[#0369A1]/30'
                        : isAnswered
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {examError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{examError}</span>
            </div>
          )}

          {/* Card da questão */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8">
            <h2 className="text-base sm:text-xl font-semibold text-slate-900 leading-relaxed break-words">
              <span className="font-mono text-[#0369A1] mr-2">
                {String(currentIdx + 1).padStart(2, '0')}.
              </span>
              {currentQuestion.text}
            </h2>

            <div className="mt-5 sm:mt-6 space-y-2.5 sm:space-y-3" role="radiogroup" aria-label="Alternativas">
              {currentQuestion.options.map((opt) => {
                const isSelected = selectedOpt === opt.displayKey;
                return (
                  <button
                    key={opt.displayKey}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => handleSelectAnswer(currentQuestion.questionId, opt.displayKey)}
                    className={`w-full min-h-[48px] text-left p-3.5 sm:p-4 rounded-lg border transition-colors flex items-start gap-3 sm:gap-3.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0369A1] ${
                      isSelected
                        ? 'border-[#0369A1] bg-sky-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-md shrink-0 flex items-center justify-center text-xs font-mono font-bold ${
                        isSelected
                          ? 'bg-[#0369A1] text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {opt.displayKey}
                    </span>
                    <span className="text-sm sm:text-base leading-snug pt-0.5 break-words min-w-0">
                      {opt.text}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 sm:mt-8 pt-5 sm:pt-6 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="min-h-[44px] sm:h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={currentIdx === total - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(total - 1, i + 1))}
                  className="min-h-[44px] sm:h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  Próxima
                  <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                disabled={!allAnswered}
                onClick={() => setShowFinishModal(true)}
                title={
                  allAnswered
                    ? 'Enviar avaliação para correção'
                    : `Responda todas as questões (faltam ${total - answeredCount})`
                }
                className="w-full sm:w-auto min-h-[44px] sm:h-10 px-5 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                {allAnswered
                  ? 'Finalizar e enviar'
                  : `Faltam ${total - answeredCount} questão(ões)`}
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-500 text-center px-2">
            Suas respostas são salvas automaticamente no servidor. Se a página for fechada ou
            recarregada, você retomará exatamente esta mesma prova.
          </p>
        </main>

        {showFinishModal && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="finish-exam-title"
          >
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 sm:p-6">
              <h3 id="finish-exam-title" className="text-lg font-bold text-slate-900">
                Confirmar envio da prova?
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Todas as <strong>{total} questões</strong> foram respondidas. Após confirmar o envio,
                esta tentativa será encerrada e corrigida no servidor, sem possibilidade de alteração.
              </p>
              <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={submittingExam}
                  onClick={() => setShowFinishModal(false)}
                  className="w-full sm:w-auto min-h-[44px] sm:h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Revisar respostas
                </button>
                <button
                  type="button"
                  disabled={submittingExam}
                  onClick={handleConfirmFinishExam}
                  className="w-full sm:w-auto min-h-[44px] sm:h-10 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 cursor-pointer"
                >
                  {submittingExam ? 'Enviando...' : 'Confirmar e finalizar'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================
  // TELA 3: QUESTIONÁRIO DE SATISFAÇÃO ANÔNIMO OBRIGATÓRIO
  // =========================================================
  if (surveyAttemptId) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
        {header}
        <main className="flex-1 max-w-3xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Pesquisa de satisfação obrigatória
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Sua prova foi registrada com sucesso. Responda à pesquisa abaixo para liberar sua{' '}
              <strong>nota e a revisão das questões</strong>. A pesquisa é{' '}
              <strong>totalmente anônima</strong>, separada do seu nome e CPF, e{' '}
              <strong>não interfere na sua nota</strong>.
            </p>

            <form onSubmit={handleSubmitSurvey} className="mt-6 sm:mt-8 space-y-6 sm:space-y-7">
              {SURVEY_CRITERIA.map((criterion, idx) => {
                const selected = ratings[criterion.key];
                return (
                  <div
                    key={criterion.key}
                    className="space-y-3 pb-5 sm:pb-6 border-b border-slate-100 last:border-b-0"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {idx + 1}. {criterion.label}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{criterion.description}</p>
                    </div>
                    <div className="space-y-1.5">
                      <div
                        className="flex items-center gap-2 sm:gap-3"
                        role="radiogroup"
                        aria-label={criterion.label}
                      >
                        {[1, 2, 3, 4, 5].map((score) => (
                          <button
                            key={score}
                            type="button"
                            role="radio"
                            aria-checked={selected === score}
                            onClick={() =>
                              setRatings((prev) => ({ ...prev, [criterion.key]: score }))
                            }
                            className={`flex-1 min-w-[44px] max-w-[56px] h-12 sm:h-11 rounded-lg text-sm font-mono font-bold transition-colors cursor-pointer ${
                              selected === score
                                ? 'bg-[#0369A1] text-white'
                                : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {score}
                          </button>
                        ))}
                        <span className="hidden sm:inline text-xs text-slate-500 ml-2">
                          1 = Muito insatisfeito · 5 = Muito satisfeito
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-500 sm:hidden max-w-[312px]">
                        <span>Muito insatisfeito</span>
                        <span>Muito satisfeito</span>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="pt-2">
                <label
                  htmlFor="survey-comment"
                  className="block text-sm font-semibold text-slate-900 mb-1.5"
                >
                  Sugestões ou comentários (opcional)
                </label>
                <p className="text-xs text-slate-500 mb-2">
                  Não inclua seu nome ou dados pessoais no texto para preservar o anonimato.
                </p>
                <textarea
                  id="survey-comment"
                  rows={4}
                  maxLength={1500}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Compartilhe sugestões de melhoria sobre o treinamento ou a avaliação..."
                  className="w-full p-3.5 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
                />
              </div>

              {surveyError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{surveyError}</span>
                </div>
              )}

              <div className="flex items-center justify-end pt-2">
                <button
                  type="submit"
                  disabled={surveySubmitting}
                  className="w-full sm:w-auto min-h-[46px] sm:h-11 px-6 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 cursor-pointer"
                >
                  {surveySubmitting ? 'Enviando...' : 'Enviar pesquisa e ver nota'}
                </button>
              </div>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // =========================================================
  // TELA 4: REVISÃO DAS QUESTÕES RESPONDIDAS
  // =========================================================
  if (reviewData) {
    const wrongCount = reviewData.questions.filter((q) => !q.isCorrect).length;
    const filteredQuestions = reviewData.questions.filter((q) => {
      if (reviewFilter === 'wrong') return !q.isCorrect;
      if (reviewFilter === 'correct') return q.isCorrect;
      return true;
    });

    return (
      <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
        {header}
        <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Revisão da Tentativa #{reviewData.attemptNumber}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5 font-mono tabular-nums">
                  {reviewData.finishedAt ? `Concluída em ${formatDateTimeBr(reviewData.finishedAt)}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setReviewData(null)}
                className="w-full sm:w-auto min-h-[44px] sm:h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                Voltar ao resumo
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">Nota final</p>
                <p
                  className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                    reviewData.passed ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {reviewData.score.toFixed(1).replace('.', ',')}%
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">Acertos</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {reviewData.correctCount} / {reviewData.totalQuestions}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-medium text-slate-500">Situação (corte {reviewData.passingScore}%)</p>
                <p
                  className={`mt-1.5 text-base font-bold inline-flex items-center gap-1.5 ${
                    reviewData.passed ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {reviewData.passed ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                      Aprovado
                    </>
                  ) : (
                    <>
                      <XCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                      Reprovado
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Filtro de questões */}
            <div
              className="flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto"
              role="group"
              aria-label="Filtrar questões revisadas"
            >
              {(
                [
                  { id: 'all', label: `Todas (${reviewData.totalQuestions})` },
                  { id: 'wrong', label: `Erros (${wrongCount})` },
                  { id: 'correct', label: `Acertos (${reviewData.correctCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReviewFilter(tab.id)}
                  className={`flex-1 sm:flex-none px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    reviewFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredQuestions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
              Nenhuma questão encontrada neste filtro.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredQuestions.map((q) => (
                <article
                  key={q.questionId}
                  className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed break-words flex-1 min-w-0">
                      <span className="font-mono text-[#0369A1] mr-2">
                        {String(q.index).padStart(2, '0')}.
                      </span>
                      {q.text}
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${
                        q.isCorrect ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {q.isCorrect ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Acertou
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Errou
                        </>
                      )}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {q.options.map((opt) => {
                      const isSelected = q.selectedKey === opt.displayKey;
                      const isCorrectOpt = q.correctKey === opt.displayKey;

                      let containerClass = 'border-slate-200 bg-white text-slate-700';
                      let badgeClass = 'bg-slate-100 text-slate-700';
                      if (isCorrectOpt) {
                        containerClass = 'border-emerald-300 bg-emerald-50/70 text-emerald-950';
                        badgeClass = 'bg-emerald-700 text-white';
                      } else if (isSelected && !q.isCorrect) {
                        containerClass = 'border-red-300 bg-red-50/70 text-red-950';
                        badgeClass = 'bg-red-700 text-white';
                      }

                      return (
                        <div
                          key={opt.displayKey}
                          className={`p-3 sm:p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-start justify-between gap-2 ${containerClass}`}
                        >
                          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                            <span
                              className={`w-6 h-6 sm:w-7 sm:h-7 rounded-md shrink-0 flex items-center justify-center text-xs font-mono font-bold ${badgeClass}`}
                            >
                              {opt.displayKey}
                            </span>
                            <span className="text-sm leading-snug pt-0.5 break-words min-w-0">
                              {opt.text}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0 pl-8 sm:pl-2">
                            {isSelected && (
                              <span
                                className={`text-[11px] font-semibold whitespace-nowrap ${
                                  q.isCorrect ? 'text-emerald-800' : 'text-red-800'
                                }`}
                              >
                                Sua resposta
                              </span>
                            )}
                            {isSelected && !q.isCorrect && (
                              <span className="text-[11px] text-slate-400">·</span>
                            )}
                            {isCorrectOpt && !q.isCorrect && (
                              <span className="text-[11px] font-semibold text-emerald-800 whitespace-nowrap">
                                Alternativa correta
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="flex justify-center pt-2 pb-4">
            <button
              type="button"
              onClick={() => {
                setReviewData(null);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="w-full sm:w-auto min-h-[44px] sm:h-10 px-5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              Voltar ao resumo
            </button>
          </div>
        </main>
      </div>
    );
  }

  // =========================================================
  // TELA 5: PAINEL INICIAL / INSTRUÇÕES / RESULTADO / HISTÓRICO
  // =========================================================
  const latestCompletedWithScore =
    latestResult && typeof latestResult.score === 'number'
      ? latestResult
      : state?.history.find((h) => h.surveySubmitted && typeof h.score === 'number') || null;

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F5F7]">
      {header}
      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
        {/* Identificação compacta */}
        {state && (
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight break-words">
              Olá, {state.profile.fullName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 font-mono tabular-nums">
              CPF {state.profile.cpfObscured} · Tentativas: {state.attemptsUsed} /{' '}
              {state.allowedAttempts}
            </p>
          </div>
        )}

        {(examError || reviewError) && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{examError || reviewError}</span>
          </div>
        )}

        {/* Card de resultado final após concluir a pesquisa obrigatória */}
        {surveyDone && latestCompletedWithScore && (
          <div
            role="status"
            className={`p-5 sm:p-6 rounded-xl border space-y-4 ${
              latestCompletedWithScore.passed
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-red-50 border-red-200 text-red-950'
            }`}
          >
            <div className="flex items-start gap-3">
              {latestCompletedWithScore.passed ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <XCircle className="w-6 h-6 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-base sm:text-lg font-bold">
                  {latestCompletedWithScore.passed
                    ? 'Avaliação concluída — Aprovado'
                    : 'Avaliação concluída — Reprovado'}
                </p>
                <p className="text-sm mt-0.5 opacity-90">
                  Obrigado por responder à pesquisa de satisfação anônima.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white/80 border border-black/10 rounded-lg p-4">
              <div>
                <p className="text-xs text-slate-600">Nota final</p>
                <p
                  className={`text-2xl font-bold font-mono tabular-nums ${
                    latestCompletedWithScore.passed ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {latestCompletedWithScore.score!.toFixed(1).replace('.', ',')}%
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-600">Acertos</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {latestCompletedWithScore.correctCount}/{latestCompletedWithScore.totalQuestions}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-600">Critério de aprovação</p>
                <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-800 mt-1">
                  {state?.examConfig.passingScore ?? 70}%
                </p>
              </div>
            </div>

            {latestCompletedWithScore.id && (
              <div>
                <button
                  type="button"
                  disabled={reviewLoading}
                  onClick={() => handleOpenReview(latestCompletedWithScore.id!)}
                  className="w-full sm:w-auto min-h-[44px] sm:h-10 px-5 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {reviewLoading ? 'Carregando revisão...' : 'Revisar questões respondidas'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Instruções e início da prova */}
        {state && state.attemptsRemaining > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-5">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                Instruções antes de iniciar
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Leia com atenção antes de começar a sua avaliação técnica NR-13.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
              <strong>Atenção:</strong> cada usuário tem direito a{' '}
              <strong>uma única tentativa</strong>. A tentativa é contabilizada no momento em que
              você clica em iniciar. Novas tentativas só podem ser liberadas pelo administrador.
            </div>

            <ul className="space-y-2.5 text-sm text-slate-700 list-disc list-inside leading-relaxed">
              <li>
                A avaliação contém <strong>{state.examConfig.questionCount} questões</strong>{' '}
                sorteadas do banco oficial, com ordem das questões e das alternativas embaralhadas.
              </li>
              <li>
                Se a página for fechada ou recarregada, você retomará a <strong>mesma prova</strong>{' '}
                com todas as respostas já marcadas.
              </li>
              <li>
                O envio só é liberado quando todas as {state.examConfig.questionCount} questões
                estiverem respondidas, com confirmação antes da finalização.
              </li>
              <li>
                Ao finalizar a prova, será exibida a{' '}
                <strong>pesquisa de satisfação anônima obrigatória</strong>. Logo após enviá-la,
                você verá sua nota (aprovação: {state.examConfig.passingScore}%) e poderá revisar as
                questões respondidas.
              </li>
            </ul>

            <div className="pt-1">
              <button
                type="button"
                disabled={startingExam || !state.examConfig.canStartExam}
                onClick={handleStartExam}
                className="w-full sm:w-auto min-h-[46px] sm:h-11 px-6 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {startingExam
                  ? 'Preparando prova...'
                  : state.examConfig.availableQuestions < state.examConfig.questionCount
                    ? 'Banco de questões incompleto'
                    : 'Iniciar avaliação'}
              </button>
            </div>
          </div>
        )}

        {/* Sem tentativas restantes */}
        {state && state.attemptsRemaining === 0 && !surveyDone && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">Avaliação já realizada</h2>
            <p className="text-sm text-slate-700 leading-relaxed">{RETAKE_MESSAGE}</p>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#0369A1] hover:underline break-all"
            >
              <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
              {SUPPORT_EMAIL}
            </a>
          </div>
        )}

        {/* Histórico de tentativas concluídas */}
        {state && state.history.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">Histórico de tentativas</h3>
            </div>

            {/* Cards mobile */}
            <div className="sm:hidden divide-y divide-slate-100">
              {state.history.map((att) => (
                <div key={att.attemptNumber} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                        Tentativa #{att.attemptNumber}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatDateTimeBr(att.finishedAt)}
                      </p>
                    </div>
                    {att.surveySubmitted && typeof att.score === 'number' ? (
                      <div className="text-right">
                        <p
                          className={`text-base font-bold font-mono tabular-nums ${
                            att.passed ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {att.score.toFixed(1).replace('.', ',')}%
                        </p>
                        <p
                          className={`text-xs font-semibold inline-flex items-center gap-1 ${
                            att.passed ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {att.passed ? (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {att.passed ? 'Aprovado' : 'Reprovado'} ({att.correctCount}/{att.totalQuestions})
                        </p>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-amber-700">
                        Pesquisa pendente
                      </span>
                    )}
                  </div>

                  {att.surveySubmitted && att.id && (
                    <button
                      type="button"
                      disabled={reviewLoading}
                      onClick={() => handleOpenReview(att.id!)}
                      className="w-full min-h-[42px] px-3.5 text-sm font-medium text-[#0369A1] bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100 inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
                      Revisar questões
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Tabela desktop */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-6">Tentativa</th>
                    <th className="py-3 px-6">Concluída em</th>
                    <th className="py-3 px-6 text-right">Nota</th>
                    <th className="py-3 px-6 text-right">Resultado</th>
                    <th className="py-3 px-6 text-right">Revisão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {state.history.map((att) => (
                    <tr key={att.attemptNumber}>
                      <td className="py-3 px-6 font-mono tabular-nums text-slate-900">
                        #{att.attemptNumber}
                      </td>
                      <td className="py-3 px-6 font-mono tabular-nums text-xs text-slate-600">
                        {formatDateTimeBr(att.finishedAt)}
                      </td>
                      <td className="py-3 px-6 text-right font-mono tabular-nums">
                        {att.surveySubmitted && typeof att.score === 'number' ? (
                          <span
                            className={`font-semibold ${
                              att.passed ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {att.score.toFixed(1).replace('.', ',')}% ({att.correctCount}/
                            {att.totalQuestions})
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-6 text-right">
                        {att.surveySubmitted && typeof att.passed === 'boolean' ? (
                          <span
                            className={`text-xs font-semibold inline-flex items-center gap-1 ${
                              att.passed ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {att.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {att.passed ? 'Aprovado' : 'Reprovado'}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700">
                            Pesquisa pendente
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-6 text-right">
                        {att.surveySubmitted && att.id ? (
                          <button
                            type="button"
                            disabled={reviewLoading}
                            onClick={() => handleOpenReview(att.id!)}
                            className="h-8 px-3 text-xs font-semibold text-[#0369A1] bg-sky-50 border border-sky-200 rounded-md hover:bg-sky-100 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                            Revisar questões
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
