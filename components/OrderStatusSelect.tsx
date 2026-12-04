'use client';

import { useState, useEffect } from 'react';
import { updateOrderStatus } from '@/lib/actions/orders';
import { OrderStatus } from '@/lib/types/database';
import { useRouter } from 'next/navigation';
import { useAppAuth } from '@/components/Providers';
import { X, Mail, AlertTriangle } from 'lucide-react';

type OrderStatusSelectProps = {
  orderId: string;
  currentStatus: OrderStatus;
  customerName?: string;
  onStatusUpdated?: (status: OrderStatus, comment?: string | null) => void;
};

const QUICK_CANCEL_REASONS = [
  'Requested item(s) currently out of stock',
  'Unable to service the delivery pincode',
  'Cancelled per customer request',
  'Duplicate or unverified order details',
];

export function OrderStatusSelect({
  orderId,
  currentStatus,
  customerName,
  onStatusUpdated,
}: OrderStatusSelectProps) {
  const router = useRouter();
  const { showToast } = useAppAuth();
  const [status, setStatus] = useState<OrderStatus>(currentStatus);
  const [loading, setLoading] = useState(false);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelComment, setCancelComment] = useState('');

  useEffect(() => {
    setStatus(currentStatus);
  }, [currentStatus]);

  const applyStatusChange = async (
    newStatus: OrderStatus,
    comment?: string | null
  ) => {
    setStatus(newStatus);
    setLoading(true);

    const result = await updateOrderStatus(orderId, newStatus, {
      ...(newStatus === 'cancelled' && comment ? { cancellationComment: comment } : {}),
    });

    if (!result.success) {
      showToast(result.error || 'Failed to update status', { type: 'error' });
      setStatus(currentStatus);
    } else {
      const emailHint = result.emailSent
        ? ' & email notification sent'
        : '';
      showToast(`Order marked as ${newStatus}${emailHint}`, { type: 'success' });
      onStatusUpdated?.(newStatus, comment || null);
      router.refresh();
    }
    setLoading(false);
  };

  const handleChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newStatus = e.target.value as OrderStatus;
    if (newStatus === status) return;

    if (newStatus === 'cancelled') {
      setCancelComment('');
      setShowCancelModal(true);
      return;
    }

    await applyStatusChange(newStatus);
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowCancelModal(false);
    await applyStatusChange('cancelled', cancelComment.trim() || null);
  };

  return (
    <>
      <select
        aria-label={`Order status for #${orderId.slice(0, 8)}`}
        value={status}
        onChange={handleChange}
        disabled={loading || status === 'cancelled'}
        className={`px-3 py-1 rounded-full text-xs font-semibold border border-gray-200 cursor-pointer ${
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

      {showCancelModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancel order with optional customer comment"
          onClick={() => !loading && setShowCancelModal(false)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 text-left"
        >
          <form
            onSubmit={handleConfirmCancel}
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-gray-900 rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 bg-red-50 border-b border-red-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-red-900">
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold">
                    Cancel Order #{orderId.slice(0, 8).toUpperCase()}
                  </h3>
                  {customerName && (
                    <p className="text-xs text-red-700">Customer: {customerName}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close cancellation dialog"
                onClick={() => setShowCancelModal(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-red-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-gray-600">
                Cancelling restores product stock automatically and notifies the customer via
                email. Add an optional comment/reason below if you want the customer to see why.
              </p>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                  Quick Reasons (Optional)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_CANCEL_REASONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelComment(preset)}
                      className="px-2.5 py-1 rounded-full bg-gray-100 hover:bg-indigo-50 text-[11px] font-medium text-gray-800 border border-gray-200 transition"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor={`cancel-comment-${orderId}`}
                  className="flex items-center gap-1.5 text-xs font-semibold text-gray-800 mb-1"
                >
                  <Mail className="h-3.5 w-3.5 text-indigo-700" />
                  Comment for Customer Email (Optional)
                </label>
                <textarea
                  id={`cancel-comment-${orderId}`}
                  rows={3}
                  maxLength={500}
                  value={cancelComment}
                  onChange={(e) => setCancelComment(e.target.value)}
                  placeholder="e.g. Requested edition is out of stock until next week; refund initiated."
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-xl bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition"
                >
                  Keep Order
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition disabled:opacity-60"
                >
                  {loading ? 'Cancelling...' : 'Confirm Cancel & Email Customer'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
