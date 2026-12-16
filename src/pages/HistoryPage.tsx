import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, MessageSquare, Trash2 } from 'lucide-react';
import { useToast } from '../contexts/ToastContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import type { ConversationSummary } from '../types/bi.ts';

interface ThreadMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  generated_sql: string | null;
  execution_time_ms: number | null;
  created_at: string;
}

export function HistoryPage() {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiRequest<{ conversations: ConversationSummary[] }>('/api/ai/conversations'),
  });

  const activeId = selectedId ?? data?.conversations[0]?.id ?? null;

  const { data: threadData } = useQuery({
    queryKey: ['conversation-thread', activeId],
    queryFn: () =>
      apiRequest<{ conversation: ConversationSummary; messages: ThreadMessage[] }>(
        `/api/ai/conversations/${activeId}`
      ),
    enabled: Boolean(activeId),
  });

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/ai/conversations/${deleteTarget.id}`, { method: 'DELETE' });
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      notify('Conversation deleted.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete conversation.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const conversations = data?.conversations ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Conversation History</h2>
          <p className="text-xs text-slate-400">
            Review past analytical questions, inspect generated SQL queries, or resume any thread.
          </p>
        </div>
        <Link
          to="/app/chat"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>New AI Chat</span>
        </Link>
      </div>

      {isLoading ? (
        <div className="h-48 rounded-xl border border-slate-800 bg-[#0F172A]" />
      ) : conversations.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-10 text-center">
          <MessageSquare className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm text-slate-300">No saved conversations yet.</p>
          <Link
            to="/app/chat"
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
          >
            <span>Ask your first question</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            {conversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => setSelectedId(conv.id)}
                className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                  activeId === conv.id
                    ? 'border-indigo-500/60 bg-[#111827]'
                    : 'border-slate-800 bg-[#0F172A] hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-medium text-slate-100 truncate">{conv.title}</h3>
                    <p className="mt-1 text-xs text-slate-400 tabular-nums">
                      {conv.dataset_name || 'Dataset'} · {conv.message_count ?? 0} messages ·{' '}
                      {new Date(conv.updated_at).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete conversation"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(conv);
                    }}
                    className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#0F172A] p-5">
            {threadData ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-semibold text-slate-100 truncate">
                    {threadData.conversation.title}
                  </h3>
                  <Link
                    to={`/app/chat?conversationId=${threadData.conversation.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 shrink-0"
                  >
                    <span>Continue Thread</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
                  {threadData.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-lg border p-3.5 text-xs ${
                        m.role === 'user'
                          ? 'border-indigo-500/30 bg-indigo-950/20'
                          : 'border-slate-800 bg-slate-950/60'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>{m.role === 'user' ? 'Question' : 'AI Analyst'}</span>
                        {m.execution_time_ms !== null && (
                          <span className="font-mono tabular-nums">{m.execution_time_ms}ms</span>
                        )}
                      </div>
                      <p className="text-slate-200 leading-relaxed">{m.content}</p>
                      {m.generated_sql && (
                        <pre className="mt-2 rounded bg-slate-950 p-2.5 font-mono text-[11px] text-indigo-300 overflow-x-auto">
                          {m.generated_sql}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Select a conversation to view its history.</p>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete conversation?"
        description={`Remove "${deleteTarget?.title}" and all saved analytical messages?`}
        confirmLabel="Delete Conversation"
        destructive
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
