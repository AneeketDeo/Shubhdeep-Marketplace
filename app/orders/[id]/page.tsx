import { requireAuth } from '@/lib/actions/auth';
import { getOrderById } from '@/lib/actions/orders';
import { CancelOrderButton } from '@/components/CancelOrderButton';
import { DownloadInvoiceButton } from '@/components/DownloadInvoiceButton';
import { PayOnlineButton } from '@/components/PayOnlineButton';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function OrderDetailPage({ params }: PageProps) {
  const { id } = await params;
  const user = await requireAuth();
  const order = await getOrderById(id, user.id);

  if (!order) {
    notFound();
  }

  const getStatusColor = (status: string) => {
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
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <Link
        href="/orders"
        className="text-indigo-700 dark:text-amber-400 hover:underline mb-4 inline-block font-medium"
      >
        ← Back to Orders
      </Link>

      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 mb-6 shadow-sm">
        <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold mb-2 text-gray-900">
              Order #{order.id.slice(0, 8)}
            </h1>
            <p className="text-gray-700 text-sm">
              Placed on{' '}
              {new Date(order.created_at).toLocaleDateString('en-IN', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          </div>
          <div className="text-left sm:text-right space-y-2">
            <span
              className={`inline-block px-4 py-1.5 rounded-full text-xs font-semibold ${getStatusColor(
                order.status
              )}`}
            >
              {order.status.toUpperCase()}
            </span>
            <p className="text-sm text-gray-700">
              Payment: {order.payment_status.toUpperCase()}
            </p>
            <div className="flex flex-wrap justify-start sm:justify-end gap-2 pt-1">
              <PayOnlineButton order={order} />
              <DownloadInvoiceButton order={order} />
              {order.status === 'pending' && <CancelOrderButton orderId={order.id} />}
            </div>
          </div>
        </div>

        {/* Order Items */}
        {order.order_items && order.order_items.length > 0 && (
          <div className="mb-6">
            <h2 className="text-xl font-semibold mb-4 text-gray-900">Order Items</h2>
            <div className="space-y-4">
              {order.order_items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-4 border-b border-gray-200 pb-4"
                >
                  {item.product && (
                    <>
                      <div className="relative h-20 w-20 bg-slate-50 border border-gray-100 rounded-xl overflow-hidden flex-shrink-0">
                        <Image
                          src={item.product.images?.[0] || '/placeholder-product.svg'}
                          alt={item.product.title}
                          fill
                          className="object-contain p-1"
                        />
                      </div>
                      <div className="flex-grow min-w-0">
                        <h3 className="font-semibold text-gray-900 truncate sm:whitespace-normal">{item.product.title}</h3>
                        <p className="text-gray-700 text-sm">
                          Quantity: {item.quantity} × ₹{item.price.toFixed(2)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-bold text-gray-900 tabular-nums">
                          ₹{(item.price * item.quantity).toFixed(2)}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Delivery Address */}
        {order.address && (
          <div className="mb-6">
            <h2 className="text-xl font-semibold mb-4 text-gray-900">Delivery Address</h2>
            <div className="bg-gray-50 rounded-xl p-4">
              <p className="text-gray-900 text-sm leading-relaxed">
                <strong>{order.address.full_name}</strong>
                <br />
                {order.address.address_line}
                <br />
                {order.address.city}, {order.address.state} - {order.address.pincode}
                <br />
                Phone: {order.address.phone}
              </p>
            </div>
          </div>
        )}

        {/* Order Summary */}
        <div className="border-t pt-4">
          <div className="flex justify-between items-center">
            <span className="text-lg font-semibold text-gray-900">Total Amount</span>
            <span className="text-2xl font-bold text-indigo-900">
              ₹{order.total_amount.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {/* Status Timeline */}
      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-5">
        <h2 className="text-xl font-semibold text-gray-900">Order Status &amp; Tracking</h2>

        {(order.courier_partner ||
          order.tracking_number ||
          order.tracking_url ||
          order.estimated_delivery) &&
          order.status !== 'cancelled' && (
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 space-y-1.5 text-sm">
              <p className="font-bold text-indigo-950">Shipment Tracking Details</p>
              {order.courier_partner && (
                <p className="text-gray-800">
                  <strong>Courier Partner:</strong> {order.courier_partner}
                </p>
              )}
              {order.tracking_number && (
                <p className="text-gray-800">
                  <strong>Tracking Number:</strong>{' '}
                  <span className="font-mono font-semibold">{order.tracking_number}</span>
                </p>
              )}
              {order.estimated_delivery && (
                <p className="text-gray-800">
                  <strong>Estimated Delivery:</strong> {order.estimated_delivery}
                </p>
              )}
              {order.tracking_url && (
                <p className="pt-1">
                  <a
                    href={order.tracking_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block font-semibold text-indigo-800 hover:underline"
                  >
                    Track Shipment Online &rarr;
                  </a>
                </p>
              )}
            </div>
          )}

        {order.status === 'cancelled' ? (
          <div className="flex items-start gap-3 text-red-700 bg-red-50 border border-red-200 rounded-xl p-4">
            <div className="h-3 w-3 rounded-full bg-red-600 mt-1.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Order Cancelled</p>
              <p className="text-sm text-red-600">
                This order has been cancelled and product stock has been restored.
              </p>
              {order.cancellation_comment && (
                <p className="text-sm text-red-900 bg-white/80 border border-red-200 rounded-lg px-3 py-2 mt-2">
                  <strong>Note from Store:</strong> {order.cancellation_comment}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="h-3 w-3 rounded-full bg-emerald-500" />
              <div>
                <p className="font-semibold text-gray-900">Order Placed</p>
                <p className="text-sm text-gray-700">
                  {new Date(order.created_at).toLocaleDateString()}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div
                className={`h-3 w-3 rounded-full ${
                  order.status === 'shipped' || order.status === 'delivered'
                    ? 'bg-emerald-500'
                    : 'bg-gray-300'
                }`}
              />
              <div>
                <p className="font-semibold text-gray-900">Shipped</p>
                {order.status === 'shipped' || order.status === 'delivered' ? (
                  <p className="text-sm text-gray-700">Your order has been shipped</p>
                ) : (
                  <p className="text-sm text-gray-500">Pending</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div
                className={`h-3 w-3 rounded-full ${
                  order.status === 'delivered' ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              />
              <div>
                <p className="font-semibold text-gray-900">Delivered</p>
                {order.status === 'delivered' ? (
                  <p className="text-sm text-gray-700">Your order has been delivered</p>
                ) : (
                  <p className="text-sm text-gray-500">Pending</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
