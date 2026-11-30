'use client';

import { useEffect, useState } from 'react';
import Script from 'next/script';
import { useRouter } from 'next/navigation';
import { CreditCard } from 'lucide-react';
import { Order } from '@/lib/types/database';
import { markOrderPaid } from '@/lib/actions/orders';
import { runRazorpayCheckoutFlow } from '@/lib/utils/razorpayClient';
import { useAppAuth } from '@/components/Providers';
import { ProcessingModal } from '@/components/ProcessingModal';

type PayOnlineButtonProps = {
  order: Order;
  compact?: boolean;
};

export function PayOnlineButton({ order, compact = false }: PayOnlineButtonProps) {
  const router = useRouter();
  const { user, showToast } = useAppAuth();
  const [razorpayEnabled, setRazorpayEnabled] = useState(true);
  const [processingState, setProcessingState] = useState<{
    open: boolean;
    title: string;
    message: string;
  }>({ open: false, title: '', message: '' });

  useEffect(() => {
    let mounted = true;
    fetch('/api/admin/settings')
      .then((r) => r.json())
      .then((data) => {
        if (!mounted) return;
        setRazorpayEnabled(typeof data.enabled === 'boolean' ? data.enabled : true);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  if (!razorpayEnabled || order.payment_status === 'paid' || order.status === 'cancelled') {
    return null;
  }

  const handlePayOnline = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    try {
      const paymentResult = await runRazorpayCheckoutFlow({
        amount: order.total_amount,
        customerName: order.address?.full_name || 'Customer',
        customerEmail: user?.email || '',
        customerPhone: order.address?.phone || '',
        description: `Payment for Order #${order.id.slice(0, 8)}`,
        onStageChange: (stage) => {
          if (stage === 'creating_order') {
            setProcessingState({
              open: true,
              title: 'Preparing Online Payment',
              message: 'Connecting securely to Razorpay...',
            });
          } else if (stage === 'awaiting_payment') {
            setProcessingState({ open: false, title: '', message: '' });
          } else if (stage === 'verifying_payment') {
            setProcessingState({
              open: true,
              title: 'Confirming Your Payment',
              message: 'Verifying payment signature and updating your order...',
            });
          }
        },
      });

      const res = await markOrderPaid(order.id, {
        razorpayOrderId: paymentResult.razorpay_order_id,
        razorpayPaymentId: paymentResult.razorpay_payment_id,
        razorpaySignature: paymentResult.razorpay_signature,
      });

      if (!res.success) {
        throw new Error(res.error || 'Failed to mark order as paid');
      }

      showToast('Payment successful! Order marked as PAID.', { type: 'success' });
      router.refresh();
    } catch (err: any) {
      showToast(err?.message || 'Online payment could not be completed', { type: 'error' });
    } finally {
      setProcessingState({ open: false, title: '', message: '' });
    }
  };

  return (
    <>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" />
      <ProcessingModal
        open={processingState.open}
        title={processingState.title}
        message={processingState.message}
      />
      <button
        type="button"
        onClick={handlePayOnline}
        disabled={processingState.open}
        className={`inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 font-semibold transition ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-4 py-2 text-sm'
        }`}
      >
        <CreditCard className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        <span>Pay Online Now</span>
      </button>
    </>
  );
}
