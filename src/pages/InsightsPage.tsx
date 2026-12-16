import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { BusinessInsightItem } from '../types/bi.ts';

interface InsightsResponse {
  dataset: { id: number; name: string };
  provider: 'gemini' | 'statistical';
  insights: BusinessInsightItem[];
  generatedAt: string;
}

export function InsightsPage() {
  const { activeDatasetId } = useAuth();

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['insights', activeDatasetId],
    queryFn: () =>
      apiRequest<InsightsResponse>(
        activeDatasetId
          ? `/api/analytics/insights?datasetId=${activeDatasetId}`
          : '/api/analytics/insights'
      ),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Automated Business Insights</h2>
          <p className="text-xs text-slate-400">
            Every insight separates verified dataset measurements from AI-generated interpretation and
            action plans.
          </p>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>Regenerate Insights</span>
        </button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-44 rounded-xl border border-slate-800 bg-[#0F172A]" />
          ))}
        </div>
      ) : data ? (
        <>
          <div className="text-xs text-slate-400">
            Dataset: {data.dataset.name} · Engine:{' '}
            {data.provider === 'gemini' ? 'Gemini Analytical Strategist' : 'Statistical Rules Engine'}{' '}
            · Generated {new Date(data.generatedAt).toLocaleString()}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {data.insights.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                  <span
                    className={`text-[11px] font-medium ${
                      item.severity === 'positive'
                        ? 'text-emerald-400'
                        : item.severity === 'warning'
                        ? 'text-amber-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {item.category}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-emerald-400">Measured Fact</div>
                  <p className="mt-0.5 text-xs text-slate-200 leading-relaxed">{item.measuredFact}</p>
                </div>

                <div>
                  <div className="text-[11px] font-medium text-slate-400">Interpretation</div>
                  <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">{item.interpretation}</p>
                </div>

                <div className="border-t border-slate-800/80 pt-2.5">
                  <div className="text-[11px] font-medium text-indigo-400">Recommended Action</div>
                  <p className="mt-0.5 text-xs text-slate-200 leading-relaxed">
                    {item.recommendation}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
