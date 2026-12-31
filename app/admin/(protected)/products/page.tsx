import { Suspense } from 'react';
import { getCategories, getProducts } from '@/lib/actions/products';
import { getAllProductRatingSummaries } from '@/lib/actions/reviews';
import { AdminProductsClient } from '@/components/AdminProductsClient';
import { AdminProductsSkeleton } from './loading';

export const dynamic = 'force-dynamic';

async function AdminProductsLoader() {
  const [products, categories, ratingSummaries] = await Promise.all([
    getProducts({ includeOutOfStock: true, includeInactive: true }),
    getCategories(),
    getAllProductRatingSummaries(),
  ]);

  return (
    <AdminProductsClient
      initialProducts={products}
      categories={categories}
      ratingSummaries={ratingSummaries}
    />
  );
}

export default function AdminProductsPage() {
  return (
    <div className="p-4 sm:p-6 md:p-8">
      <Suspense fallback={<AdminProductsSkeleton />}>
        <AdminProductsLoader />
      </Suspense>
    </div>
  );
}
