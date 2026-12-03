'use client';

import { useState } from 'react';
import { Order, OrderStatus } from '@/lib/types/database';
import { OrderStatusSelect } from '@/components/OrderStatusSelect';
import { CancelOrderButton } from '@/components/CancelOrderButton';
import { DownloadInvoiceButton } from '@/components/DownloadInvoiceButton';
import { ChevronDown, ChevronUp } from 'lucide-react';

type AdminOrdersListProps = {
  orders: Order[];
};

const STATUS_TABS: Array<{ label: string; value: 'all' | OrderStatus }> = [
  { label: 'All Orders', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Shipped', value: 'shipped' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Cancelled', value: 'cancelled' },
];

export function AdminOrdersList({ orders }: AdminOrdersListProps) {
  const [filter, setFilter] = useState<'all' | OrderStatus>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredOrders =
    filter === 'all' ? orders : orders.filter((o) => o.status === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => {
          const count =
            tab.value === 'all'
              ? orders.length
              : orders.filter((o) => o.status === tab.value).length;
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => setFilter(tab.value)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                filter === tab.value
                  ? 'bg-indigo-900 text-white border-indigo-900'
                  : 'bg-white text-gray-800 border-gray-200 hover:border-indigo-300'
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px]">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Order ID
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Customer
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Items
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Amount
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Status
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Payment
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Date
              </th>
              <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-6 py-8 text-center text-gray-600">
                  No orders found for this filter.
                </td>
              </tr>
            ) : (
              filteredOrders.map((order) => {
                const isExpanded = expandedId === order.id;
                return (
                  <tr key={order.id} className="align-top">
                    <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-gray-900">
                      #{order.id.slice(0, 8)}
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : order.id)}
                        className="mt-1 flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline"
                      >
                        {isExpanded ? (
                          <>
                            Hide Details <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            View Details <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-900">
                      <div className="font-medium">{order.address?.full_name || 'N/A'}</div>
                      {order.address?.phone && (
                        <div className="text-xs text-gray-600">{order.address.phone}</div>
                      )}
                      {isExpanded && order.address && (
                        <div className="mt-2 text-xs text-gray-700 bg-gray-50 p-2 rounded-lg">
                          {order.address.address_line}, {order.address.city},{' '}
                          {order.address.state} - {order.address.pincode}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-900">
                      <div>{order.order_items?.length || 0} item(s)</div>
                      {isExpanded && order.order_items && (
                        <ul className="mt-2 space-y-1 text-xs text-gray-700 bg-gray-50 p-2 rounded-lg">
                          {order.order_items.map((item) => (
                            <li key={item.id}>
                              {item.product?.title || item.product_id.slice(0, 8)} ×{' '}
                              {item.quantity} (₹{item.price.toFixed(2)})
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-gray-900">
                      ₹{order.total_amount.toFixed(2)}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <OrderStatusSelect orderId={order.id} currentStatus={order.status} />
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-sm">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                          order.payment_status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {order.payment_status.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-sm text-gray-600">
                      {new Date(order.created_at).toLocaleDateString('en-IN')}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <DownloadInvoiceButton order={order} compact />
                        {order.status === 'pending' && (
                          <CancelOrderButton orderId={order.id} compact />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
