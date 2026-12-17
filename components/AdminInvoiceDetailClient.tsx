'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  ImageOff,
  Sparkles,
  ZoomIn,
  X,
} from 'lucide-react';
import type {
  InvoiceDocumentItemRecord,
  InvoiceDocumentRecord,
  InvoiceUploadSummary,
  SignedPagePreview,
} from '@/lib/actions/invoiceTracking';

export function AdminInvoiceDetailClient({
  document: doc,
  upload,
  items,
  pagePreviews,
}: {
  document: InvoiceDocumentRecord;
  upload: InvoiceUploadSummary | null;
  items: Array<
    InvoiceDocumentItemRecord & {
      linked_product?: { id: string; title: string; stock: number; price: number } | null;
    }
  >;
  pagePreviews: SignedPagePreview[];
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [zoomUrl, setZoomUrl] = useState('');

  const activePreview = pagePreviews[selectedIdx] || pagePreviews[0] || null;
  const canReopen = doc.status !== 'imported';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/invoice/history"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to History
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {doc.supplier_name || 'Unidentified Supplier'}{' '}
              {doc.invoice_number ? `#${doc.invoice_number}` : ''}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              File: {upload?.file_name || 'Upload'} &middot;{' '}
              {doc.merged_pages?.length > 1
                ? `Pages ${doc.merged_pages.join(' + ')}`
                : `Page ${doc.page_number} of ${upload?.page_count || 1}`}{' '}
              &middot; Status: <strong className="uppercase">{doc.status.replace(/_/g, ' ')}</strong>
            </p>
          </div>
        </div>

        {canReopen && (
          <Link
            href={`/admin/invoice?resume=${encodeURIComponent(doc.id)}`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs sm:text-sm font-semibold shadow-sm"
          >
            <Sparkles className="h-4 w-4" />
            Reopen to Review / Retry / Import
          </Link>
        )}
      </div>

      {/* Side-by-side Page Image vs Metadata & Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Stored Invoice Page Image(s)
            </h2>
            {pagePreviews.length > 1 && (
              <div className="flex flex-wrap gap-1">
                {pagePreviews.map((p, idx) => (
                  <button
                    key={p.pageNumber}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${
                      selectedIdx === idx
                        ? 'bg-indigo-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Page {p.pageNumber}
                  </button>
                ))}
              </div>
            )}
          </div>

          {activePreview?.signedUrl ? (
            <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activePreview.signedUrl}
                alt={`Stored Page ${activePreview.pageNumber}`}
                onClick={() => setZoomUrl(activePreview.signedUrl!)}
                className="w-full max-h-[540px] object-contain cursor-zoom-in"
              />
              <button
                type="button"
                onClick={() => setZoomUrl(activePreview.signedUrl!)}
                className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-xs font-medium"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                Zoom Image
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <ImageOff className="h-6 w-6 mx-auto opacity-60" />
              <p>No stored page image available (legacy entry or past retention expiry).</p>
            </div>
          )}

          <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 pt-1">
            <p>
              <strong>Uploaded by:</strong> {upload?.uploaded_by_email || 'Admin'} at{' '}
              {new Date(doc.created_at).toLocaleString('en-IN')}
            </p>
            {doc.provider_used && (
              <p>
                <strong>Parser:</strong> {doc.provider_used}
                {doc.model_used ? ` (${doc.model_used})` : ''} &middot; Attempts: {doc.parse_attempts}
              </p>
            )}
            <p>
              <strong>Image retention expiry:</strong>{' '}
              {new Date(doc.retain_images_until).toLocaleDateString('en-IN')}
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          {doc.error_message && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Error Recorded:</p>
                <p>{doc.error_message}</p>
              </div>
            </div>
          )}

          {Array.isArray(doc.warnings) && doc.warnings.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <p className="font-bold">Invoice Warnings &amp; Handwritten Notes:</p>
              <ul className="list-disc pl-5 space-y-0.5">
                {doc.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Extracted Items &amp; Import Audit ({items.length})
              </h2>
            </div>

            {items.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                No extracted line items stored for this document.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[640px] text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="p-3">Product</th>
                      <th className="p-3">Qty / Price</th>
                      <th className="p-3">Import Status</th>
                      <th className="p-3">Catalog Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td className="p-3">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.category_name || 'Uncategorized'}
                            {item.sku ? ` · SKU: ${item.sku}` : ''}
                          </p>
                          {item.import_error && (
                            <p className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">
                              {item.import_error}
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-slate-700 dark:text-slate-300">
                          <p>Stock delta: +{item.stock_delta_applied || item.stock}</p>
                          <p className="text-[11px] text-slate-500">
                            Sell: Rs {Number(item.selling_price ?? 0)}
                            {item.mrp ? ` · MRP: Rs ${item.mrp}` : ''}
                          </p>
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              item.import_status === 'created' || item.import_status === 'restocked'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : item.import_status === 'failed'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {(item.import_status === 'created' ||
                              item.import_status === 'restocked') && (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {item.import_status}
                          </span>
                        </td>
                        <td className="p-3">
                          {item.product_id ? (
                            <Link
                              href={`/admin/products/${item.product_id}/edit`}
                              className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-semibold hover:underline"
                            >
                              {item.linked_product?.title || 'View Product'}
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {zoomUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomUrl('')}
        >
          <div
            className="relative max-w-5xl max-h-[90vh] w-full flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomUrl('')}
              className="self-end mb-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-slate-900 font-semibold text-xs"
            >
              <X className="h-4 w-4" />
              Close
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={zoomUrl}
              alt="Invoice zoom view"
              className="max-h-[82vh] w-auto rounded-xl border border-slate-700 object-contain bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
