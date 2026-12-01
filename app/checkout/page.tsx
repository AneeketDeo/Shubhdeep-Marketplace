'use client';

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Link from 'next/link';
import { useCartStore } from '@/lib/store/cart';
import { useRouter } from 'next/navigation';
import { createOrder } from '@/lib/actions/orders';
import { runRazorpayCheckoutFlow } from '@/lib/utils/razorpayClient';
import { useAppAuth } from '@/components/Providers';
import { ProcessingModal } from '@/components/ProcessingModal';
import { PaymentBadges } from '@/components/PaymentBadges';
import { formatVariantLabel } from '@/lib/utils/variants';
import { calculateShippingCost } from '@/lib/utils/shipping';
import Script from 'next/script';
import { Lock } from 'lucide-react';

const addressSchema = z.object({
  full_name: z.string().min(1, 'Full name is required'),
  phone: z.string().min(10, 'Valid phone number is required'),
  address_line: z.string().min(1, 'Address is required'),
  city: z.string().min(1, 'City is required'),
  state: z.string().min(1, 'State is required'),
  pincode: z.string().min(6, 'Valid pincode is required'),
});

type AddressFormData = z.infer<typeof addressSchema>;

export default function CheckoutPage() {
  const {
    items,
    promoCode,
    getTotal,
    getDiscountAmount,
    getFinalTotal,
    getMrpTotal,
    clearCart,
  } = useCartStore();
  const {
    user,
    authLoading,
    priorOrderCount,
    shippingStatusLoading,
    refreshShippingStatus,
    showToast,
  } = useAppAuth();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'razorpay' | 'cod'>('razorpay');
  const [loading, setLoading] = useState(false);
  const [razorpayEnabled, setRazorpayEnabled] = useState(true);
  const [processingPopup, setProcessingPopup] = useState<{
    open: boolean;
    title: string;
    message: string;
  }>({ open: false, title: '', message: '' });

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    watch,
  } = useForm<AddressFormData>({
    resolver: zodResolver(addressSchema),
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let isMounted = true;
    fetch('/api/admin/settings')
      .then((r) => r.json())
      .then((data) => {
        if (!isMounted) return;
        const val = typeof data.enabled === 'boolean' ? data.enabled : true;
        setRazorpayEnabled(val);
        if (!val) setPaymentMethod('cod');
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('shippingAddress');
      if (saved) {
        const parsed = JSON.parse(saved);
        reset(parsed);
      }
    } catch {
      // ignore JSON parse errors
    }

    const subscription = watch((values) => {
      try {
        if (values && Object.values(values).some(Boolean)) {
          localStorage.setItem('shippingAddress', JSON.stringify(values));
        }
      } catch {
        // ignore storage errors
      }
    });

    return () => subscription.unsubscribe();
  }, [reset, watch]);

  const onSubmit = async (data: AddressFormData) => {
    try {
      localStorage.setItem('shippingAddress', JSON.stringify(data));
    } catch {
      // ignore storage errors
    }

    if (!user) {
      showToast('Please sign in to place an order', { type: 'info' });
      router.push('/auth/login?redirect=/checkout');
      return;
    }

    if (items.length === 0) {
      showToast('Your cart is empty', { type: 'error' });
      return;
    }

    setLoading(true);

    try {
      let razorpayOrderId: string | undefined;
      let razorpayPaymentId: string | undefined;
      let razorpaySignature: string | undefined;

      if (paymentMethod === 'razorpay') {
        const latestPriorCount =
          priorOrderCount === null
            ? (await refreshShippingStatus(user.id)) ?? 0
            : priorOrderCount;
        const authoritativeShipping = calculateShippingCost(
          latestPriorCount,
          getFinalTotal()
        ).shippingFee;
        const payableTotal = Math.round((getFinalTotal() + authoritativeShipping) * 100) / 100;
        const paymentResult = await runRazorpayCheckoutFlow({
          amount: payableTotal,
          customerName: data.full_name,
          customerEmail: user?.email || '',
          customerPhone: data.phone,
          description: 'Order Payment',
          onStageChange: (stage) => {
            if (stage === 'creating_order') {
              setProcessingPopup({
                open: true,
                title: 'Preparing Online Payment',
                message: 'Creating your secure Razorpay payment session...',
              });
            } else if (stage === 'awaiting_payment') {
              setProcessingPopup({ open: false, title: '', message: '' });
            } else if (stage === 'verifying_payment') {
              setProcessingPopup({
                open: true,
                title: 'Verifying & Placing Order',
                message: 'Payment received! Confirming your order and updating inventory...',
              });
            }
          },
        });

        razorpayOrderId = paymentResult.razorpay_order_id;
        razorpayPaymentId = paymentResult.razorpay_payment_id;
        razorpaySignature = paymentResult.razorpay_signature;
      } else {
        setProcessingPopup({
          open: true,
          title: 'Placing Your Order',
          message: 'Confirming your Cash on Delivery order and reserving stock...',
        });
      }

      const orderItems = items.map((item) => ({
        productId: item.id,
        quantity: item.quantity,
        price: item.price,
      }));

      const result = await createOrder({
        items: orderItems,
        address: data,
        paymentMethod,
        promoCode,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      clearCart();
      refreshShippingStatus(user.id).catch(() => {});
      showToast('Order placed successfully!', { type: 'success' });
      router.push(`/success?orderId=${result.orderId}`);
    } catch (error: any) {
      setProcessingPopup({ open: false, title: '', message: '' });
      showToast(error.message || 'Failed to place order', { type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  if (!mounted || authLoading) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <p className="text-lg">Loading checkout...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container mx-auto px-4 py-14 max-w-lg text-center">
        <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-8 shadow-sm space-y-4">
          <Lock className="h-12 w-12 text-indigo-800 mx-auto" />
          <h1 className="text-2xl font-bold">Sign In to Checkout</h1>
          <p className="text-gray-600 text-sm">
            Please sign in before placing your order so you can track and manage your delivery.
          </p>
          <Link
            href="/auth/login?redirect=/checkout"
            className="inline-block bg-indigo-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-800 transition"
          >
            Sign In to Continue
          </Link>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="container mx-auto px-4 py-14 text-center">
        <h1 className="text-3xl font-bold mb-4">Your Cart is Empty</h1>
        <Link
          href="/category/all"
          className="inline-block bg-indigo-900 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-800 transition"
        >
          Continue Shopping
        </Link>
      </div>
    );
  }

  const subtotal = getTotal();
  const promoDiscount = getDiscountAmount();
  const discountedSubtotal = getFinalTotal();
  const shippingResolved = priorOrderCount !== null || !shippingStatusLoading;
  const shippingCalc = calculateShippingCost(priorOrderCount ?? 0, discountedSubtotal);
  const shippingFee = shippingCalc.shippingFee;
  const total = Math.round((discountedSubtotal + shippingFee) * 100) / 100;
  const mrpTotal = getMrpTotal();
  const savings = Math.max(0, mrpTotal - subtotal);

  return (
    <>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" />
      <ProcessingModal
        open={processingPopup.open}
        title={processingPopup.title}
        message={processingPopup.message}
      />
      <div className="container mx-auto px-4 py-8">
        <h1 className="text-3xl font-bold mb-8">Checkout</h1>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h2 className="text-2xl font-semibold mb-5 text-gray-900">Delivery Address</h2>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1 text-gray-900">
                  Full Name
                </label>
                <input
                  {...register('full_name')}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
                />
                {errors.full_name && (
                  <p className="text-red-500 text-sm mt-1">{errors.full_name.message}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium mb-1 text-gray-900">Phone</label>
                <input
                  {...register('phone')}
                  type="tel"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
                />
                {errors.phone && (
                  <p className="text-red-500 text-sm mt-1">{errors.phone.message}</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium mb-1 text-gray-900">Address</label>
                <textarea
                  {...register('address_line')}
                  rows={3}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
                />
                {errors.address_line && (
                  <p className="text-red-500 text-sm mt-1">{errors.address_line.message}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1 text-gray-900">City</label>
                  <input
                    {...register('city')}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
                  />
                  {errors.city && (
                    <p className="text-red-500 text-sm mt-1">{errors.city.message}</p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1 text-gray-900">State</label>
                  <input
                    {...register('state')}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
                  />
                  {errors.state && (
                    <p className="text-red-500 text-sm mt-1">{errors.state.message}</p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1 text-gray-900">Pincode</label>
                <input
                  {...register('pincode')}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 bg-white"
                />
                {errors.pincode && (
                  <p className="text-red-500 text-sm mt-1">{errors.pincode.message}</p>
                )}
              </div>

              <div className="mt-6 pt-2 border-t border-gray-200">
                <h3 className="text-lg font-semibold mb-3 text-gray-900">Payment Method</h3>
                <div className="space-y-2.5">
                  {razorpayEnabled && (
                    <label className="flex items-center gap-2.5 cursor-pointer text-gray-900">
                      <input
                        type="radio"
                        value="razorpay"
                        checked={paymentMethod === 'razorpay'}
                        onChange={(e) => setPaymentMethod(e.target.value as 'razorpay')}
                        className="w-4 h-4"
                      />
                      <span>Razorpay (Online Payment)</span>
                    </label>
                  )}

                  <label className="flex items-center gap-2.5 cursor-pointer text-gray-900">
                    <input
                      type="radio"
                      value="cod"
                      checked={paymentMethod === 'cod'}
                      onChange={(e) => setPaymentMethod(e.target.value as 'cod')}
                      className="w-4 h-4"
                    />
                    <span>Cash on Delivery</span>
                  </label>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-indigo-900 text-white py-3.5 rounded-xl font-semibold hover:bg-indigo-800 disabled:bg-gray-400 disabled:cursor-not-allowed transition"
              >
                Place Order (₹{total.toFixed(2)})
              </button>
            </form>
          </div>

          <div>
            <h2 className="text-2xl font-semibold mb-4">Order Summary</h2>
            <div className="bg-white text-gray-900 border border-gray-200 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="space-y-3">
                {items.map((item) => (
                  <div key={item.cartKey || item.id} className="flex justify-between text-sm text-gray-900 gap-2">
                    <div>
                      <p>
                        {item.title} × {item.quantity}
                      </p>
                      {item.variant && formatVariantLabel(item.variant) && (
                        <p className="text-xs text-gray-500">
                          {formatVariantLabel(item.variant)}
                        </p>
                      )}
                    </div>
                    <span className="font-medium whitespace-nowrap">
                      ₹{(item.price * item.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              {savings > 0 && (
                <div className="border-t pt-3 flex justify-between text-sm text-emerald-700 font-medium">
                  <span>MRP Discount Savings</span>
                  <span>- ₹{savings.toFixed(2)}</span>
                </div>
              )}
              {promoDiscount > 0 && promoCode && (
                <div className="border-t pt-3 flex justify-between text-sm text-emerald-700 font-semibold">
                  <span>Promo ({promoCode})</span>
                  <span>- ₹{promoDiscount.toFixed(2)}</span>
                </div>
              )}
              <div className="border-t pt-3 flex justify-between text-sm text-gray-900">
                <span>Shipping</span>
                {!shippingResolved ? (
                  <span className="text-gray-500 text-xs font-medium">Calculating...</span>
                ) : shippingFee === 0 ? (
                  <span className="text-emerald-700 font-medium">
                    {shippingCalc.isFirstOrderFree ? 'Free (First Order)' : 'Free (Order ₹500+)'}
                  </span>
                ) : (
                  <span className="font-semibold">₹{shippingFee.toFixed(2)}</span>
                )}
              </div>
              <div className="border-t pt-4 flex justify-between font-bold text-lg text-gray-900">
                <span>Total</span>
                <span className="text-indigo-900">₹{total.toFixed(2)}</span>
              </div>
              <PaymentBadges />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
