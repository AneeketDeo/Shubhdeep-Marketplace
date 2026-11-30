import { getAllOrders } from '@/lib/actions/orders';
import { requireAdmin } from '@/lib/actions/auth';
import { AdminOrdersList } from '@/components/AdminOrdersList';

export default async function AdminOrdersPage() {
  await requireAdmin();
  const orders = await getAllOrders();

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">Orders</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Manage customer orders, shipping status, and cancellations.
        </p>
      </div>
      <AdminOrdersList orders={orders} />
    </div>
  );
}
