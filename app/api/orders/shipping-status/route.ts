import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/actions/auth';
import { getUserPriorOrderCount } from '@/lib/actions/orders';
import { calculateShippingCost } from '@/lib/utils/shipping';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        {
          authenticated: false,
          ...calculateShippingCost(0),
        },
        { status: 401 }
      );
    }

    const priorCount = await getUserPriorOrderCount(user.id);
    return NextResponse.json({
      authenticated: true,
      ...calculateShippingCost(priorCount),
    });
  } catch {
    return NextResponse.json(
      {
        authenticated: false,
        ...calculateShippingCost(0),
      },
      { status: 500 }
    );
  }
}
