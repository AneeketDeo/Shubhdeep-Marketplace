import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/actions/auth';
import { getUserPriorOrderCount } from '@/lib/actions/orders';
import { calculateShippingCost } from '@/lib/utils/shipping';

export async function GET(req: NextRequest) {
  try {
    const subtotalParam = Number(req.nextUrl.searchParams.get('subtotal') || '0');
    const safeSubtotal = Number.isFinite(subtotalParam) ? Math.max(0, subtotalParam) : 0;

    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { authenticated: false, ...calculateShippingCost(0, safeSubtotal) },
        { status: 401 }
      );
    }

    const priorCount = await getUserPriorOrderCount(user.id);
    return NextResponse.json({
      authenticated: true,
      ...calculateShippingCost(priorCount, safeSubtotal),
    });
  } catch {
    return NextResponse.json(
      { authenticated: false, ...calculateShippingCost(0, 0) },
      { status: 200 }
    );
  }
}
