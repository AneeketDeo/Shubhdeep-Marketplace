import { requireAuth } from '@/lib/actions/auth';
import { getUserOrders } from '@/lib/actions/orders';
import { CancelOrderButton } from '@/components/CancelOrderButton';
import { DownloadInvoiceButton } from '@/components/DownloadInvoiceButton';
import { PayOnlineButton } from '@/components/PayOnlineButton';
import Link from 'next/link';
import { Package } from 'lucide-react';

export const dynamic = 'force-dynamic';

function getStatusBadge(status: string) {
  switch (status) {
    case 'delivered':
      return 'bg-emerald-100 text-emerald-800';
    case 'shipped':
      return 'bg-indigo-100 text-indigo-800';
    case 'cancelled':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-amber-100 text-amber-800';
  }
}

export default async function OrdersPage() {
  const user = await requireAuth();
  const orders = await getUserOrders(user.id);

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <h1 className="text-3xl font-bold">My Orders</h1>
        <Link
          href="/billing"
          className="px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-900 text-sm font-semibold hover:bg-indigo-100 transition"
        >
          Billing &amp; Subscriptions &rarr;
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl text-center py-12 px-4">
          <Package className="h-16 w-16 text-gray-400 mx-auto mb-4" />
          <p className="text-gray-800 text-lg mb-4">You haven&apos;t placed any orders yet.</p>
          <Link
            href="/category/all"
            className="inline-block bg-indigo-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-800"
          >
            Start Shopping
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order.id}
              className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 hover:shadow-md transition"
            >
              <div className="flex flex-wrap justify-between items-start gap-4">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <Link
                      href={`/orders/${order.id}`}
                      className="font-bold text-lg text-gray-900 hover:text-indigo-800"
                    >
                      Order #{order.id.slice(0, 8)}
                    </Link>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusBadge(
                        order.status
                      )}`}
                    >
                      {order.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-gray-700 text-sm">
                    Placed on{' '}
                    {new Date(order.created_at).toLocaleDateString('en-IN', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })}
                  </p>
                  {order.order_items && (
                    <p className="text-gray-600 text-sm mt-1">
                      {order.order_items.length} item(s)
                    </p>
                  )}
                </div>

                <div className="text-right space-y-2">
                  <p className="text-2xl font-bold text-indigo-900">
                    ₹{order.total_amount.toFixed(2)}
                  </p>
                  <p className="text-xs font-medium text-gray-600">
                    Payment: {order.payment_status.toUpperCase()}
                  </p>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <Link
                  href={`/orders/${order.id}`}
                  className="text-sm font-semibold text-indigo-700 hover:underline"
                >
                  View Order Details &rarr;
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <PayOnlineButton order={order} compact />
                  <DownloadInvoiceButton order={order} compact />
                  {order.status === 'pending' && <CancelOrderButton orderId={order.id} compact />}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
