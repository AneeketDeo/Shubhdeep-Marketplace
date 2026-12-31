import { Suspense } from 'react';
import { requireAdmin } from '@/lib/actions/auth';
import { getCategories, getProducts } from '@/lib/actions/products';
import { getAllOrders } from '@/lib/actions/orders';
import { AdminBillingClient } from '@/components/AdminBillingClient';
import { AdminBillingSkeleton } from './loading';

export const dynamic = 'force-dynamic';

async function BillingWorkspaceLoader() {
  await requireAdmin();

  const [products, categories, allOrders] = await Promise.all([
    getProducts({ includeOutOfStock: true }),
    getCategories(),
    getAllOrders({ limit: 35 }),
  ]);

  const recentPosOrders = allOrders
    .filter((o) => (o.admin_notes || '').includes('In-Store POS Invoice'))
    .slice(0, 12);

  return (
    <AdminBillingClient
      initialProducts={products}
      initialCategories={categories}
      initialRecentOrders={recentPosOrders}
    />
  );
}

export default function AdminBillingPage() {
  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto">
      <Suspense fallback={<AdminBillingSkeleton />}>
        <BillingWorkspaceLoader />
      </Suspense>
    </div>
  );
}
