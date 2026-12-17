import { fetchAdminCatalogImageProducts } from '@/lib/actions/productImages';
import { AdminBulkProductImagesClient } from '@/components/AdminBulkProductImagesClient';

export const dynamic = 'force-dynamic';

export default async function AdminBulkProductImagesPage() {
  const products = await fetchAdminCatalogImageProducts();

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <AdminBulkProductImagesClient initialProducts={products} />
    </div>
  );
}
