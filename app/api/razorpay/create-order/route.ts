import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { getCurrentUser } from '@/lib/actions/auth';
import { createRequestId, logAppEvent } from '@/lib/utils/logger';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/utils/rateLimit';

const MAX_ORDER_AMOUNT_INR = 500_000;

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = createRequestId();
  try {
    const ip = getClientIpFromHeaders(request.headers);
    const rl = checkRateLimit(`rzp_create:${ip}`, { maxRequests: 20, windowMs: 5 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many payment attempts. Please wait a moment and try again.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
      );
    }

    const keyId = (
      process.env.RAZORPAY_KEY_ID ||
      process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
      ''
    ).trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

    if (!keyId || !keySecret) {
      await logAppEvent({
        level: 'error',
        category: 'payment',
        event: 'razorpay.create_order.misconfigured',
        message: 'Razorpay credentials missing on server',
        requestId,
        durationMs: Date.now() - startedAt,
      });
      return NextResponse.json(
        { error: 'Razorpay is not configured on the server' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const amountInRupees = Number(body?.amount);
    const amountInPaise = Math.round(amountInRupees * 100);

    if (
      !Number.isFinite(amountInRupees) ||
      amountInPaise < 100 ||
      amountInRupees > MAX_ORDER_AMOUNT_INR
    ) {
      return NextResponse.json(
        { error: 'Invalid payment amount (minimum ₹1.00 / 100 paise required)' },
        { status: 400 }
      );
    }

    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: 'Please sign in before initiating payment' },
        { status: 401 }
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

    await logAppEvent({
      level: 'info',
      category: 'payment',
      event: 'razorpay.create_order.succeeded',
      message: `Created Razorpay order ${order.id} for Rs. ${amountInRupees}`,
      requestId,
      durationMs: Date.now() - startedAt,
      metadata: { orderId: order.id, amountPaise: order.amount, currency: order.currency },
    });

    return NextResponse.json({
      order_id: order.id,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (error: any) {
    const statusCode = error?.statusCode === 401 ? 401 : 500;
    const errMsg =
      error?.error?.description || error?.message || 'Failed to create Razorpay order';
    await logAppEvent({
      level: 'error',
      category: 'payment',
      event: 'razorpay.create_order.failed',
      message: errMsg,
      requestId,
      durationMs: Date.now() - startedAt,
      metadata: { statusCode },
    });
    return NextResponse.json(
      {
        error: errMsg,
      },
      { status: statusCode }
    );
  }
}
