import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { AnomalyResponse } from '../types/bi.ts';

export function AnomaliesPage() {
  const { activeDatasetId } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: ['ml-anomalies', activeDatasetId],
    queryFn: () =>
      apiRequest<AnomalyResponse>('/api/ml/anomaly-detection', {
        method: 'POST',
        body: JSON.stringify({ datasetId: activeDatasetId }),
      }),
  });

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-lg font-semibold text-slate-100">Statistical Anomaly Detection</h2>
        <p className="text-xs text-slate-400">
          Identifies unusual sales spikes, negative-margin discounts, and monthly deviations using
          Modified Z-Score (MAD) and margin outlier rules.
        </p>
      </div>

      {isLoading ? (
        <div className="h-64 rounded-xl border border-slate-800 bg-[#0F172A]" />
      ) : error || !data ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-sm text-amber-300">
          {error instanceof Error ? error.message : 'Anomaly detection unavailable.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <div className="text-xs text-slate-400">Detection Method</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-100">{data.method}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <div className="text-xs text-slate-400">Baseline Median Order</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-100 tabular-nums">
                ₹{data.baselineMedianSales.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <div className="text-xs text-slate-400">Flagged Signals</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold text-amber-400 tabular-nums">
                {data.anomalyCount}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            {data.anomalies.length === 0 ? (
              <p className="text-sm text-slate-400">
                No significant statistical anomalies detected beyond baseline thresholds.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {data.anomalies.map((anom) => (
                  <div key={anom.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 ${
                            anom.severity === 'high' ? 'text-rose-400' : 'text-amber-400'
                          }`}
                        />
                        <span className="text-sm font-semibold text-slate-100">{anom.label}</span>
                      </div>
                      <div className="text-xs font-mono text-slate-400 tabular-nums">
                        {anom.date} · Score {anom.anomalyScore} · Z={anom.zScore} ·{' '}
                        <span
                          className={
                            anom.severity === 'high' ? 'text-rose-400 font-semibold' : 'text-amber-400'
                          }
                        >
                          {anom.severity.toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{anom.explanation}</p>
                    <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                      Observed: ₹{anom.actualValue.toLocaleString('en-IN')} · Expected baseline band:{' '}
                      {anom.expectedRange}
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
