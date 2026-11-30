import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';

export async function POST(request: NextRequest) {
  try {
    const keyId = (
      process.env.RAZORPAY_KEY_ID ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
      ''
    ).trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

    if (!keyId || !keySecret) {
      return NextResponse.json(
        { error: 'Razorpay is not configured on the server' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const amountInRupees = Number(body?.amount);
    const amountInPaise = Math.round(amountInRupees * 100);

    if (!Number.isFinite(amountInRupees) || amountInPaise < 100) {
      return NextResponse.json(
        { error: 'Invalid payment amount (minimum ₹1.00 / 100 paise required)' },
        { status: 400 }
      );
    }

    const razorpay = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });

    const options = {
      amount: amountInPaise,
      currency: 'INR',
      receipt: `receipt_${Date.now()}`,
    };

    const order = await razorpay.orders.create(options);

    return NextResponse.json({
      order_id: order.id,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (error: any) {
    const statusCode = error?.statusCode === 401 ? 401 : 500;
    return NextResponse.json(
      {
        error:
          error?.error?.description ||
          error?.message ||
          'Failed to create Razorpay order',
      },
      { status: statusCode }
    );
  }
}
