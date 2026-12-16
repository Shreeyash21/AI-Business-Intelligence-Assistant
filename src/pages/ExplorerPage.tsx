import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Play, Search, Terminal } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { Dataset, DatasetColumn } from '../types/bi.ts';

export function ExplorerPage() {
  const { activeDatasetId } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<'grid' | 'sql'>('grid');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);
  const pageSize = 50;

  const [sqlText, setSqlText] = useState('');
  const [sqlResult, setSqlResult] = useState<{
    sql: string;
    columns: string[];
    rows: Record<string, unknown>[];
    executionTimeMs: number;
  } | null>(null);
  const [sqlRunning, setSqlRunning] = useState(false);

  const { data: datasetsData } = useQuery({
    queryKey: ['datasets'],
    queryFn: () => apiRequest<{ datasets: Dataset[] }>('/api/datasets'),
  });
  const targetDatasetId = activeDatasetId ?? datasetsData?.datasets[0]?.id;

  const { data: previewData, isLoading } = useQuery({
    queryKey: ['dataset-preview', targetDatasetId, page, search, sortBy, sortDir],
    queryFn: () => {
      const qs = new URLSearchParams({
        limit: String(pageSize),
        offset: String(page * pageSize),
        search,
        sortBy,
        sortDir,
      });
      return apiRequest<{
        dataset: Dataset;
        columns: DatasetColumn[];
        totalFiltered: number;
        rows: Record<string, unknown>[];
      }>(`/api/datasets/${targetDatasetId}/preview?${qs.toString()}`);
    },
    enabled: Boolean(targetDatasetId),
  });

  useEffect(() => {
    if (previewData?.dataset && !sqlText) {
      setSqlText(`SELECT * FROM "${previewData.dataset.table_name}" LIMIT 25`);
    }
  }, [previewData?.dataset, sqlText]);

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
    setPage(0);
  };

  const runSql = async () => {
    if (!targetDatasetId || !sqlText.trim()) return;
    setSqlRunning(true);
    try {
      const res = await apiRequest<{
        sql: string;
        columns: string[];
        rows: Record<string, unknown>[];
        executionTimeMs: number;
      }>('/api/analytics/query', {
        method: 'POST',
        body: JSON.stringify({ datasetId: targetDatasetId, sql: sqlText }),
      });
      setSqlResult(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'SQL execution failed.', 'error');
    } finally {
      setSqlRunning(false);
    }
  };

  const totalPages = previewData ? Math.max(1, Math.ceil(previewData.totalFiltered / pageSize)) : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Data Explorer & Read-Only SQL</h2>
          <p className="text-xs text-slate-400">
            {previewData?.dataset
              ? `${previewData.dataset.name} · Table "${previewData.dataset.table_name}"`
              : 'Inspect rows, sort columns, or run validated SELECT queries.'}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => setTab('grid')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'grid' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Spreadsheet Grid
          </button>
          <button
            type="button"
            onClick={() => setTab('sql')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'sql' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            SQL Workbench
          </button>
        </div>
      </div>

      {tab === 'grid' ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Search across all columns..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-400 tabular-nums">
              <span>{previewData?.totalFiltered.toLocaleString() ?? 0} matching rows</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  Prev
                </button>
                <span>
                  Page {page + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          {isLoading ? (
            <div className="h-72 rounded-lg bg-slate-900/60" />
          ) : (
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#0F172A] border-b border-slate-800 text-slate-400">
                  <tr>
                    {(previewData?.columns ?? []).map((col) => (
                      <th key={col.column_name} className="px-3 py-2.5 font-medium whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleSort(col.column_name)}
                          className="inline-flex items-center gap-1 hover:text-slate-100"
                        >
                          <span>{col.column_name}</span>
                          <ArrowUpDown className="h-3 w-3 text-slate-500" />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(previewData?.rows ?? []).map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-900/50">
                      {(previewData?.columns ?? []).map((col) => {
                        const val = row[col.column_name];
                        const isNum = typeof val === 'number';
                        return (
                          <td
                            key={col.column_name}
                            className={`px-3 py-2 whitespace-nowrap text-slate-200 ${
                              isNum ? 'font-mono tabular-nums text-right' : ''
                            }`}
                          >
                            {val === null || val === undefined
                              ? '—'
                              : isNum
                              ? val.toLocaleString(undefined, { maximumFractionDigits: 2 })
                              : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Terminal className="h-4 w-4 text-indigo-400" />
                <span>Read-Only SELECT SQL Workbench (DDL/DML blocked automatically)</span>
              </div>
              <button
                type="button"
                onClick={runSql}
                disabled={sqlRunning}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{sqlRunning ? 'Executing...' : 'Execute Query'}</span>
              </button>
            </div>
            <textarea
              value={sqlText}
              onChange={(e) => setSqlText(e.target.value)}
              rows={5}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-indigo-200 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {sqlResult && (
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
              <div className="mb-3 text-xs text-slate-400 tabular-nums">
                Returned {sqlResult.rows.length} rows in {sqlResult.executionTimeMs}ms
              </div>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      {sqlResult.columns.map((c) => (
                        <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {sqlResult.rows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-900/50">
                        {sqlResult.columns.map((c) => (
                          <td
                            key={c}
                            className={`px-3 py-2 whitespace-nowrap text-slate-200 ${
                              typeof r[c] === 'number' ? 'font-mono tabular-nums text-right' : ''
                            }`}
                          >
                            {r[c] === null || r[c] === undefined ? '—' : String(r[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
