import { NextRequest, NextResponse } from 'next/server';
import { verifyRazorpaySignature } from '@/lib/utils/razorpay';

export async function POST(request: NextRequest) {
  try {
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keySecret) {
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
      return NextResponse.json(
        { verified: false, error: 'Invalid payment signature' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      verified: true,
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
    });
  } catch (error: any) {
    return NextResponse.json(
      { verified: false, error: error?.message || 'Payment verification failed' },
      { status: 500 }
    );
  }
}
