import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import type { AdminQuestionItem, BankDiagnostics } from '../lib/types';

interface AdminQuestionBankTabProps {
  token: string;
  onUnauthorized: () => void;
  onBankUpdated: () => void;
}

export function AdminQuestionBankTab({
  token,
  onUnauthorized,
  onBankUpdated,
}: AdminQuestionBankTabProps) {
  const [diagnostics, setDiagnostics] = useState<BankDiagnostics | null>(null);
  const [questions, setQuestions] = useState<AdminQuestionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [importMode, setImportMode] = useState<'upsert' | 'replace'>('upsert');
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string; details?: string[] } | null>(null);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBank = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/questions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      setDiagnostics(data.diagnostics);
      setQuestions(data.questions || []);
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível carregar o banco de questões.' });
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    loadBank();
  }, [loadBank]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setImporting(true);

    try {
      const csvContent = await file.text();
      const res = await fetch('/api/admin/questions/import-csv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ csvContent, mode: importMode }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.error || 'Falha ao importar arquivo CSV.',
          details: Array.isArray(data.errors) ? data.errors : undefined,
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: `${data.importedCount} questão(ões) processada(s). Total atual no banco: ${data.totalQuestions}.`,
      });
      await loadBank();
      onBankUpdated();
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao ler ou enviar o arquivo CSV.' });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleExportCsv() {
    try {
      const res = await fetch('/api/admin/questions/export-csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'banco-questoes-nr13.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao exportar o banco de questões.' });
    }
  }

  async function handleRestoreOriginal() {
    setShowRestoreConfirm(false);
    setFeedback(null);
    setImporting(true);
    try {
      const res = await fetch('/api/admin/questions/reset-seed', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Não foi possível restaurar o banco original.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Banco original anexado restaurado (${data.totalQuestions} questões).`,
      });
      await loadBank();
      onBankUpdated();
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao restaurar o banco original.' });
    } finally {
      setImporting(false);
    }
  }

  const filtered = questions.filter((q) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      q.id.toLowerCase().includes(term) ||
      q.text.toLowerCase().includes(term) ||
      q.options.A.toLowerCase().includes(term) ||
      q.options.B.toLowerCase().includes(term) ||
      q.options.C.toLowerCase().includes(term) ||
      q.options.D.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Banco de Questões NR-13</h2>
          <p className="text-sm text-slate-600 mt-1">
            O gabarito fica protegido no servidor e nunca é enviado ao navegador dos avaliados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-10 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => setShowRestoreConfirm(true)}
            disabled={importing}
            className="h-10 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Restaurar anexo
          </button>
        </div>
      </div>

      {/* Diagnóstico de integridade */}
      {diagnostics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Total no banco</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {diagnostics.totalQuestions}
            </p>
            <p className="mt-1 text-xs text-slate-500">Mínimo para prova: 20</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Gabaritos ausentes</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {diagnostics.missingAnswerKeys.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {diagnostics.missingAnswerKeys.length === 0 ? 'Todos preenchidos' : 'Ação necessária'}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Duplicidades exatas</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {diagnostics.duplicateIds.length + diagnostics.duplicateTexts.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {diagnostics.nearDuplicates.length} par(es) semelhante(s)
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Distribuição do gabarito</p>
            <p className="mt-2 text-sm font-mono tabular-nums text-slate-900 font-semibold">
              A:{diagnostics.correctDistribution.A} · B:{diagnostics.correctDistribution.B} · C:{diagnostics.correctDistribution.C} · D:{diagnostics.correctDistribution.D}
            </p>
            <p className="mt-1 text-xs text-slate-500">Alternativas embaralhadas na prova</p>
          </div>
        </div>
      )}

      {diagnostics &&
        (diagnostics.belowMinimum ||
          diagnostics.missingAnswerKeys.length > 0 ||
          diagnostics.duplicateIds.length > 0 ||
          diagnostics.duplicateTexts.length > 0 ||
          diagnostics.nearDuplicates.length > 0 ||
          diagnostics.quoteArtifacts.length > 0) && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm text-amber-900 space-y-1">
              <p className="font-semibold">Alertas de integridade do banco</p>
              {diagnostics.belowMinimum && (
                <p>O banco possui menos de 20 questões. Importe mais questões para liberar o sorteio da prova.</p>
              )}
              {diagnostics.missingAnswerKeys.length > 0 && (
                <p>Questões sem gabarito válido: IDs {diagnostics.missingAnswerKeys.join(', ')}.</p>
              )}
              {diagnostics.nearDuplicates.length > 0 && (
                <p>
                  Questões com enunciado semelhante:{' '}
                  {diagnostics.nearDuplicates.map((p) => `ID ${p.idA} e ID ${p.idB} (${Math.round(p.similarity * 100)}%)`).join(', ')}.
                </p>
              )}
              {diagnostics.quoteArtifacts.length > 0 && (
                <p>
                  Aspas duplicadas (<code className="font-mono text-xs">""</code>) do arquivo anexado foram normalizadas na exibição nos IDs:{' '}
                  {diagnostics.quoteArtifacts.join(', ')}.
                </p>
              )}
            </div>
          </div>
        )}

      {/* Importação CSV */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Importar ou atualizar por CSV</h3>
            <p className="text-sm text-slate-600 mt-1">
              Colunas esperadas:{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                id;enunciado;A;B;C;D;gabarito
              </code>{' '}
              (separadas por ponto e vírgula ou vírgula). Duplicidades e falta de gabarito são bloqueadas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center p-1 bg-slate-100 rounded-lg" role="group" aria-label="Modo de importação">
              <button
                type="button"
                onClick={() => setImportMode('upsert')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  importMode === 'upsert'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Atualizar / Adicionar
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  importMode === 'replace'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Substituir banco
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="hidden"
              id="csv-questions-upload"
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="h-10 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {importing ? (
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="w-4 h-4" aria-hidden="true" />
              )}
              Selecionar CSV
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mt-4 p-3.5 rounded-lg border text-sm ${
              feedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <p className="font-medium">{feedback.text}</p>
            {feedback.details && feedback.details.length > 0 && (
              <ul className="mt-2 list-disc list-inside text-xs space-y-1">
                {feedback.details.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Lista de questões */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ID, enunciado ou alternativa..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0369A1]/30 focus:border-[#0369A1]"
            />
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            Exibindo {filtered.length} de {questions.length}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhuma questão encontrada para o filtro atual.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-20">ID</th>
                  <th className="py-3 px-4">Enunciado e alternativas</th>
                  <th className="py-3 px-4 w-24 text-right">Gabarito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500">
                      #{q.id}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900 leading-snug">{q.text}</p>
                      <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-600">
                        {(['A', 'B', 'C', 'D'] as const).map((k) => (
                          <p
                            key={k}
                            className={
                              q.correct === k ? 'text-emerald-800 font-medium' : 'text-slate-600'
                            }
                          >
                            <span className="font-mono font-semibold">{k})</span> {q.options[k]}
                          </p>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-emerald-700">
                      {q.correct}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showRestoreConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-bank-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 id="restore-bank-title" className="text-lg font-bold text-slate-900">
              Restaurar banco original?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Esta ação substituirá as questões atuais pelas 100 questões do arquivo original anexado.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRestoreConfirm(false)}
                className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleRestoreOriginal}
                className="h-10 px-4 text-sm font-semibold text-white bg-[#0369A1] rounded-lg hover:bg-[#075985] cursor-pointer"
              >
                Restaurar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
