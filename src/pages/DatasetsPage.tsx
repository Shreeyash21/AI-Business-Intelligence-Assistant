import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Database, Edit3, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import type { Dataset, DatasetColumn } from '../types/bi.ts';

export function DatasetsPage() {
  const { activeDatasetId, setActiveDatasetId } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Dataset | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['datasets'],
    queryFn: () => apiRequest<{ datasets: Dataset[] }>('/api/datasets'),
  });

  const detailId = selectedId ?? activeDatasetId ?? data?.datasets[0]?.id ?? null;
  const { data: detailData } = useQuery({
    queryKey: ['dataset-detail', detailId],
    queryFn: () => apiRequest<{ dataset: Dataset; columns: DatasetColumn[] }>(`/api/datasets/${detailId}`),
    enabled: Boolean(detailId),
  });

  const handleRename = async (id: number) => {
    if (!editName.trim()) return;
    try {
      await apiRequest(`/api/datasets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName.trim() }),
      });
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ['datasets'] });
      await queryClient.invalidateQueries({ queryKey: ['dataset-detail', id] });
      notify('Dataset renamed.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/datasets/${deleteTarget.id}`, { method: 'DELETE' });
      if (activeDatasetId === deleteTarget.id) {
        setActiveDatasetId(null);
      }
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
      }
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['datasets'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      notify('Dataset deleted.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const datasets = data?.datasets ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Dataset Management</h2>
          <p className="text-xs text-slate-400">
            All datasets are stored in isolated per-user tables. Switch active context, rename, or
            inspect column metadata.
          </p>
        </div>
        <Link
          to="/app/upload"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 whitespace-nowrap"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Upload New Dataset</span>
        </Link>
      </div>

      {isLoading ? (
        <div className="h-40 rounded-xl border border-slate-800 bg-[#0F172A]" />
      ) : datasets.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-10 text-center">
          <Database className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm text-slate-300">No datasets uploaded yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            {datasets.map((d) => {
              const isActive = d.id === activeDatasetId;
              const isSelected = d.id === detailId;
              return (
                <div
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    isSelected
                      ? 'border-indigo-500/60 bg-[#111827]'
                      : 'border-slate-800 bg-[#0F172A] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {editingId === d.id ? (
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-sm text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleRename(d.id)}
                            className="rounded bg-indigo-600 px-2.5 py-1 text-xs text-white"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <h3 className="text-sm font-semibold text-slate-100 truncate">{d.name}</h3>
                      )}
                      <p className="mt-1 text-xs text-slate-400 tabular-nums">
                        {d.row_count.toLocaleString()} rows · {d.column_count} cols · Quality{' '}
                        {d.quality_score}% · {d.is_demo ? 'Demo' : 'Uploaded'}
                      </p>
                      <p className="mt-0.5 text-[11px] font-mono text-slate-500 truncate">
                        Table: {d.table_name}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setActiveDatasetId(d.id)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30'
                            : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {isActive ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="h-3 w-3" /> Active
                          </span>
                        ) : (
                          'Set Active'
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="Rename dataset"
                        onClick={() => {
                          setEditingId(d.id);
                          setEditName(d.name);
                        }}
                        className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete dataset"
                        onClick={() => setDeleteTarget(d)}
                        className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            {detailData ? (
              <>
                <div className="border-b border-slate-800 pb-3 mb-4">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Metadata & Column Schema · {detailData.dataset.name}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 tabular-nums">
                    File: {detailData.dataset.original_filename} · Missing cells:{' '}
                    {detailData.dataset.missing_cells} · Cleaning: {detailData.dataset.cleaning_applied}
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Column</th>
                        <th className="py-2 px-3 font-medium">Type</th>
                        <th className="py-2 px-3 font-medium">Role</th>
                        <th className="py-2 px-3 font-medium text-right">Nulls</th>
                        <th className="py-2 pl-3 font-medium text-right">Unique</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {detailData.columns.map((col) => (
                        <tr key={col.id}>
                          <td className="py-2 pr-3 font-mono text-indigo-300">{col.column_name}</td>
                          <td className="py-2 px-3 text-slate-300">{col.data_type}</td>
                          <td className="py-2 px-3 text-slate-400">{col.semantic_role}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                            {col.null_count}
                          </td>
                          <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-300">
                            {col.unique_count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">Select a dataset to view its schema.</p>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete dataset?"
        description={`This permanently drops "${deleteTarget?.name}" and its isolated database table. This action cannot be undone.`}
        confirmLabel="Delete Dataset"
        destructive
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
