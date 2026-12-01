'use client';

import { useState } from 'react';
import { StructuredLogEntry } from '@/lib/utils/logger';
import { useAppAuth } from '@/components/Providers';
import { RefreshCw, Trash2, Search, Database, AlertCircle } from 'lucide-react';

type AdminLogsClientProps = {
  initialLogs: StructuredLogEntry[];
  initialSource: 'table' | 'buffer' | 'none';
};

export function AdminLogsClient({ initialLogs, initialSource }: AdminLogsClientProps) {
  const { showToast } = useAppAuth();
  const [logs, setLogs] = useState<StructuredLogEntry[]>(initialLogs);
  const [source, setSource] = useState(initialSource);
  const [level, setLevel] = useState('all');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchLogs = async (
    nextLevel = level,
    nextCategory = category,
    nextSearch = search
  ) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        level: nextLevel,
        category: nextCategory,
        search: nextSearch,
        limit: '150',
      });
      const res = await fetch(`/api/admin/logs?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.ok) {
        setLogs(data.logs || []);
        setSource(data.source || 'none');
      } else {
        showToast(data.error || 'Failed to load logs', { type: 'error' });
      }
    } catch {
      showToast('Network error loading logs', { type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleClear = async () => {
    if (!confirm('Clear all stored database logs?')) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/logs', { method: 'DELETE' });
      if (res.ok) {
        showToast('Logs cleared', { type: 'info' });
        await fetchLogs();
      } else {
        showToast('Failed to clear logs', { type: 'error' });
      }
    } finally {
      setLoading(false);
    }
  };

  const getLevelBadge = (lvl: string) => {
    switch (lvl) {
      case 'error':
        return 'bg-red-100 text-red-800 border-red-200';
      case 'warn':
        return 'bg-amber-100 text-amber-900 border-amber-200';
      default:
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Storage Source Status */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Application &amp; Database Logs</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Structured audit trail for Voice AI, Razorpay payments, orders, and admin actions
            (secrets automatically redacted).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-gray-800 border border-gray-200 text-xs font-semibold">
            <Database className="h-3.5 w-3.5 text-indigo-700" />
            {source === 'table'
              ? 'DB: application_logs table'
              : source === 'buffer'
                ? 'DB: Rolling buffer (run migration.sql for full table)'
                : 'DB: Not connected'}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchLogs()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-900 text-white text-xs font-semibold hover:bg-indigo-800 disabled:bg-gray-400"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={loading || logs.length === 0}
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-white text-red-700 text-xs font-semibold hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by level"
          value={level}
          onChange={(e) => {
            setLevel(e.target.value);
            void fetchLogs(e.target.value, category, search);
          }}
          className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900"
        >
          <option value="all">All Levels</option>
          <option value="error">Errors Only</option>
          <option value="warn">Warnings</option>
          <option value="info">Info</option>
        </select>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            void fetchLogs(level, e.target.value, search);
          }}
          className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900"
        >
          <option value="all">All Categories</option>
          <option value="voice_ai">Voice AI</option>
          <option value="payment">Payment</option>
          <option value="order">Order</option>
          <option value="admin">Admin</option>
          <option value="catalog">Catalog / DB</option>
          <option value="contact">Contact</option>
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchLogs(level, category, search);
          }}
          className="flex-1 min-w-[200px] flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search event, message, or metadata..."
              className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-900"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Filter
          </button>
        </form>
      </div>

      {/* Logs List */}
      {logs.length === 0 ? (
        <div className="bg-white text-gray-700 border border-gray-200 rounded-2xl p-10 text-center space-y-2">
          <AlertCircle className="h-8 w-8 text-gray-400 mx-auto" />
          <p className="font-semibold">No logs recorded yet for the selected filters.</p>
          <p className="text-xs text-gray-500">
            Voice AI extractions, payment checks, orders, and admin updates are logged here
            automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {logs.map((log) => (
            <div
              key={log.id}
              className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-4 shadow-sm space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase border ${getLevelBadge(
                      log.level
                    )}`}
                  >
                    {log.level}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-900">
                    {log.category}
                  </span>
                  <code className="text-xs font-bold text-gray-900">{log.event}</code>
                  {log.duration_ms !== null && log.duration_ms !== undefined && (
                    <span className="text-[11px] text-gray-500">({log.duration_ms}ms)</span>
                  )}
                </div>

                <span className="text-xs text-gray-500">
                  {new Date(log.created_at).toLocaleString('en-IN')}
                </span>
              </div>

              <p className="text-sm text-gray-800">{log.message}</p>

              {(log.actor_email || log.request_id) && (
                <p className="text-xs text-gray-500">
                  {log.actor_email ? `Actor: ${log.actor_email}` : ''}
                  {log.actor_email && log.request_id ? ' | ' : ''}
                  {log.request_id ? `Trace: ${log.request_id}` : ''}
                </p>
              )}

              {log.metadata && Object.keys(log.metadata).length > 0 && (
                <pre className="bg-slate-950 text-slate-100 rounded-xl p-3 text-xs overflow-x-auto">
                  {JSON.stringify(log.metadata, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
