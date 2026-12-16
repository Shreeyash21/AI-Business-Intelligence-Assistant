import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MessageSquare, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { DashboardData } from '../types/bi.ts';

function formatCurrency(val: number): string {
  return `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function DashboardPage() {
  const { activeDatasetId } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', activeDatasetId],
    queryFn: () =>
      apiRequest<DashboardData>(
        activeDatasetId
          ? `/api/analytics/dashboard?datasetId=${activeDatasetId}`
          : '/api/analytics/dashboard'
      ),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <div className="h-3 w-24 rounded bg-slate-800" />
              <div className="mt-4 h-6 w-32 rounded bg-slate-800" />
            </div>
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-800 bg-[#0F172A]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-100">No dataset selected</h2>
        <p className="mt-2 text-sm text-slate-400">
          {error instanceof Error
            ? error.message
            : 'Upload a CSV or Excel file to see your business metrics.'}
        </p>
        <Link
          to="/app/upload"
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Upload className="h-4 w-4" />
          <span>Upload Dataset</span>
        </Link>
      </div>
    );
  }

  const { kpis, dataset } = data;
  const growthPositive = kpis.revenueGrowthPct >= 0;

  return (
    <div className="space-y-6">
      {/* Simple Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">{dataset.name}</h2>
          <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
            {dataset.rowCount.toLocaleString('en-IN')} rows · {dataset.columnCount} columns · Quality {dataset.qualityScore}%
          </p>
        </div>
        <Link
          to="/app/chat"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Ask AI</span>
        </Link>
      </div>

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <div className="text-xs text-slate-400">Total Revenue</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-50 tabular-nums">
            {formatCurrency(kpis.totalRevenue)}
          </div>
          <div className={`mt-1 text-xs tabular-nums ${growthPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
            {growthPositive ? '+' : ''}{kpis.revenueGrowthPct}% growth
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <div className="text-xs text-slate-400">Total Profit</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-50 tabular-nums">
            {formatCurrency(kpis.totalProfit)}
          </div>
          <div className="mt-1 text-xs text-emerald-400 tabular-nums">
            {kpis.profitMarginPct}% margin
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <div className="text-xs text-slate-400">Total Orders</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-50 tabular-nums">
            {kpis.totalOrders.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.totalQuantity.toLocaleString('en-IN')} units
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <div className="text-xs text-slate-400">Average Order Value</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold text-slate-50 tabular-nums">
            {formatCurrency(kpis.averageOrderValue)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Per order</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <h3 className="mb-4 text-sm font-semibold text-slate-100">Monthly Revenue & Profit</h3>
          {data.monthlyPerformance.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.monthlyPerformance} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="month" stroke="#94A3B8" tick={{ fill: '#94A3B8', fontSize: 11 }} />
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
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="#6366F1"
                    fill="#6366F1"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="profit"
                    name="Profit"
                    stroke="#10B981"
                    fill="#10B981"
                    fillOpacity={0.12}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500">
              No date column available for monthly chart.
            </div>
          )}
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <h3 className="mb-4 text-sm font-semibold text-slate-100">Sales by Region</h3>
          {data.regionalPerformance.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.regionalPerformance}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis type="number" stroke="#94A3B8" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="region"
                    stroke="#94A3B8"
                    tick={{ fill: '#CBD5E1', fontSize: 11 }}
                    width={60}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="revenue" name="Revenue" fill="#6366F1" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500">
              No region column found.
            </div>
          )}
        </div>
      </div>

      {/* Top Products */}
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Top Products</h3>
          <Link to="/app/explorer" className="text-xs text-indigo-400 hover:text-indigo-300">
            View all rows
          </Link>
        </div>
        {data.topProducts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Product</th>
                  <th className="py-2 px-3 font-medium">Category</th>
                  <th className="py-2 px-3 font-medium text-right">Revenue</th>
                  <th className="py-2 px-3 font-medium text-right">Profit</th>
                  <th className="py-2 pl-3 font-medium text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.topProducts.slice(0, 5).map((p) => (
                  <tr key={p.name} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3 text-slate-200 font-medium max-w-[240px] truncate">
                      {p.name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">{p.category}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {formatCurrency(p.revenue)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {formatCurrency(p.profit)}
                    </td>
                    <td
                      className={`py-2.5 pl-3 text-right font-mono tabular-nums ${
                        p.marginPct >= 15 ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {p.marginPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">No product column detected.</p>
        )}
      </div>

      {/* Recent Datasets & Chats */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Recent Datasets</h3>
            <Link to="/app/datasets" className="text-xs text-indigo-400 hover:text-indigo-300">
              Manage
            </Link>
          </div>
          <div className="divide-y divide-slate-800/60">
            {data.recentUploads.slice(0, 4).map((u) => (
              <div key={u.id} className="py-2 flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-200 truncate">{u.name}</span>
                <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                  {u.row_count} rows
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Recent Chats</h3>
            <Link to="/app/history" className="text-xs text-indigo-400 hover:text-indigo-300">
              View all
            </Link>
          </div>
          {data.recentConversations.length === 0 ? (
            <p className="py-2 text-xs text-slate-500">
              No chats yet.{' '}
              <Link to="/app/chat" className="text-indigo-400 hover:text-indigo-300">
                Ask a question
              </Link>
            </p>
          ) : (
            <div className="divide-y divide-slate-800/60">
              {data.recentConversations.slice(0, 4).map((c) => (
                <Link
                  key={c.id}
                  to={`/app/chat?conversationId=${c.id}`}
                  className="block py-2 text-xs font-medium text-slate-200 hover:text-indigo-300 truncate"
                >
                  {c.title}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
