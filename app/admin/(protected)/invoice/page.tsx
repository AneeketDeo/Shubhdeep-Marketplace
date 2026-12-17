import Link from 'next/link';
import { History, Upload } from 'lucide-react';
import { requireAdmin } from '@/lib/actions/auth';
import { getCategories } from '@/lib/actions/products';
import { InvoiceProductParser } from '@/components/InvoiceProductParser';

export const dynamic = 'force-dynamic';

export default async function AdminUploadInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ resume?: string; resumeDocument?: string; resumeUpload?: string }>;
}) {
  await requireAdmin();
  const [categories, resolvedParams] = await Promise.all([
    getCategories(),
    searchParams,
  ]);

  const resumeDocumentId = resolvedParams?.resumeDocument || resolvedParams?.resume || undefined;
  const resumeUploadId = resolvedParams?.resumeUpload || undefined;

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            {resumeUploadId || resumeDocumentId ? 'Resume Saved Invoice' : 'Upload Invoice'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            Scan handwritten counter bills or computerized GST tax invoices to extract products,
            quantities, MRP, selling price, and catalog fields directly into your inventory.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
          <Link
            href="/admin/invoice"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload &amp; Parse
          </Link>
          <Link
            href="/admin/invoice/history"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60"
          >
            <History className="h-3.5 w-3.5" />
            Invoice History
          </Link>
        </div>
      </div>

      <InvoiceProductParser
        categories={categories}
        mode="inline"
        resumeUploadId={resumeUploadId}
        resumeDocumentId={resumeDocumentId}
      />
    </div>
  );
}
