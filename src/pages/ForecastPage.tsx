import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { ForecastResponse } from '../types/bi.ts';

export function ForecastPage() {
  const { activeDatasetId, user } = useAuth();
  const [horizon, setHorizon] = useState<number>(user?.defaultForecastHorizon || 6);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ml-forecast', activeDatasetId, horizon],
    queryFn: () =>
      apiRequest<ForecastResponse>('/api/ml/forecast', {
        method: 'POST',
        body: JSON.stringify({ datasetId: activeDatasetId, horizonMonths: horizon }),
      }),
  });

  const horizons = [3, 6, 9, 12];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Time-Series Revenue Forecasting</h2>
          <p className="text-xs text-slate-400">
            Holdout-validated seasonal trend projection with 95% confidence bounds.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
          {horizons.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHorizon(h)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                horizon === h ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {h} Months
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="h-96 rounded-xl border border-slate-800 bg-[#0F172A]" />
      ) : error || !data ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-sm text-amber-300">
          {error instanceof Error ? error.message : 'Unable to generate forecast for this dataset.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Model Architecture</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-100">{data.modelName}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Holdout MAPE</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold text-emerald-400 tabular-nums">
                {data.validation.mapePct}%
              </div>
              <div className="text-[11px] text-slate-500">
                Over last {data.validation.holdoutPeriods} held-out months
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Holdout RMSE</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-100 tabular-nums">
                ₹{data.validation.rmse.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Projected {horizon}-Mo Total</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold text-indigo-300 tabular-nums">
                ₹
                {Math.round(
                  data.series
                    .filter((s) => s.isForecast)
                    .reduce((acc, s) => acc + s.predicted, 0)
                ).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-1">
              Actual vs. Forecasted Revenue ({data.datasetName})
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Shaded range indicates upper and lower 95% statistical uncertainty bounds.
            </p>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.series} margin={{ top: 10, right: 16, left: 4, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="period" stroke="#94A3B8" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis stroke="#94A3B8" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="upperBound"
                    name="Upper 95% Bound"
                    stroke="none"
                    fill="#6366F1"
                    fillOpacity={0.12}
                  />
                  <Line
                    type="monotone"
                    dataKey="actual"
                    name="Actual Revenue"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="predicted"
                    name="Predicted Trend"
                    stroke="#6366F1"
                    strokeDasharray="5 4"
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <h3 className="text-sm font-semibold text-slate-100 mb-3">
                Forecast Horizon Schedule
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Period</th>
                      <th className="py-2 px-3 font-medium text-right">Point Forecast</th>
                      <th className="py-2 px-3 font-medium text-right">Lower 95%</th>
                      <th className="py-2 pl-3 font-medium text-right">Upper 95%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {data.series
                      .filter((s) => s.isForecast)
                      .map((pt) => (
                        <tr key={pt.period}>
                          <td className="py-2 pr-3 font-mono text-indigo-300">{pt.period}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-100">
                            ₹{pt.predicted.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">
                            ₹{pt.lowerBound.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-400">
                            ₹{pt.upperBound.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-300 mb-3">
                <AlertCircle className="h-4 w-4" />
                <span>Model Validation & Uncertainty Notes</span>
              </div>
              <ul className="space-y-2.5 text-xs leading-relaxed text-slate-300">
                {data.limitations.map((lim, i) => (
                  <li key={i}>• {lim}</li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
