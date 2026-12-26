import { getCategories, getProducts } from '@/lib/actions/products';
import { getAllProductRatingSummaries } from '@/lib/actions/reviews';
import { AdminProductsClient } from '@/components/AdminProductsClient';

export const dynamic = 'force-dynamic';

export default async function AdminProductsPage() {
  const [products, categories, ratingSummaries] = await Promise.all([
    getProducts({ includeOutOfStock: true, includeInactive: true }),
    getCategories(),
    getAllProductRatingSummaries(),
  ]);

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <AdminProductsClient
        initialProducts={products}
        categories={categories}
        ratingSummaries={ratingSummaries}
      />
    </div>
  );
}
