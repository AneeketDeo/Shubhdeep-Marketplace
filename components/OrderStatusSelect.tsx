'use client';

import { useState, useEffect } from 'react';
import { updateOrderStatus } from '@/lib/actions/orders';
import { OrderStatus } from '@/lib/types/database';
import { useRouter } from 'next/navigation';
import { useAppAuth } from '@/components/Providers';

type OrderStatusSelectProps = {
  orderId: string;
  currentStatus: OrderStatus;
};

export function OrderStatusSelect({ orderId, currentStatus }: OrderStatusSelectProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [status, setStatus] = useState<OrderStatus>(currentStatus);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setStatus(currentStatus);
  }, [currentStatus]);

  const handleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newStatus = e.target.value as OrderStatus;
    if (
      newStatus === 'cancelled' &&
      !confirm('Cancel this order and restore product stock?')
    ) {
      return;
    }

    setStatus(newStatus);
    setLoading(true);

    const result = await updateOrderStatus(orderId, newStatus);
    if (!result.success) {
      showToast(result.error || 'Failed to update status', { type: 'error' });
      setStatus(currentStatus);
    } else {
      showToast(`Order marked as ${newStatus}`, { type: 'success' });
      router.refresh();
    }
    setLoading(false);
  };

  return (
    <select
      value={status}
      onChange={handleChange}
      disabled={loading || status === 'cancelled'}
      className={`px-3 py-1 rounded-full text-xs font-semibold border border-gray-200 ${
        status === 'delivered'
          ? 'bg-emerald-100 text-emerald-800'
          : status === 'shipped'
          ? 'bg-indigo-100 text-indigo-800'
          : status === 'cancelled'
          ? 'bg-red-100 text-red-800 cursor-not-allowed'
          : 'bg-amber-100 text-amber-800'
      }`}
    >
      <option value="pending">Pending</option>
      <option value="shipped">Shipped</option>
      <option value="delivered">Delivered</option>
      <option value="cancelled">Cancelled</option>
    </select>
  );
}
