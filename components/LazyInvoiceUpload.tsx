'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { ReceiptText, X } from 'lucide-react';
import { Category } from '@/lib/types/database';

const InvoiceProductParserDynamic = dynamic(
  () => import('./InvoiceProductParser').then((mod) => mod.InvoiceProductParser),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading smart invoice parser...
      </div>
    ),
  }
);

export function LazyInvoiceUpload({ categories }: { categories: Category[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="bg-amber-600 text-white px-4 py-2 rounded-xl font-semibold hover:bg-amber-700 flex items-center gap-2 transition text-sm shadow-sm"
      >
        <ReceiptText className="h-4 w-4 sm:h-5 sm:w-5" />
        Upload Invoice
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-6xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 my-4 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  Invoice &amp; Raw Bill Importer
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Parse handwritten or computerized GST bills directly into catalog products or stock updates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                aria-label="Close invoice parser"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 max-h-[82vh] overflow-y-auto">
              <InvoiceProductParserDynamic
                categories={categories}
                mode="modal"
                onClose={() => setOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
