export type RazorpayVerificationResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

export type RazorpayFlowStage =
  | 'creating_order'
  | 'awaiting_payment'
  | 'verifying_payment';

export async function runRazorpayCheckoutFlow(params: {
  amount: number;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
  description?: string;
  onStageChange?: (stage: RazorpayFlowStage) => void;
}): Promise<RazorpayVerificationResult> {
  params.onStageChange?.('creating_order');

  const createResponse = await fetch('/api/razorpay/create-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: params.amount }),
  });

  const razorpayData = await createResponse.json();
  const orderId = razorpayData.order_id || razorpayData.orderId;
  if (!createResponse.ok || !orderId) {
    throw new Error(razorpayData.error || 'Failed to create Razorpay order');
  }

  params.onStageChange?.('awaiting_payment');

  const paymentResult = await new Promise<RazorpayVerificationResult>((resolve, reject) => {
    const RazorpayCtor = (window as any).Razorpay;
    if (!RazorpayCtor) {
      reject(new Error('Razorpay payment SDK is still loading. Please try again.'));
      return;
    }

    const resolvedKey = (
      razorpayData.keyId ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
      ''
    ).trim();
    if (!resolvedKey) {
      reject(new Error('Razorpay Key ID is not configured.'));
      return;
    }

    const options = {
      key: resolvedKey,
      amount: razorpayData.amount ?? Math.round(params.amount * 100),
      currency: razorpayData.currency || 'INR',
      name: 'Shubhdeep Marketplace',
      description: params.description || 'Order Payment',
      order_id: orderId,
      handler: function (response: RazorpayVerificationResult) {
        resolve(response);
      },
      modal: {
        ondismiss: function () {
          reject(new Error('Payment was cancelled'));
        },
      },
      prefill: {
        name: params.customerName,
        email: params.customerEmail || '',
        contact: params.customerPhone,
      },
      theme: {
        color: '#1e3a8a',
      },
    };

    const razorpay = new RazorpayCtor(options);
    razorpay.on('payment.failed', function (response: any) {
      reject(new Error(response?.error?.description || 'Payment failed'));
    });
    razorpay.open();
  });

  params.onStageChange?.('verifying_payment');

  const verifyResponse = await fetch('/api/razorpay/verify-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      razorpay_order_id: paymentResult.razorpay_order_id,
      razorpay_payment_id: paymentResult.razorpay_payment_id,
      razorpay_signature: paymentResult.razorpay_signature,
    }),
  });

  const verifyData = await verifyResponse.json();
  if (!verifyResponse.ok || !verifyData.verified) {
    throw new Error(verifyData.error || 'Payment signature verification failed');
  }

  return paymentResult;
}
