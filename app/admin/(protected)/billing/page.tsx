import { requireAdmin } from '@/lib/actions/auth';
import { getCategories, getProducts } from '@/lib/actions/products';
import { getAllOrders } from '@/lib/actions/orders';
import { AdminBillingClient } from '@/components/AdminBillingClient';

export const dynamic = 'force-dynamic';

export default async function AdminBillingPage() {
  await requireAdmin();

  const [products, categories, allOrders] = await Promise.all([
    getProducts({ includeOutOfStock: true }),
    getCategories(),
    getAllOrders(),
  ]);

  const recentPosOrders = allOrders
    .filter((o) => (o.admin_notes || '').includes('In-Store POS Invoice'))
    .slice(0, 12);

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto">
      <AdminBillingClient
        initialProducts={products}
        initialCategories={categories}
        initialRecentOrders={recentPosOrders}
      />
    </div>
  );
}
