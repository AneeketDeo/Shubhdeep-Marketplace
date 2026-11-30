import { getOrderById } from '@/lib/actions/orders';
import { DownloadInvoiceButton } from '@/components/DownloadInvoiceButton';
import { PayOnlineButton } from '@/components/PayOnlineButton';
import Link from 'next/link';
import { CheckCircle } from 'lucide-react';

type PageProps = {
  searchParams: Promise<{ orderId?: string }>;
};

export default async function SuccessPage({ searchParams }: PageProps) {
  const { orderId } = await searchParams;
  const order = orderId ? await getOrderById(orderId) : null;

  if (!order) {
    return (
      <div className="container mx-auto px-4 py-14 text-center max-w-lg">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-8 shadow-sm space-y-4">
          <h1 className="text-3xl font-bold">Order Not Found</h1>
          <p className="text-sm text-gray-600">
            We couldn&apos;t locate this order. Please sign in and check your orders page.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              href="/orders"
              className="bg-indigo-900 text-white px-5 py-2.5 rounded-xl font-semibold hover:bg-indigo-800"
            >
              My Orders
            </Link>
            <Link
              href="/"
              className="bg-gray-200 text-gray-800 px-5 py-2.5 rounded-xl font-semibold hover:bg-gray-300"
            >
              Go to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const deliveryDate = new Date(order.created_at);
  deliveryDate.setDate(deliveryDate.getDate() + 7);

  return (
    <div className="container mx-auto px-4 py-12">
      <div className="max-w-2xl mx-auto text-center">
        <CheckCircle className="h-20 w-20 text-emerald-600 mx-auto mb-5" />
        <h1 className="text-4xl font-bold mb-3">Order Placed Successfully!</h1>
        <p className="text-slate-600 dark:text-slate-300 mb-8">
          Thank you for your order. We&apos;ve received your order and will begin processing it right away.
        </p>

        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 mb-6 text-left shadow-sm">
          <h2 className="text-xl font-semibold mb-4 text-gray-900">Order Details</h2>
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Order ID:</span>
              <span className="font-semibold text-gray-900">{order.id}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Status:</span>
              <span className="font-semibold capitalize text-gray-900">{order.status}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Payment:</span>
              <span className="font-semibold uppercase text-gray-900">{order.payment_status}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Total Amount:</span>
              <span className="font-bold text-indigo-900">₹{order.total_amount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Estimated Delivery:</span>
              <span className="font-semibold text-gray-900">
                {deliveryDate.toLocaleDateString('en-IN', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </span>
            </div>
          </div>
        </div>

        {order.address && (
          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 mb-6 text-left shadow-sm">
            <h2 className="text-xl font-semibold mb-3 text-gray-900">Delivery Address</h2>
            <p className="text-gray-800 text-sm leading-relaxed">
              <strong>{order.address.full_name}</strong>
              <br />
              {order.address.address_line}
              <br />
              {order.address.city}, {order.address.state} - {order.address.pincode}
              <br />
              Phone: {order.address.phone}
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-4 justify-center">
          <PayOnlineButton order={order} />
          <DownloadInvoiceButton order={order} />
          <Link
            href={`/orders/${order.id}`}
            className="bg-indigo-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-800 transition"
          >
            Track Order
          </Link>
          <Link
            href="/orders"
            className="bg-white text-indigo-900 border border-indigo-200 px-6 py-3 rounded-xl font-semibold hover:bg-indigo-50 transition"
          >
            View All Orders
          </Link>
          <Link
            href="/category/all"
            className="bg-gray-200 text-gray-800 px-6 py-3 rounded-xl font-semibold hover:bg-gray-300 transition"
          >
            Continue Shopping
          </Link>
        </div>
      </div>
    </div>
  );
}
