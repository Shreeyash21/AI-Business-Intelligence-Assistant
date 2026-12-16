import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, Code2, Send, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import { DynamicChart } from '../components/DynamicChart.tsx';
import type { ChatChartConfig, ChatMessageItem } from '../types/bi.ts';

const SAMPLE_QUESTIONS = [
  'What is my total revenue and total profit?',
  'Which product generated the highest profit?',
  'Show monthly sales and profit trend',
  'Who are my top 10 customers by revenue?',
];

export function ChatPage() {
  const { activeDatasetId } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [expandedSql, setExpandedSql] = useState<Record<number, boolean>>({});

  const urlConvId = searchParams.get('conversationId');

  useEffect(() => {
    if (!urlConvId) return;
    const idNum = Number(urlConvId);
    if (!idNum) return;

    apiRequest<{
      conversation: { id: number };
      messages: Array<{
        id: number;
        role: 'user' | 'assistant';
        content: string;
        generated_sql: string | null;
        chart_config: string | null;
        result_preview: string | null;
        facts_summary: string | null;
        execution_time_ms: number | null;
        created_at: string;
      }>;
    }>(`/api/ai/conversations/${idNum}`)
      .then((res) => {
        setConversationId(res.conversation.id);
        setMessages(
          res.messages.map((m) => {
            const chartConfig = m.chart_config
              ? (JSON.parse(m.chart_config) as ChatChartConfig)
              : null;
            const rows = m.result_preview
              ? (JSON.parse(m.result_preview) as Record<string, unknown>[])
              : [];
            const facts = m.facts_summary
              ? (JSON.parse(m.facts_summary) as {
                  measuredFacts?: string[];
                  recommendations?: string[];
                })
              : {};
            return {
              id: m.id,
              role: m.role,
              content: m.content,
              sql: m.generated_sql,
              chartConfig,
              rows,
              measuredFacts: facts.measuredFacts,
              recommendations: facts.recommendations,
              executionTimeMs: m.execution_time_ms,
              provider: chartConfig?.provider,
              createdAt: m.created_at,
            };
          })
        );
      })
      .catch((err) => {
        notify(err instanceof Error ? err.message : 'Failed to load conversation.', 'error');
      });
  }, [urlConvId, notify]);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: trimmed }]);
    setLoading(true);

    try {
      const res = await apiRequest<{
        conversationId: number;
        messageId: number;
        answer: string;
        measuredFacts: string[];
        recommendations: string[];
        sql: string;
        chartConfig: ChatChartConfig;
        rows: Record<string, unknown>[];
        executionTimeMs: number;
        provider: 'gemini' | 'rule-based-fallback';
      }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          datasetId: activeDatasetId,
          conversationId,
        }),
      });

      setConversationId(res.conversationId);
      setSearchParams({ conversationId: String(res.conversationId) }, { replace: true });

      setMessages((prev) => [
        ...prev,
        {
          id: res.messageId,
          role: 'assistant',
          content: res.answer,
          sql: res.sql,
          chartConfig: res.chartConfig,
          rows: res.rows,
          measuredFacts: res.measuredFacts,
          recommendations: res.recommendations,
          executionTimeMs: res.executionTimeMs,
          provider: res.provider,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to process question.';
      notify(msg, 'error');
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: msg,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  const handleNewConversation = () => {
    setConversationId(null);
    setMessages([]);
    setSearchParams({}, { replace: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">CYBER BIA Analyst</h2>
          <p className="text-xs text-slate-400">
            Ask a question in plain English to query your active dataset.
          </p>
        </div>
        <button
          type="button"
          onClick={handleNewConversation}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          New Chat
        </button>
      </div>

      {/* Empty State / Suggested Prompts */}
      {messages.length === 0 && (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sparkles className="h-4 w-4 text-indigo-400" />
            <span>Suggested questions</span>
          </div>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SAMPLE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendQuestion(q)}
                className="rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-left text-xs text-slate-200 hover:border-indigo-500/50 hover:bg-slate-900 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conversation Thread */}
      <div className="space-y-5">
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`rounded-xl border p-5 ${
              msg.role === 'user'
                ? 'border-indigo-500/30 bg-indigo-950/20 ml-auto max-w-3xl'
                : 'border-slate-800 bg-[#0F172A]'
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-3 text-xs text-slate-400">
              <span className="font-medium text-slate-300">
                {msg.role === 'user' ? 'You' : 'CYBER BIA Analyst'}
              </span>
              {msg.role === 'assistant' && msg.executionTimeMs !== undefined && msg.executionTimeMs !== null && (
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {msg.executionTimeMs}ms · {msg.rows?.length ?? 0} rows
                  {msg.provider === 'rule-based-fallback' ? ' · Rule-Based SQL Mode' : ' · Gemini SQL'}
                </span>
              )}
            </div>

            <p className="text-sm leading-relaxed text-slate-100">{msg.content}</p>

            {/* Measured Facts & Recommendations */}
            {msg.measuredFacts && msg.measuredFacts.length > 0 && (
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-800 pt-4">
                <div>
                  <div className="text-xs font-semibold text-emerald-400 mb-1.5">
                    Measured Facts (From Query Output)
                  </div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {msg.measuredFacts.map((f, i) => (
                      <li key={i}>• {f}</li>
                    ))}
                  </ul>
                </div>
                {msg.recommendations && msg.recommendations.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-indigo-400 mb-1.5">
                      Interpretation & Next Steps
                    </div>
                    <ul className="space-y-1 text-xs text-slate-300">
                      {msg.recommendations.map((r, i) => (
                        <li key={i}>• {r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Visualization */}
            {msg.chartConfig && msg.rows && msg.rows.length > 0 && (
              <div className="mt-4">
                <DynamicChart
                  rows={msg.rows}
                  recommendedType={msg.chartConfig.chartType}
                  xKey={msg.chartConfig.xKey}
                  yKeys={msg.chartConfig.yKeys}
                  title={msg.chartConfig.title}
                />
              </div>
            )}

            {/* Expandable SQL Inspector */}
            {msg.sql && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setExpandedSql((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {expandedSql[idx] ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Inspect Validated Read-Only SQL</span>
                </button>
                {expandedSql[idx] && (
                  <pre className="mt-2 rounded-lg border border-slate-800 bg-slate-950 p-3.5 text-xs font-mono text-indigo-300 overflow-x-auto">
                    {msg.sql}
                  </pre>
                )}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 text-sm text-slate-400">
            Generating validated read-only SQL and analyzing query results...
          </div>
        )}
      </div>

      {/* Input Composer */}
      <form
        onSubmit={handleSubmit}
        className="sticky bottom-4 rounded-xl border border-slate-800 bg-[#0F172A]/95 p-3 shadow-2xl backdrop-blur flex items-center gap-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question (e.g., Compare Central vs West monthly profit, Top 10 customers...)"
          className="flex-1 bg-transparent px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Run Analysis</span>
        </button>
      </form>
    </div>
  );
}
