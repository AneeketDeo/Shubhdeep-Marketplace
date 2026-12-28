import Link from 'next/link';
import { History, Upload } from 'lucide-react';
import { requireAdmin } from '@/lib/actions/auth';
import { listInvoiceHistory } from '@/lib/actions/invoiceTracking';
import { AdminInvoiceHistoryClient } from '@/components/AdminInvoiceHistoryClient';

export const dynamic = 'force-dynamic';

export default async function AdminInvoiceHistoryPage() {
  await requireAdmin();

  let rows: Awaited<ReturnType<typeof listInvoiceHistory>>['rows'] = [];
  let counts: Awaited<ReturnType<typeof listInvoiceHistory>>['countsByStatus'] = {};
  let migrationMissing: string | null = null;

  try {
    const res = await listInvoiceHistory({ limit: 150 });
    rows = res.rows;
    counts = res.countsByStatus;
  } catch (err: any) {
    migrationMissing = err?.message || 'Invoice tracking tables not available.';
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Invoices
        </h1>

        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
          <Link
            href="/admin/invoice"
            title="Upload & Parse Invoice"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload</span>
          </Link>
          <Link
            href="/admin/invoice/history"
            title="Invoice History"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm"
          >
            <History className="h-3.5 w-3.5" />
            <span>History</span>
          </Link>
        </div>
      </div>

      <AdminInvoiceHistoryClient
        initialRows={rows}
        initialCounts={counts}
        migrationMissing={migrationMissing}
      />
    </div>
  );
}
