import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { Dataset } from '../types/bi.ts';

interface PreviewColumn {
  columnName: string;
  originalName: string;
  dataType: string;
  semanticRole: string;
  nullCount: number;
  uniqueCount: number;
  sampleValues: string[];
}

interface PreviewResponse {
  filename: string;
  fileSizeBytes: number;
  report: {
    rowCount: number;
    columnCount: number;
    missingCells: number;
    duplicateRows: number;
    qualityScore: number;
    columns: PreviewColumn[];
    previewRows: Record<string, unknown>[];
  };
}

export function UploadPage() {
  const { setActiveDatasetId } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [file, setFile] = useState<File | null>(null);
  const [datasetName, setDatasetName] = useState('');
  const [trimWhitespace, setTrimWhitespace] = useState(true);
  const [removeDuplicates, setRemoveDuplicates] = useState(true);
  const [fillNumericNullsWithZero, setFillNumericNullsWithZero] = useState(false);

  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);

  const runPreview = async (
    selectedFile: File,
    opts?: { trim?: boolean; dedupe?: boolean; zeroFill?: boolean }
  ) => {
    setLoadingPreview(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('trimWhitespace', String(opts?.trim ?? trimWhitespace));
      formData.append('removeDuplicates', String(opts?.dedupe ?? removeDuplicates));
      formData.append('fillNumericNullsWithZero', String(opts?.zeroFill ?? fillNumericNullsWithZero));

      const res = await apiRequest<PreviewResponse>('/api/datasets/preview', {
        method: 'POST',
        body: formData,
      });
      setPreview(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Preview failed.', 'error');
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (selected.size > 25 * 1024 * 1024) {
      notify('File exceeds the 25 MB upload limit.', 'error');
      return;
    }
    setFile(selected);
    setDatasetName(selected.name.replace(/\.(csv|xlsx|xls)$/i, ''));
    runPreview(selected);
  };

  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('name', datasetName.trim() || file.name);
      formData.append('trimWhitespace', String(trimWhitespace));
      formData.append('removeDuplicates', String(removeDuplicates));
      formData.append('fillNumericNullsWithZero', String(fillNumericNullsWithZero));

      const res = await apiRequest<{ dataset: Dataset }>('/api/datasets/upload', {
        method: 'POST',
        body: formData,
      });

      setActiveDatasetId(res.dataset.id);
      await queryClient.invalidateQueries({ queryKey: ['datasets'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      notify(`Imported "${res.dataset.name}" (${res.dataset.row_count} rows).`, 'success');
      navigate('/app/dashboard');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-lg font-semibold text-slate-100">Upload & Profile Business Dataset</h2>
        <p className="text-xs text-slate-400">
          Supports CSV and Excel (.xlsx) files up to 25 MB. Inspect schema detection and data quality
          before importing into an isolated database table.
        </p>
      </div>

      {/* File Drop Zone */}
      <div className="rounded-xl border border-dashed border-slate-700 bg-[#0F172A] p-8 text-center">
        <UploadCloud className="mx-auto h-8 w-8 text-indigo-400" />
        <p className="mt-3 text-sm font-medium text-slate-200">
          {file ? file.name : 'Choose a CSV or Excel (.xlsx) workbook'}
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Automatic column typing, missing-value detection, and duplicate pruning
        </p>
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors">
          <FileSpreadsheet className="h-4 w-4" />
          <span>{file ? 'Select Different File' : 'Browse File'}</span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>
      </div>

      {/* Cleaning Options & Name */}
      {file && (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label htmlFor="ds-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Dataset Display Name
              </label>
              <input
                id="ds-name"
                type="text"
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={trimWhitespace}
                  onChange={(e) => {
                    setTrimWhitespace(e.target.checked);
                    runPreview(file, { trim: e.target.checked });
                  }}
                  className="rounded border-slate-600 bg-slate-900 text-indigo-600"
                />
                <span>Trim whitespace</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeDuplicates}
                  onChange={(e) => {
                    setRemoveDuplicates(e.target.checked);
                    runPreview(file, { dedupe: e.target.checked });
                  }}
                  className="rounded border-slate-600 bg-slate-900 text-indigo-600"
                />
                <span>Remove duplicate rows</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fillNumericNullsWithZero}
                  onChange={(e) => {
                    setFillNumericNullsWithZero(e.target.checked);
                    runPreview(file, { zeroFill: e.target.checked });
                  }}
                  className="rounded border-slate-600 bg-slate-900 text-indigo-600"
                />
                <span>Fill missing numbers with 0</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {loadingPreview && (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 text-sm text-slate-400">
          Profiling columns, inferring types, and checking data quality...
        </div>
      )}

      {/* Pre-Import Quality Report & Preview */}
      {preview && !loadingPreview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Rows Detected</div>
              <div className="mt-1 text-xl font-mono font-semibold text-slate-100 tabular-nums">
                {preview.report.rowCount.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Columns</div>
              <div className="mt-1 text-xl font-mono font-semibold text-slate-100 tabular-nums">
                {preview.report.columnCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Missing Cells</div>
              <div className="mt-1 text-xl font-mono font-semibold text-amber-400 tabular-nums">
                {preview.report.missingCells}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Duplicates</div>
              <div className="mt-1 text-xl font-mono font-semibold text-slate-100 tabular-nums">
                {preview.report.duplicateRows}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4">
              <div className="text-xs text-slate-400">Quality Score</div>
              <div className="mt-1 text-xl font-mono font-semibold text-emerald-400 tabular-nums">
                {preview.report.qualityScore}%
              </div>
            </div>
          </div>

          {/* Schema Detection Table */}
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-3">
              Automatic Column & Type Detection
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-medium">SQL Column</th>
                    <th className="py-2 px-3 font-medium">Source Header</th>
                    <th className="py-2 px-3 font-medium">Data Type</th>
                    <th className="py-2 px-3 font-medium">Semantic Role</th>
                    <th className="py-2 px-3 font-medium text-right">Nulls</th>
                    <th className="py-2 pl-3 font-medium text-right">Unique</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {preview.report.columns.map((c) => (
                    <tr key={c.columnName}>
                      <td className="py-2 pr-3 font-mono text-indigo-300">{c.columnName}</td>
                      <td className="py-2 px-3 text-slate-300">{c.originalName}</td>
                      <td className="py-2 px-3 text-slate-400">{c.dataType}</td>
                      <td className="py-2 px-3 text-slate-400">{c.semanticRole}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                        {c.nullCount}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-300">
                        {c.uniqueCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data Rows Preview */}
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Pre-Import Data Preview (First {preview.report.previewRows.length} rows)
              </h3>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{importing ? 'Importing to Database...' : 'Confirm & Import Dataset'}</span>
              </button>
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    {preview.report.columns.map((c) => (
                      <th key={c.columnName} className="px-3 py-2 font-medium whitespace-nowrap">
                        {c.columnName}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {preview.report.previewRows.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-900/50">
                      {preview.report.columns.map((c) => (
                        <td key={c.columnName} className="px-3 py-2 text-slate-300 whitespace-nowrap">
                          {row[c.columnName] === null || row[c.columnName] === undefined
                            ? '—'
                            : String(row[c.columnName])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
