import React, { useCallback, useEffect, useState } from 'react';
import { Lock, MessageSquareText } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateBr } from '../lib/cpf';
import { SURVEY_CRITERIA, type AdminSurveyResponse } from '../lib/types';

interface AdminSurveyTabProps {
  token: string;
  onUnauthorized: () => void;
}

export function AdminSurveyTab({ token, onUnauthorized }: AdminSurveyTabProps) {
  const [data, setData] = useState<AdminSurveyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSurvey = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/survey', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json: AdminSurveyResponse = await res.json();
      setData(json);
    } catch {
      setError('Não foi possível carregar os resultados da pesquisa.');
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    loadSurvey();
  }, [loadSurvey]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="h-48 w-full bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
        {error || 'Dados indisponíveis.'}
      </div>
    );
  }

  const remaining = Math.max(0, data.threshold - data.totalResponses);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">
          Pesquisa de Satisfação Anônima
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Respostas coletadas sem vínculo com nome, CPF ou tentativa. Médias e comentários só são
          liberados a partir de {data.threshold} respostas.
        </p>
      </div>

      {!data.unlocked || !data.averages ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-bold text-slate-900">
            Resultados protegidos por anonimato
          </h3>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Para evitar a identificação indireta dos respondentes, o servidor libera médias e
            comentários somente ao atingir <strong>{data.threshold} respostas</strong>.
          </p>

          <div className="mt-6 max-w-sm mx-auto">
            <div className="flex items-center justify-between text-xs text-slate-600 mb-2">
              <span>Progresso coletado</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {data.totalResponses} / {data.threshold} respostas
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0369A1] transition-all"
                style={{ width: `${Math.min(100, (data.totalResponses / data.threshold) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {remaining === 1
                ? 'Falta 1 resposta para liberar o relatório.'
                : `Faltam ${remaining} respostas para liberar o relatório.`}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Total de respostas</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {data.totalResponses}
              </p>
              <p className="mt-1 text-xs text-slate-500">Limiar mínimo atingido</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Média geral (1 a 5)</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {data.overallAverage?.toFixed(2).replace('.', ',')}
              </p>
              <p className="mt-1 text-xs text-slate-500">Média simples dos 7 critérios</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Sugestões enviadas</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {data.comments?.length ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500">Exibidas em ordem aleatória</p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-base font-semibold text-slate-900 mb-4">
              Médias por critério (escala de 1 a 5)
            </h3>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={SURVEY_CRITERIA.map((c) => ({
                    name: c.label,
                    media: data.averages![c.key],
                  }))}
                  margin={{ top: 8, right: 24, left: 24, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} stroke="#64748B" fontSize={12} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={220}
                    stroke="#334155"
                    fontSize={12}
                    tick={{ fill: '#334155' }}
                  />
                  <Tooltip
                    formatter={(value: unknown) => [Number(value).toFixed(2).replace('.', ','), 'Média']}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      fontSize: '13px',
                    }}
                  />
                  <Bar dataKey="media" fill="#0369A1" radius={[0, 4, 4, 0]} barSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-6 border-t border-slate-200 pt-4 divide-y divide-slate-100">
              {SURVEY_CRITERIA.map((item) => (
                <div key={item.key} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                  <span className="text-slate-700">{item.label}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {data.averages![item.key].toFixed(2).replace('.', ',')} / 5,00
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <MessageSquareText className="w-5 h-5 text-[#0369A1]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-slate-900">
                Comentários e sugestões anônimos
              </h3>
            </div>

            {!data.comments || data.comments.length === 0 ? (
              <p className="text-sm text-slate-500">
                Nenhum comentário opcional foi registrado até o momento.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.comments.map((c) => (
                  <div key={c.id} className="py-4 first:pt-0 last:pb-0">
                    <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {c.text}
                    </p>
                    <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                      Registrado em {formatDateBr(c.date)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
