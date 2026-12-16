import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest } from '../services/apiClient.ts';

interface HealthCapabilities {
  databaseEngine: 'postgres' | 'sqlite';
  databaseNotice?: string | null;
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
}

export function SettingsPage() {
  const { user, refreshProfile } = useAuth();
  const { notify } = useToast();

  const [horizon, setHorizon] = useState(user?.defaultForecastHorizon || 6);
  const [rowLimit, setRowLimit] = useState(user?.defaultRowLimit || 250);
  const [saving, setSaving] = useState(false);

  const { data: caps } = useQuery({
    queryKey: ['health-capabilities'],
    queryFn: () => apiRequest<HealthCapabilities>('/api/health'),
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          defaultForecastHorizon: horizon,
          defaultRowLimit: rowLimit,
        }),
      });
      await refreshProfile();
      notify('Workspace preferences updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="text-lg font-semibold text-slate-100">Workspace Settings</h2>
        <p className="text-xs text-slate-400">
          Configure analytical defaults for forecasting horizons and read-only SQL query bounds.
        </p>
      </div>

      <form onSubmit={handleSave} className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-horizon" className="block text-xs font-medium text-slate-300 mb-1.5">
              Default Forecast Horizon (Months)
            </label>
            <select
              id="set-horizon"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value={3}>3 Months</option>
              <option value={6}>6 Months</option>
              <option value={9}>9 Months</option>
              <option value={12}>12 Months</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-limit" className="block text-xs font-medium text-slate-300 mb-1.5">
              Read-Only SQL Row Cap
            </label>
            <select
              id="set-limit"
              value={rowLimit}
              onChange={(e) => setRowLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value={100}>100 rows</option>
              <option value={250}>250 rows</option>
              <option value={500}>500 rows</option>
              <option value={1000}>1,000 rows</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors disabled:opacity-60"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
        </button>
      </form>

      {caps && (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Server Runtime Configuration</h3>
          <div className="space-y-2 text-xs text-slate-400">
            <div>
              Analytical Database Dialect:{' '}
              <span className="text-slate-200 font-mono">
                {caps.databaseEngine === 'postgres' ? 'PostgreSQL (Supabase)' : 'Embedded SQLite (Local Mode)'}
              </span>
            </div>
            {caps.databaseNotice && (
              <div className="text-amber-400">{caps.databaseNotice}</div>
            )}
            <div>
              Supabase Environment:{' '}
              <span className="text-slate-200">
                {caps.supabaseConfigured
                  ? 'Configured via server secrets'
                  : 'Optional — configure DATABASE_URL / SUPABASE_URL in environment secrets for remote Supabase PostgreSQL'}
              </span>
            </div>
            <div>
              LLM Text-to-SQL Engine:{' '}
              <span className="text-slate-200">
                {caps.geminiConfigured
                  ? 'Gemini API connected (server-side)'
                  : 'Rule-based fallback mode (configure GEMINI_API_KEY in Secrets for full Gemini reasoning)'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
