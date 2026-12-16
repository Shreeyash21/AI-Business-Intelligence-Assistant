import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ChartKind } from '../types/bi.ts';

const PALETTE = ['#6366F1', '#10B981', '#0EA5E9', '#F59E0B', '#EC4899', '#8B5CF6'];

function formatNumeric(val: unknown): string {
  if (typeof val !== 'number') return String(val ?? '');
  if (Math.abs(val) >= 1000) {
    return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

interface DynamicChartProps {
  rows: Record<string, unknown>[];
  recommendedType: ChartKind;
  xKey: string;
  yKeys: string[];
  title?: string;
}

export function DynamicChart({
  rows,
  recommendedType,
  xKey,
  yKeys,
  title,
}: DynamicChartProps) {
  const [chartType, setChartType] = useState<ChartKind>(recommendedType);

  if (!rows || rows.length === 0) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-6 text-center text-sm text-slate-400">
        No records returned to visualize.
      </div>
    );
  }

  const allKeys = Object.keys(rows[0]);
  const resolvedX = allKeys.includes(xKey) ? xKey : allKeys[0];
  const numericKeys = allKeys.filter(
    (k) => k !== resolvedX && typeof rows[0][k] === 'number'
  );
  const resolvedYs =
    yKeys.filter((k) => allKeys.includes(k)).length > 0
      ? yKeys.filter((k) => allKeys.includes(k))
      : numericKeys.length > 0
      ? numericKeys.slice(0, 2)
      : [allKeys[1] ?? allKeys[0]];

  const chartOptions: Array<{ id: ChartKind; label: string }> = [
    { id: 'bar', label: 'Bar' },
    { id: 'line', label: 'Line' },
    { id: 'area', label: 'Area' },
    { id: 'pie', label: 'Pie' },
    { id: 'scatter', label: 'Scatter' },
    { id: 'table', label: 'Table' },
  ];

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          {title && <h4 className="text-sm font-semibold text-slate-100">{title}</h4>}
          <p className="text-xs text-slate-400 tabular-nums">
            {rows.length} row{rows.length === 1 ? '' : 's'} · Recommended: {recommendedType}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
          {chartOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setChartType(opt.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartType === opt.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {chartType === 'table' ? (
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                {allKeys.map((col) => (
                  <th key={col} className="px-3 py-2 font-medium whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rows.slice(0, 50).map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-900/60">
                  {allKeys.map((col) => (
                    <td
                      key={col}
                      className={`px-3 py-2 text-slate-200 whitespace-nowrap ${
                        typeof row[col] === 'number' ? 'font-mono tabular-nums text-right' : ''
                      }`}
                    >
                      {formatNumeric(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === 'bar' ? (
              <BarChart data={rows.slice(0, 20)} margin={{ top: 8, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  dataKey={resolvedX}
                  stroke="#94A3B8"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  tickFormatter={(v) => String(v).slice(0, 16)}
                />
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
                {resolvedYs.map((y, idx) => (
                  <Bar
                    key={y}
                    dataKey={y}
                    fill={PALETTE[idx % PALETTE.length]}
                    radius={[4, 4, 0, 0]}
                  />
                ))}
              </BarChart>
            ) : chartType === 'line' ? (
              <LineChart data={rows.slice(0, 48)} margin={{ top: 8, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey={resolvedX} stroke="#94A3B8" tick={{ fill: '#94A3B8', fontSize: 11 }} />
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
                {resolvedYs.map((y, idx) => (
                  <Line
                    key={y}
                    type="monotone"
                    dataKey={y}
                    stroke={PALETTE[idx % PALETTE.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            ) : chartType === 'area' ? (
              <AreaChart data={rows.slice(0, 48)} margin={{ top: 8, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey={resolvedX} stroke="#94A3B8" tick={{ fill: '#94A3B8', fontSize: 11 }} />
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
                {resolvedYs.map((y, idx) => (
                  <Area
                    key={y}
                    type="monotone"
                    dataKey={y}
                    stroke={PALETTE[idx % PALETTE.length]}
                    fill={PALETTE[idx % PALETTE.length]}
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                ))}
              </AreaChart>
            ) : chartType === 'pie' ? (
              <PieChart>
                <Pie
                  data={rows.slice(0, 10)}
                  dataKey={resolvedYs[0]}
                  nameKey={resolvedX}
                  cx="50%"
                  cy="50%"
                  outerRadius={96}
                  innerRadius={48}
                  paddingAngle={2}
                >
                  {rows.slice(0, 10).map((_, idx) => (
                    <Cell key={idx} fill={PALETTE[idx % PALETTE.length]} />
                  ))}
                </Pie>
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
              </PieChart>
            ) : (
              <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis
                  type={typeof rows[0][resolvedX] === 'number' ? 'number' : 'category'}
                  dataKey={resolvedX}
                  name={resolvedX}
                  stroke="#94A3B8"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey={resolvedYs[0]}
                  name={resolvedYs[0]}
                  stroke="#94A3B8"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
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
                <Scatter name={resolvedYs[0]} data={rows.slice(0, 100)} fill="#6366F1" />
              </ScatterChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
