import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilePlus2, FileText } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest, downloadAuthorizedPdf } from '../services/apiClient.ts';
import type { ReportRecord } from '../types/bi.ts';

interface ParsedSummary {
  datasetName: string;
  generatedAt: string;
  kpis: {
    totalRevenue: number;
    totalProfit: number;
    totalOrders: number;
    profitMarginPct: number;
  };
  forecastSummary?: {
    mapePct: number;
    nextThreeMonthsTotal: number;
  };
  anomalyCount?: number;
  insights: Array<{ title: string; measuredFact: string; recommendation: string }>;
}

export function ReportsPage() {
  const { activeDatasetId } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [customTitle, setCustomTitle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['reports'],
    queryFn: () => apiRequest<{ reports: ReportRecord[] }>('/api/reports'),
  });

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await apiRequest<{ report: ReportRecord }>('/api/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          datasetId: activeDatasetId,
          title: customTitle.trim() || undefined,
        }),
      });
      setCustomTitle('');
      setSelectedReportId(res.report.id);
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
      notify('Executive BI report compiled and ready for PDF export.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Report generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async (report: ReportRecord) => {
    try {
      const safeName = `${report.title.replace(/[^a-z0-9-_]+/gi, '_')}.pdf`;
      await downloadAuthorizedPdf(`/api/reports/${report.id}/download`, safeName);
      notify('PDF report downloaded.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const reports = data?.reports ?? [];
  const activeReport = reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;
  const activeSummary: ParsedSummary | null = activeReport
    ? (JSON.parse(activeReport.summary_json) as ParsedSummary)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Executive PDF Reports</h2>
          <p className="text-xs text-slate-400">
            Compile KPI summaries, regional/product breakdowns, forecasts, and grounded insights into
            downloadable PDF briefs.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[240px]">
          <label htmlFor="rep-title" className="block text-xs font-medium text-slate-300 mb-1.5">
            Report Title (optional)
          </label>
          <input
            id="rep-title"
            type="text"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Q4 Executive Revenue & Margin Review"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors disabled:opacity-60 whitespace-nowrap"
        >
          <FilePlus2 className="h-4 w-4" />
          <span>{generating ? 'Compiling Report...' : 'Generate Executive Report'}</span>
        </button>
      </div>

      {isLoading ? (
        <div className="h-48 rounded-xl border border-slate-800 bg-[#0F172A]" />
      ) : reports.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm text-slate-300">No reports generated yet.</p>
          <p className="mt-1 text-xs text-slate-500">
            Click Generate Executive Report above to compile a PDF briefing from your active dataset.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            {reports.map((rep) => (
              <div
                key={rep.id}
                onClick={() => setSelectedReportId(rep.id)}
                className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                  activeReport?.id === rep.id
                    ? 'border-indigo-500/60 bg-[#111827]'
                    : 'border-slate-800 bg-[#0F172A] hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-100 truncate">{rep.title}</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Generated {new Date(rep.created_at).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownload(rep);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0F172A] p-6">
            {activeReport && activeSummary && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-100">{activeReport.title}</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Dataset: {activeSummary.datasetName} ·{' '}
                      {new Date(activeSummary.generatedAt).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownload(activeReport)}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download PDF</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="text-[11px] text-slate-400">Revenue</div>
                    <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
                      ₹{activeSummary.kpis.totalRevenue.toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Profit</div>
                    <div className="text-sm font-mono font-semibold text-emerald-400 tabular-nums">
                      ₹{activeSummary.kpis.totalProfit.toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Orders</div>
                    <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
                      {activeSummary.kpis.totalOrders.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Anomalies</div>
                    <div className="text-sm font-mono font-semibold text-amber-400 tabular-nums">
                      {activeSummary.anomalyCount ?? 0}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-slate-800 pt-4">
                  <div className="text-xs font-semibold text-slate-200">Included Insights</div>
                  {activeSummary.insights.map((ins, i) => (
                    <div key={i} className="text-xs text-slate-300 space-y-1">
                      <div className="font-medium text-slate-100">{ins.title}</div>
                      <p className="text-slate-400">{ins.measuredFact}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
