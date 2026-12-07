import { requireAdmin } from '@/lib/actions/auth';
import { getCategories } from '@/lib/actions/products';
import { InvoiceProductParser } from '@/components/InvoiceProductParser';

export const dynamic = 'force-dynamic';

export default async function AdminUploadInvoicePage() {
  await requireAdmin();
  const categories = await getCategories();

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-6xl">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold">Upload Invoice</h1>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
          Scan handwritten counter bills or computerized GST tax invoices to extract products,
          quantities, MRP, selling price, and catalog fields directly into your inventory.
        </p>
      </div>
      <InvoiceProductParser categories={categories} mode="inline" />
    </div>
  );
}
