'use client';

import { useEffect, useState } from 'react';
import { PenLine, ReceiptText } from 'lucide-react';
import { Category, Product } from '@/lib/types/database';
import { ExtractedProductFields } from '@/lib/utils/voiceProductAi';
import { ProductForm } from '@/components/ProductForm';
import { InvoiceProductParser } from '@/components/InvoiceProductParser';
import { useAdminHarness } from '@/components/AdminHarnessProvider';

type AddMode = 'single' | 'invoice';

export function NewProductWorkspace({
  categories,
  existingProducts = [],
}: {
  categories: Category[];
  existingProducts?: Product[];
}) {
  const harness = useAdminHarness();
  const [mode, setMode] = useState<AddMode>('single');
  const [prefillFields, setPrefillFields] = useState<ExtractedProductFields | null>(null);
  const [prefillNonce, setPrefillNonce] = useState(0);

  useEffect(() => {
    if (!harness) return;
    harness.registerWorkspaceBridge({
      setMode: (nextMode) => setMode(nextMode),
    });
    return () => {
      harness.registerWorkspaceBridge(null);
    };
  }, [harness]);

  const handleFillSingleProduct = (fields: ExtractedProductFields) => {
    setPrefillFields(fields);
    setPrefillNonce((n) => n + 1);
    setMode('single');
  };

  return (
    <div className="space-y-6">
      <div className="inline-flex flex-wrap p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 gap-1">
        <button
          type="button"
          onClick={() => setMode('single')}
          title="Single Product Form (+ Voice AI)"
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
            mode === 'single'
              ? 'bg-white dark:bg-slate-900 text-indigo-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <PenLine className="h-4 w-4" />
          <span>Product</span>
        </button>

        <button
          type="button"
          onClick={() => setMode('invoice')}
          title="Upload Invoice (Handwritten / GST)"
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
            mode === 'invoice'
              ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <ReceiptText className="h-4 w-4" />
          <span>Invoice</span>
        </button>
      </div>

      {mode === 'single' ? (
        <ProductForm
          key={prefillNonce}
          categories={categories}
          prefillFields={prefillFields}
          existingProducts={existingProducts}
        />
      ) : (
        <InvoiceProductParser
          categories={categories}
          mode="inline"
          onFillSingleProduct={handleFillSingleProduct}
        />
      )}
    </div>
  );
}
