import { NextRequest, NextResponse } from 'next/server';
import { verifyRazorpaySignature } from '@/lib/utils/razorpay';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = createRequestId();
  try {
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keySecret) {
      await logAppEvent({
        level: 'error',
        category: 'payment',
        event: 'razorpay.verify.misconfigured',
        message: 'Razorpay key secret missing during signature verification',
        requestId,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        { verified: false, error: 'Razorpay is not configured on the server' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const razorpayOrderId = String(body?.razorpay_order_id || '').trim();
    const razorpayPaymentId = String(body?.razorpay_payment_id || '').trim();
    const razorpaySignature = String(body?.razorpay_signature || '').trim();

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return NextResponse.json(
        { verified: false, error: 'Missing required payment verification fields' },
        { status: 400 }
      );
    }

    const isValid = verifyRazorpaySignature(
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      keySecret
    );

    if (!isValid) {
      await logAppEvent({
        level: 'warn',
        category: 'payment',
        event: 'razorpay.verify.invalid_signature',
        message: 'Rejected payment with invalid Razorpay signature',
        requestId,
        durationMs: Date.now() - startedAt,
        metadata: { orderId: razorpayOrderId, paymentId: razorpayPaymentId },
      });
      return NextResponse.json(
        { verified: false, error: 'Invalid payment signature' },
        { status: 400 }
      );
    }

    await logAppEvent({
      level: 'info',
      category: 'payment',
      event: 'razorpay.verify.succeeded',
      message: `Verified Razorpay payment ${razorpayPaymentId}`,
      requestId,
      durationMs: Date.now() - startedAt,
      metadata: { orderId: razorpayOrderId, paymentId: razorpayPaymentId },
    });

    return NextResponse.json({
      verified: true,
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
    });
  } catch (error: any) {
    await logAppEvent({
      level: 'error',
      category: 'payment',
      event: 'razorpay.verify.exception',
      message: error?.message || 'Payment verification failed',
      requestId,
      durationMs: Date.now() - startedAt,
    });
    return NextResponse.json(
      { verified: false, error: error?.message || 'Payment verification failed' },
      { status: 500 }
    );
  }
}
