'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { cancelOrder } from '@/lib/actions/orders';
import { useAppAuth } from '@/components/Providers';
import { XCircle } from 'lucide-react';

type CancelOrderButtonProps = {
  orderId: string;
  compact?: boolean;
};

export function CancelOrderButton({ orderId, compact = false }: CancelOrderButtonProps) {
  const router = useRouter();
  const { user, refreshShippingStatus, showToast } = useAppAuth();
  const [loading, setLoading] = useState(false);

  const handleCancel = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!confirm('Are you sure you want to cancel this order? Stock will be restored.')) {
      return;
    }

    setLoading(true);
    try {
      const result = await cancelOrder(orderId);
      if (!result.success) {
        showToast(result.error || 'Failed to cancel order', { type: 'error' });
        return;
      }

      refreshShippingStatus(user?.id).catch(() => {});
      showToast('Order cancelled successfully', { type: 'info' });
      router.refresh();
    } catch (err: any) {
      showToast(err.message || 'Failed to cancel order', { type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCancel}
      disabled={loading}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 font-semibold transition ${
        compact ? 'px-2.5 py-1 text-xs' : 'px-4 py-2 text-sm'
      }`}
    >
      <XCircle className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      <span>{loading ? 'Cancelling...' : 'Cancel Order'}</span>
    </button>
  );
}
