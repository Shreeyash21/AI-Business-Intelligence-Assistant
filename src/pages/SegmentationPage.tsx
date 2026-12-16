import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { SegmentationResponse } from '../types/bi.ts';

export function SegmentationPage() {
  const { activeDatasetId } = useAuth();
  const [k, setK] = useState(4);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ml-segmentation', activeDatasetId, k],
    queryFn: () =>
      apiRequest<SegmentationResponse>('/api/ml/customer-segmentation', {
        method: 'POST',
        body: JSON.stringify({ datasetId: activeDatasetId, k }),
      }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">K-Means Customer Segmentation</h2>
          <p className="text-xs text-slate-400">
            Clusters accounts on standardized Recency, Frequency, and Monetary (RFM) behavior.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
          {[3, 4, 5, 6].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setK(val)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                k === val ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {val} Clusters
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="h-80 rounded-xl border border-slate-800 bg-[#0F172A]" />
      ) : error || !data ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-8 text-sm text-amber-300">
          {error instanceof Error ? error.message : 'Segmentation unavailable for this dataset.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {data.segments.map((seg) => (
              <div key={seg.segmentId} className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">{seg.label}</span>
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                </div>
                <div className="mt-2 text-xl font-mono font-semibold text-slate-50 tabular-nums">
                  ₹{seg.totalRevenue.toLocaleString('en-IN')}
                </div>
                <div className="mt-1 text-xs text-slate-400 tabular-nums">
                  {seg.customerCount} accounts · Avg {seg.avgOrders} orders · {seg.avgRecencyDays}d recency
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-1">
              Customer Cluster Distribution (Order Frequency vs. Total Revenue)
            </h3>
            <p className="text-xs text-slate-400 mb-4">{data.algorithm}</p>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 16, left: 4, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis
                    type="number"
                    dataKey="orders"
                    name="Order Frequency"
                    stroke="#94A3B8"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                  />
                  <YAxis
                    type="number"
                    dataKey="totalRevenue"
                    name="Total Revenue (₹)"
                    stroke="#94A3B8"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [
                      typeof value === 'number' ? value.toLocaleString() : String(value ?? ''),
                      String(name ?? ''),
                    ]}
                  />
                  <Scatter name="Customers" data={data.customers}>
                    {data.customers.map((c, idx) => (
                      <Cell key={idx} fill={c.color} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-3">
              Account-Level Cluster Assignments
            </h3>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Customer</th>
                    <th className="py-2 px-3 font-medium">Cluster</th>
                    <th className="py-2 px-3 font-medium text-right">Orders</th>
                    <th className="py-2 px-3 font-medium text-right">Recency (Days)</th>
                    <th className="py-2 px-3 font-medium text-right">Total Revenue</th>
                    <th className="py-2 pl-3 font-medium text-right">Total Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.customers.map((c) => (
                    <tr key={c.customer} className="hover:bg-slate-900/50">
                      <td className="py-2 pr-3 font-medium text-slate-200">{c.customer}</td>
                      <td className="py-2 px-3 text-slate-300" style={{ color: c.color }}>
                        {c.segment}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                        {c.orders}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">
                        {c.recencyDays}d
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-100">
                        ₹{c.totalRevenue.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono tabular-nums text-emerald-400">
                        ₹{c.totalProfit.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
