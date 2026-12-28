'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileWarning,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { InvoiceDocumentStatus, InvoiceHistoryRow } from '@/lib/actions/invoiceTracking';
import { useAppAuth } from '@/components/Providers';
import { useAdminHarness } from '@/components/AdminHarnessProvider';

const STATUS_LABELS: Record<string, string> = {
  all: 'All',
  pending: 'Pending',
  parsed: 'Ready',
  parse_failed: 'Failed',
  skipped: 'Skipped',
  partially_imported: 'Partial',
  imported: 'Imported',
  import_failed: 'Import Err',
};

const STATUS_STYLES: Record<InvoiceDocumentStatus, string> = {
  pending: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  parsed: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200',
  parse_failed: 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300',
  skipped: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  partially_imported: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
  imported: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  import_failed: 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300',
};

export function AdminInvoiceHistoryClient({
  initialRows,
  initialCounts,
  migrationMissing,
}: {
  initialRows: InvoiceHistoryRow[];
  initialCounts: Record<string, number>;
  migrationMissing?: string | null;
}) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const harness = useAdminHarness();
  const [rows, setRows] = useState<InvoiceHistoryRow[]>(initialRows);
  const [counts, setCounts] = useState<Record<string, number>>(initialCounts);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (q) {
        const hay = [
          row.supplier_name,
          row.invoice_number,
          row.upload?.file_name,
          row.upload?.uploaded_by_email,
          row.imported_by_email,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, statusFilter, search]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/admin/invoices');
      const data = await res.json();
      if (res.ok && data?.ok) {
        setRows(data.rows || []);
        setCounts(data.countsByStatus || {});
      }
    } catch {
      showToast('Failed to refresh invoice history.', { type: 'error' });
    } finally {
      setRefreshing(false);
    }
  };

  const invoiceBridgeRef = useRef({
    rows,
    counts,
    statusFilter,
    search,
    handleRefresh,
  });
  invoiceBridgeRef.current = { rows, counts, statusFilter, search, handleRefresh };

  useEffect(() => {
    if (!harness) return;
    harness.registerAdminPageBridge({
      routeKey: 'invoice_history',
      pageTitle: 'Invoice History',
      getSnapshot: () => {
        const s = invoiceBridgeRef.current;
        return {
          totalInvoices: s.rows.length,
          countsByStatus: s.counts,
          activeFilters: { statusFilter: s.statusFilter, search: s.search },
          recentInvoices: s.rows.slice(0, 8).map((r) => ({
            id: r.id,
            supplier_name: r.supplier_name,
            invoice_number: r.invoice_number,
            status: r.status,
            page_number: r.page_number,
          })),
        };
      },
      applyFilters: (params) => {
        const applied: string[] = [];
        if (params.reset) {
          setStatusFilter('all');
          setSearch('');
          return { applied: ['reset'], summary: 'Reset invoice history filters.' };
        }
        if (typeof params.status === 'string' && params.status.trim() in STATUS_LABELS) {
          const v = params.status.trim();
          setStatusFilter(v);
          applied.push(`status=${v}`);
        }
        if (typeof params.query === 'string') {
          setSearch(params.query.trim());
          applied.push(`search="${params.query.trim()}"`);
        }
        return {
          applied,
          summary:
            applied.length > 0 ? `Applied ${applied.join(', ')}` : 'No matching invoice filters.',
        };
      },
      runAction: async (action, params = {}) => {
        if (action === 'refresh') {
          await invoiceBridgeRef.current.handleRefresh();
          return { ok: true, summary: 'Refreshed invoice history.' };
        }
        if (action === 'open_invoice') {
          const tid = typeof params.targetId === 'string' ? params.targetId.trim().toLowerCase() : '';
          const q = typeof params.query === 'string' ? params.query.trim().toLowerCase() : '';
          const hit = invoiceBridgeRef.current.rows.find(
            (r) =>
              (tid && (r.id.toLowerCase() === tid || r.id.toLowerCase().startsWith(tid))) ||
              (q &&
                ((r.supplier_name || '').toLowerCase().includes(q) ||
                  (r.invoice_number || '').toLowerCase().includes(q)))
          );
          if (!hit) return { ok: false, summary: 'Matching invoice record not found.' };
          router.push(`/admin/invoice/history/${encodeURIComponent(hit.id)}`);
          return {
            ok: true,
            summary: `Opened invoice ${hit.invoice_number || hit.id.slice(0, 8)}.`,
            data: { invoiceId: hit.id },
          };
        }
        return { ok: false, summary: `Unsupported invoice history action: ${action}` };
      },
    });
    return () => harness.registerAdminPageBridge(null);
  }, [harness, router]);

  const handleRunCleanup = async () => {
    setCleaningUp(true);
    try {
      const res = await fetch('/api/admin/invoices/cleanup', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Cleanup failed.', { type: 'error' });
        return;
      }
      showToast(
        `Image retention cleanup: ${data.removedFiles || 0} expired image(s) removed from ${data.updatedDocuments || 0} invoice(s).`,
        { type: 'success' }
      );
      await handleRefresh();
    } catch {
      showToast('Failed to trigger image retention cleanup.', { type: 'error' });
    } finally {
      setCleaningUp(false);
    }
  };

  if (migrationMissing) {
    return (
      <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-5 text-sm text-amber-950 dark:text-amber-100 space-y-2">
        <p className="font-bold flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          Invoice Tracking Tables Pending Migration
        </p>
        <p className="text-xs leading-relaxed">
          Run <code>supabase/migrations/20261217_invoice_tracking.sql</code> in the Supabase SQL
          Editor to activate persisted invoice upload history, private page storage, and atomic import tracking.
        </p>
        <p className="text-xs font-mono opacity-80">{migrationMissing}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Status Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {Object.keys(STATUS_LABELS).map((key) => {
          const active = statusFilter === key;
          const cnt = counts[key] ?? 0;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                active
                  ? 'bg-indigo-700 text-white border-indigo-700 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {STATUS_LABELS[key]} ({cnt})
            </button>
          );
        })}
      </div>

      {/* Search + Utility Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search supplier, invoice #, file..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            title="Refresh invoices"
            aria-label="Refresh invoices"
            className="inline-flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {refreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            disabled={cleaningUp}
            onClick={handleRunCleanup}
            title="Prune Expired Images"
            aria-label="Prune Expired Images"
            className="inline-flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {cleaningUp ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Prune</span>
          </button>
        </div>
      </div>

      {/* Results List */}
      {filteredRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No tracked invoices match this filter.
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px] text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="p-3.5">Invoice</th>
                  <th className="p-3.5">File</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Items</th>
                  <th className="p-3.5">Date</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const canReopen = row.status !== 'imported';
                  const resumeHref =
                    row.status === 'pending' || row.status === 'parse_failed'
                      ? `/admin/invoice?resumeUpload=${encodeURIComponent(row.upload_id)}`
                      : `/admin/invoice?resume=${encodeURIComponent(row.id)}`;

                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="p-3.5">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {row.supplier_name || 'Unidentified Supplier'}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          <span className="font-mono">
                            {row.invoice_number ? `#${row.invoice_number}` : 'No invoice #'}
                          </span>
                          {row.invoice_total !== null && row.invoice_total !== undefined && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              Rs {Number(row.invoice_total).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                        {row.error_message && (
                          <p className="text-[11px] text-red-600 dark:text-red-400 line-clamp-1 mt-1">
                            {row.error_message}
                          </p>
                        )}
                      </td>

                      <td className="p-3.5 text-xs">
                        <p className="font-medium text-slate-800 dark:text-slate-200 max-w-[200px] truncate">
                          {row.upload?.file_name || 'Upload'}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {row.merged_pages?.length > 1
                            ? `Pages ${row.merged_pages.join(' + ')}`
                            : `Page ${row.page_number} of ${row.upload?.page_count || 1}`}
                        </p>
                      </td>

                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                            STATUS_STYLES[row.status]
                          }`}
                        >
                          {row.status === 'imported' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : row.status === 'parse_failed' || row.status === 'import_failed' ? (
                            <FileWarning className="h-3 w-3" />
                          ) : row.status === 'pending' ? (
                            <Clock className="h-3 w-3" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          {row.status.replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td className="p-3.5 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {row.item_counts.imported}/{row.item_counts.total} imported
                        </span>
                        {row.item_counts.failed > 0 && (
                          <span className="block text-red-600 dark:text-red-400 font-medium">
                            {row.item_counts.failed} failed
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-xs text-slate-600 dark:text-slate-300">
                        <p className="truncate max-w-[180px]">
                          {row.upload?.uploaded_by_email || row.imported_by_email || 'Admin'}
                        </p>
                        <p className="text-slate-400 dark:text-slate-500">
                          {new Date(row.created_at).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </p>
                      </td>

                      <td className="p-3.5 text-right whitespace-nowrap space-x-2">
                        <Link
                          href={`/admin/invoice/history/${row.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Details
                        </Link>
                        {canReopen && (
                          <Link
                            href={resumeHref}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                          >
                            Reopen
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
